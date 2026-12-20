// SQLite access layer. better-sqlite3 is synchronous, which keeps handlers
// simple and predictable for a tool of this size. The schema is created on
// first run and seeded with our default games.

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { nanoid } from 'nanoid';
import { config } from './config';
import { DEFAULT_QUIZ_QUESTIONS } from './arcade/quizQuestions';
import { DEFAULT_SCRIBBLE_WORDS } from './arcade/scribbleWords';
import {
  DEFAULT_EVENT_PRESET_VERSION,
  DEFAULT_EVENT_TYPE_KEY,
  EVENT_FEATURE_KEYS,
  EVENT_TYPE_PRESETS,
} from './eventFeatureCatalog';

// Ensure the data directory exists before opening a file-based DB. Skipped for
// the in-memory database used in tests.
if (config.dbFile !== ':memory:') {
  fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
}

export const db = new Database(config.dbFile);

// Pragmas: WAL for better concurrent reads during live updates; foreign keys on
// so cascading deletes keep the data consistent.
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS players (
    id              TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    real_name       TEXT, -- optional actual person's name, shown alongside the (unique) gamer name in the seating plan
    color           TEXT NOT NULL DEFAULT '#4f9dff',
    avatar          TEXT,
    api_key         TEXT NOT NULL UNIQUE,
    tracking_paused INTEGER NOT NULL DEFAULT 0, -- player-side opt-out; agent reports for this player are dropped
    -- Standing pre-authorization for newly trackable events: holds the consent
    -- text version it was set under, NULL when off. A changed text therefore
    -- stops it from applying until the account agrees to the new wording.
    tracking_consent_default_version TEXT,
    -- Player-side opt-out from the Broadcast newsticker's playful headlines
    -- (see newsticker.ts); 1 keeps the name out of every generated line.
    newsticker_opt_out INTEGER NOT NULL DEFAULT 0 CHECK (newsticker_opt_out IN (0, 1)),
    is_admin        INTEGER NOT NULL DEFAULT 0, -- moderation role; can be granted via PATCH /api/players/:id
    is_test         INTEGER NOT NULL DEFAULT 0, -- admin-seeded test player; hidden outside admin mode (see testUsers.ts)
    deactivated_at  INTEGER, -- former participant: kept for history, denied login/agent access and hidden from active rosters
    created_at      INTEGER NOT NULL
  );

  -- Event workspaces (e.g. "LAN Party Sommer 2026"). Several can exist and even
  -- overlap in time — the thing that must stay exclusive is *tracking*
  -- (live status / playtime), not the events themselves: at most one event
  -- has tracking_enabled = 1 at any moment (enforced in events.ts, not by
  -- the schema), and only that event's roster (event_participants) gets
  -- tracked. ended_at is set once an event is explicitly closed (separate
  -- from just pausing tracking). location/description are optional
  -- freeform notes (e.g. "bei Tim", "Fokus: AoE2-Turnier"). A permanent
  -- sentinel row (id = OUTSIDE_EVENTS_ID, seeded below) represents
  -- "außerhalb von Events" — where everything gets tagged whenever no real
  -- event is tracking, so every event-scoped table can keep a plain
  -- NOT NULL event_id instead of needing a nullable "no event" case
  -- threaded through the whole codebase. Players, games and skills stay
  -- global across events on purpose (the same friend group year after
  -- year) — only live/session/vote/match data is scoped per event so
  -- analytics can be viewed per LAN afterwards.
  CREATE TABLE IF NOT EXISTS events (
    id               TEXT PRIMARY KEY,
    name             TEXT NOT NULL,
    starts_at        INTEGER NOT NULL,
    ends_at          INTEGER,
    location         TEXT,
    description      TEXT,
    cost_cents       INTEGER CHECK (cost_cents IS NULL OR cost_cents > 0),
    accommodation_cost_cents INTEGER CHECK (accommodation_cost_cents IS NULL OR accommodation_cost_cents > 0),
    paypal_link      TEXT,
    payment_due_at   INTEGER,
    created_by       TEXT REFERENCES players(id) ON DELETE SET NULL,
    event_type_key   TEXT NOT NULL DEFAULT '${DEFAULT_EVENT_TYPE_KEY}',
    preset_version   INTEGER NOT NULL DEFAULT ${DEFAULT_EVENT_PRESET_VERSION} CHECK (preset_version > 0),
    tracking_enabled INTEGER NOT NULL DEFAULT 0,
    ended_at         INTEGER,
    is_test          INTEGER NOT NULL DEFAULT 0 -- admin-generated historical fixture; removable without touching real LANs
  );

  -- An event's roster. Only participants get tracked while their event has
  -- tracking_enabled — everyone else's agent reports are simply ignored
  -- while that event is the one tracking (see routes/agent.ts).
  CREATE TABLE IF NOT EXISTS event_participants (
    event_id  TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    status    TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN ('invited', 'accepted', 'declined')),
    paid      INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1)),
    paid_by   TEXT REFERENCES players(id) ON DELETE SET NULL,
    paid_at   INTEGER,
    paid_amount_cents INTEGER CHECK (paid_amount_cents IS NULL OR paid_amount_cents > 0),
    PRIMARY KEY (event_id, player_id)
  );

  -- Whole optional product areas selected for one event. Every event keeps
  -- its own snapshot so later preset changes cannot silently change existing
  -- workspaces. Area-specific settings remain in their domain tables.
  CREATE TABLE IF NOT EXISTS event_features (
    event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    feature_key TEXT NOT NULL,
    enabled     INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    changed_at  INTEGER NOT NULL,
    changed_by  TEXT REFERENCES players(id) ON DELETE SET NULL,
    PRIMARY KEY (event_id, feature_key)
  );

  -- Every game the group could play lives here — from a bare tracked entry
  -- (name + process names, for the agent) to a full catalog entry (platform,
  -- trailer) to a player-submitted suggestion, all as one lifecycle instead
  -- of two separate tables. status distinguishes "vorgeschlagen" from
  -- "im Katalog" — whether a game additionally counts as "getrackt" is never
  -- stored, just derived from whether it has any game_process_names.
  CREATE TABLE IF NOT EXISTS games (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    icon          TEXT NOT NULL DEFAULT '🎮',
    icon_image    TEXT,    -- optional data: URL (self-uploaded box art/logo), takes over from icon when set
    min_team_size INTEGER NOT NULL DEFAULT 1,
    max_team_size INTEGER NOT NULL DEFAULT 5,
    platform      TEXT,
    platform_url  TEXT,
    trailer_url   TEXT,
    genre         TEXT,
    info          TEXT,
    status        TEXT NOT NULL DEFAULT 'catalog' CHECK (status IN ('suggestion', 'catalog')),
    created_by    TEXT REFERENCES players(id) ON DELETE SET NULL,
    created_at    INTEGER NOT NULL,
    -- Per-game default for the "Sitznachbarn" draw checkbox (routes/matchmaking.ts):
    -- prefills the draw form when this game is selected, but stays a per-draw
    -- override there, never a constraint enforced server-side on the draw itself.
    consider_seat_neighbors_default INTEGER NOT NULL DEFAULT 0 CHECK (consider_seat_neighbors_default IN (0, 1)),
    -- Set only for the 5 built-in Arcade titles (quiz/tetris/scribble/blobby/
    -- snake), so live_status_games/play_sessions (FR-29) can reuse the exact
    -- same "who's playing"/playtime machinery the agent uses for PC games,
    -- without polluting the catalog admins manage (votes/matchmaking/
    -- tournaments/skills all treat these as absent — see routes/games.ts,
    -- votes.ts, digest.ts). NULL for every normal catalog/suggestion game.
    arcade_key    TEXT
  );

  -- Maps a running process name (lowercased, e.g. "cs2.exe") to a game so the
  -- agent scan can identify what someone is playing.
  CREATE TABLE IF NOT EXISTS game_process_names (
    id           TEXT PRIMARY KEY,
    game_id      TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    process_name TEXT NOT NULL UNIQUE
  );

  -- Skill rating per (player, game). One row per pair. Created as 1-10;
  -- migration 112 moves it to 0-5.
  CREATE TABLE IF NOT EXISTS skills (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id   TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    rating    INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 10),
    PRIMARY KEY (player_id, game_id)
  );

  -- "Bock"-Rating per (player, game), created as 1-10 and moved to 0-5 by
  -- migration 112: how much a player currently feels
  -- like playing it, as opposed to skills.rating (how good they are). Kept
  -- as its own table rather than a column on skills since it's meant to be
  -- changed on a whim throughout the LAN (mood-of-the-moment), independent
  -- of the skill rating lifecycle. Aggregated across all players it becomes
  -- a game's overall "Beliebtheit", used to pre-sort the voting view and
  -- shown there directly (see routes/votes.ts).
  CREATE TABLE IF NOT EXISTS preferences (
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id   TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    rating    INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 10),
    PRIMARY KEY (player_id, game_id)
  );

  -- Per-player live meta: when the agent last reported and an optional manual
  -- override (e.g. "Pause/Essen"). Which games are currently running lives in
  -- live_status_games below, since a PC can run several games at once
  -- (e.g. a launcher + the actual game, or genuinely two games side by side).
  -- activity_tracked mirrors whether that last report actually carried the
  -- foreground/idle signal (i.e. the player's agent has trackActivity on) —
  -- the frontend uses it to decide whether live_status_games.is_foreground
  -- means anything or is just "unknown" (always 0 when this is 0).
  CREATE TABLE IF NOT EXISTS live_status (
    player_id       TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    last_seen       INTEGER NOT NULL,   -- last agent report (ms UTC)
    manual_note     TEXT,               -- optional manual override text (e.g. "Pause")
    activity_tracked INTEGER NOT NULL DEFAULT 0
  );

  -- Technical heartbeat metadata for the admin diagnosis view. Kept apart
  -- from live_status because these are troubleshooting details, not gameplay
  -- state, and must still update while tracking is paused or roster-gated.
  -- process_names never holds more than the process names configured in
  -- game_process_names for the player's group(s) — both the agent (locally)
  -- and routes/agent.ts (server-side, defense in depth) filter every scan
  -- against that allow-list before it reaches this column, so nothing else
  -- currently running on a player's PC is ever visible here.
  CREATE TABLE IF NOT EXISTS agent_diagnostics (
    player_id       TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    agent_version   TEXT,
    last_report_at  INTEGER NOT NULL,
    process_names   TEXT NOT NULL DEFAULT '[]'
  );

  -- One row per game currently detected as running for a player. Rows are
  -- added/removed on every agent report to match what's actually running.
  -- is_foreground: whether this is the one game (of possibly several running
  -- at once) whose window was actually focused as of the last report — only
  -- meaningful when the owning live_status row has activity_tracked = 1.
  CREATE TABLE IF NOT EXISTS live_status_games (
    player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id       TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    since         INTEGER NOT NULL,     -- when this game started (ms UTC)
    is_foreground INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, game_id)
  );

  -- Historical play sessions (FR-29): one row per continuous stretch of a
  -- player having a game detected as running. Written alongside
  -- live_status_games on every agent report (open on start, closed on stop),
  -- so total playtime per player/game can be computed even after a session
  -- has ended. ended_at NULL means the session is still ongoing.
  -- active_ms accumulates estimated time the game was actually being played
  -- (its window focused + system not idle), as opposed to just running in
  -- the background. Only accrues when the player's agent opts in to sending
  -- foreground/idle data (trackActivity); otherwise stays 0 and total
  -- playtime (ended_at - started_at) is all we know.
  CREATE TABLE IF NOT EXISTS play_sessions (
    id         TEXT PRIMARY KEY,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id    TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    started_at INTEGER NOT NULL,
    ended_at   INTEGER,
    active_ms  INTEGER NOT NULL DEFAULT 0
  );

  -- "What's next" votes. Round numbers increment forever (never reset per
  -- event) so the UNIQUE constraint stays valid across event boundaries;
  -- event_id is stored for historical filtering. Two modes, chosen per round
  -- in vote_rounds.mode: 'single' (one row per player per round, changing a
  -- vote replaces it — enforced in routes/votes.ts, not by a UNIQUE(player,
  -- round) constraint, since 'points' mode needs several rows per player)
  -- and 'points' (up to 5 rows per player per round, one per game they gave
  -- points to). points stays NULL for 'single'-mode rows.
  CREATE TABLE IF NOT EXISTS votes (
    id         TEXT PRIMARY KEY,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id    TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    round      INTEGER NOT NULL,   -- vote round id, lets us reset without deleting history
    points     INTEGER CHECK (points IS NULL OR points BETWEEN 1 AND 10),
    created_at INTEGER NOT NULL,
    UNIQUE (player_id, round, game_id)
  );

  -- One row per vote round, so the history view can list past rounds even
  -- ones nobody voted in (which would otherwise leave no trace in the votes
  -- table at all). Written on /start, filled in with the winner(s) on /close;
  -- deleted on /cancel so mistaken rounds don't linger in the history,
  -- mirroring the votes rows themselves being deleted on cancel. mode is
  -- fixed for the round's whole lifetime ('single' | 'points').
  CREATE TABLE IF NOT EXISTS vote_rounds (
    round             INTEGER PRIMARY KEY,
    event_id          TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    started_at        INTEGER NOT NULL,
    closed_at         INTEGER,
    winner_game_ids   TEXT,   -- JSON array of game ids, set on close
    mode              TEXT NOT NULL DEFAULT 'single',
    title             TEXT,   -- optional, freely chosen name for the round
    info              TEXT,   -- optional free-text note shown to voters
    selected_game_ids TEXT    -- JSON array of game ids the round is limited to, NULL = all games
  );

  -- Whose monitor a player can see from their seat, per event (FR-18
  -- extension, framed in the UI as "Sichtbare Monitore" rather than "seat
  -- neighbors" since it's really about line-of-sight to a screen, not just
  -- physical proximity). Self-service, one row per direction a player
  -- declares (so a player can update their own row without needing their
  -- neighbor to also confirm it) — matchmaking treats the pair as adjacent
  -- if either direction exists. Scoped per event since people sit somewhere
  -- different at every LAN. source distinguishes rows the seating-plan editor
  -- derived automatically from same-edge seat adjacency ('auto', see
  -- seating.ts's syncAutoSeatNeighbors) from ones a player explicitly checked
  -- themselves ('manual', written by players.ts's PUT /:id/neighbors) — the
  -- auto-sync only ever adds/removes its own 'auto' rows, never a manual one.
  CREATE TABLE IF NOT EXISTS seat_neighbors (
    event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    neighbor_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    source      TEXT NOT NULL DEFAULT 'manual',
    PRIMARY KEY (event_id, player_id, neighbor_id)
  );

  -- Shared physical table plan for an event. assignments is JSON so the
  -- layout can move players between seats without a join table for every
  -- drag operation; each entry is { side, seat, playerId }.
  CREATE TABLE IF NOT EXISTS seating_layouts (
    event_id     TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    top_seats    INTEGER NOT NULL DEFAULT 2,
    right_seats  INTEGER NOT NULL DEFAULT 2,
    bottom_seats INTEGER NOT NULL DEFAULT 2,
    left_seats   INTEGER NOT NULL DEFAULT 2,
    assignments  TEXT NOT NULL DEFAULT '[]',
    updated_at   INTEGER NOT NULL
  );

  -- Recorded matches for the leaderboard. Result details are stored as JSON to
  -- stay flexible while the scoring rules are still being decided.
  CREATE TABLE IF NOT EXISTS matches (
    id         TEXT PRIMARY KEY,
    game_id    TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    played_at  INTEGER NOT NULL,
    result     TEXT NOT NULL        -- JSON: teams/players and winner
  );

  -- History of drawn (not necessarily played) teams from "Teams auslosen".
  -- Every draw is logged, including re-rolls — distinct from the matches
  -- table above, which is the actual recorded outcome of a game someone
  -- chose to enter afterwards. The teams column is a full snapshot (not
  -- just player ids) so the history keeps showing the exact names/ratings
  -- used at draw time even if a player later gets renamed, re-rated, or
  -- removed.
  CREATE TABLE IF NOT EXISTS matchmaking_draws (
    id                    TEXT PRIMARY KEY,
    game_id               TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    event_id              TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    teams                 TEXT NOT NULL,  -- JSON: [{ players: [{id,name,color,avatar,rating}], totalRating }]
    seat_conflicts        INTEGER NOT NULL DEFAULT 0,
    seat_pairs_considered INTEGER NOT NULL DEFAULT 0,
    generated_at          INTEGER NOT NULL,
    match_id              TEXT REFERENCES matches(id) ON DELETE SET NULL,
    -- Set once someone enters a result for this exact draw (Team-Historie ->
    -- Ergebnis-Historie). ON DELETE SET NULL mirrors tournament_matches.match_id:
    -- correcting/removing that leaderboard entry moves the draw back to
    -- Team-Historie instead of deleting the draw itself.
    source                TEXT
    -- NULL for a regular skill-balanced draw, 'draft' when these teams came
    -- out of a finished Captain-Draft (see draft.ts) — shown as a badge so
    -- Team-/Ergebnis-Historie still says how a lineup came to be.
  );

  -- Tournaments (FR-33): a single-elimination bracket ("Turnierbaum"), a
  -- round-robin league ("jeder gegen jeden", optionally home-and-away), or a
  -- group stage followed by a knockout bracket ("Gruppenphase + K.O.").
  -- group_count/advancers_per_group are only meaningful for group_knockout —
  -- how many groups the roster is split into, and how many teams per group
  -- advance into the knockout bracket once every group match is decided.
  -- track_score applies to all formats: whether results carry an actual
  -- score (tournament_matches.score_a/score_b) or are win/loss-only.
  -- Kept as its own family of tables rather than reusing matchmaking_draws,
  -- since a tournament's teams are fixed for its whole duration and its
  -- matches need to track bracket position / standings, neither of which a
  -- one-off draw needs.
  CREATE TABLE IF NOT EXISTS tournaments (
    id                   TEXT PRIMARY KEY,
    event_id             TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    game_id              TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    name                 TEXT NOT NULL,
    format               TEXT NOT NULL,               -- 'single_elimination' | 'round_robin' | 'group_knockout'
    two_legged           INTEGER NOT NULL DEFAULT 0,  -- only meaningful for round_robin / group stage
    track_score          INTEGER NOT NULL DEFAULT 0,  -- results carry a real score, not just win/loss
    group_count          INTEGER,                     -- only for group_knockout
    advancers_per_group  INTEGER,                     -- only for group_knockout
    status               TEXT NOT NULL DEFAULT 'active', -- 'active' | 'completed'
    created_at           INTEGER NOT NULL,
    lobby_name           TEXT,                         -- optional base name; each match receives a deterministic unique suffix
    lobby_password       TEXT,                         -- optional: in-game lobby password used throughout the tournament
    third_place_match    INTEGER NOT NULL DEFAULT 0    -- knockout adds a match between the semifinal losers
  );

  -- A tournament's roster: fixed for the tournament's whole duration (unlike
  -- a matchmaking draw's teams, which are a one-off snapshot). group_index
  -- (0-indexed) is only set for group_knockout tournaments.
  CREATE TABLE IF NOT EXISTS tournament_teams (
    id            TEXT PRIMARY KEY,
    tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    player_ids    TEXT NOT NULL, -- JSON array of player ids
    group_index   INTEGER
  );

  -- One row per bracket slot (single_elimination), fixture (round_robin), or
  -- group-stage fixture / knockout-bracket slot (group_knockout). For a
  -- bracket, later rounds start with NULL team_*_id and get filled in as
  -- earlier rounds are decided (see tournament.ts's applyBracketResult).
  -- stage/group_index disambiguate group_knockout's two phases: 'group'
  -- rows belong to one group's round-robin schedule (group_index says
  -- which), 'knockout' rows are the bracket generated once every group
  -- match is decided — both NULL for the other two formats. is_third_place
  -- marks the optional match between the semifinal losers; it shares the
  -- final's round as slot 1. score_a/score_b
  -- are only populated when the owning tournament has track_score set.
  -- match_id points at the matches row created when a result is recorded,
  -- so playing in a tournament also counts toward the normal leaderboard;
  -- ON DELETE SET NULL rather than CASCADE so correcting/removing that
  -- leaderboard entry doesn't silently erase the tournament result too.
  CREATE TABLE IF NOT EXISTS tournament_matches (
    id             TEXT PRIMARY KEY,
    tournament_id  TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    round          INTEGER NOT NULL,
    slot           INTEGER NOT NULL,
    stage          TEXT,     -- 'group' | 'knockout' (group_knockout only)
    group_index    INTEGER,  -- group_knockout group-stage rows only
    team_a_id      TEXT REFERENCES tournament_teams(id) ON DELETE CASCADE,
    team_b_id      TEXT REFERENCES tournament_teams(id) ON DELETE CASCADE,
    winner_team_id TEXT REFERENCES tournament_teams(id) ON DELETE CASCADE,
    score_a        INTEGER,
    score_b        INTEGER,
    is_draw        INTEGER NOT NULL DEFAULT 0,
    is_bye         INTEGER NOT NULL DEFAULT 0,
    match_id       TEXT REFERENCES matches(id) ON DELETE SET NULL,
    played_at      INTEGER,
    is_third_place INTEGER NOT NULL DEFAULT 0
  );

  -- Web Push subscriptions (real OS-level notifications, not just in-app
  -- toasts): one row per browser/device a player opted in on. Keyed by
  -- endpoint (unique per browser+origin) rather than player_id, since one
  -- player can have several devices subscribed; re-subscribing the same
  -- endpoint under a different player just re-points it (see push.ts).
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id         TEXT PRIMARY KEY,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  -- Captain draft: the social alternative to auto-balanced matchmaking.
  -- Exactly one draft can be running at a time (like a vote round), so this
  -- is a single row with JSON columns rather than a family of tables —
  -- captains/pool/picks are snapshots of a short-lived live event, not
  -- entities other features join against. Completed/cancelled drafts stay
  -- as rows only until the next draft starts (the completed teams also get
  -- logged into matchmaking_draws so Team-Historie shows them).
  CREATE TABLE IF NOT EXISTS drafts (
    id          TEXT PRIMARY KEY,
    event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    game_id     TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    status      TEXT NOT NULL,          -- 'active' | 'completed' | 'cancelled'
    captain_ids TEXT NOT NULL,          -- JSON: [playerId, ...] (one per team, in seat order)
    pool_ids    TEXT NOT NULL,          -- JSON: remaining un-picked player ids
    picks       TEXT NOT NULL,          -- JSON: [{ captainIndex, playerId, pickedAt }, ...]
    created_at  INTEGER NOT NULL
  );

  -- Durchsagen ("Essen ist da!"): durable communication records. Group/event
  -- ownership and recipient snapshots are added by the Phase-5c migration;
  -- transport delivery intentionally remains separate.
  CREATE TABLE IF NOT EXISTS broadcasts (
    id         TEXT PRIMARY KEY,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    message    TEXT NOT NULL,
    ends_at    INTEGER NOT NULL,
    ended_at   INTEGER,
    created_at INTEGER NOT NULL
  );

  -- Notification history recorded for notifyPlayers() and data-only
  -- communication producers, regardless of how many devices were actually
  -- subscribed. Read two ways: the Kiosk's newest-active banner and the
  -- header's per-player notification center. player_ids is the JSON recipient
  -- list the center filters by (NULL on rows from before the feed existed = show to
  -- everyone); url is the deep link the notification opens; audience marks
  -- personally-targeted pushes ('direct', e.g. "dein Match ist bereit")
  -- apart from group-wide ones ('all'). Still not a per-recipient delivery
  -- record - push_subscriptions handles the actual delivery targets.
  CREATE TABLE IF NOT EXISTS push_log (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL,
    url        TEXT,
    audience   TEXT NOT NULL DEFAULT 'all',
    player_ids TEXT,
    topic_key  TEXT,
    expires_at INTEGER,
    resolved_at INTEGER,
    created_at INTEGER NOT NULL
  );

  -- Per-player read state for the notification center. The push log remains
  -- intact as notification history.
  CREATE TABLE IF NOT EXISTS push_log_seen (
    push_id    TEXT NOT NULL REFERENCES push_log(id) ON DELETE CASCADE,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    seen_at    INTEGER NOT NULL,
    PRIMARY KEY (push_id, player_id)
  );

  -- Per-player removal from the notification center. The shared push log
  -- itself remains intact for every other recipient and for audit/history.
  CREATE TABLE IF NOT EXISTS push_log_hidden (
    push_id    TEXT NOT NULL REFERENCES push_log(id) ON DELETE CASCADE,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hidden_at  INTEGER NOT NULL,
    PRIMARY KEY (push_id, player_id)
  );

  CREATE TABLE IF NOT EXISTS quiz_questions (
    id         TEXT PRIMARY KEY,
    question   TEXT NOT NULL,
    answers    TEXT NOT NULL,
    category   TEXT,
    difficulty TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quiz_seen (
    question_id TEXT NOT NULL REFERENCES quiz_questions(id) ON DELETE CASCADE,
    player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    seen_at     INTEGER NOT NULL,
    was_correct INTEGER,
    PRIMARY KEY (question_id, player_id)
  );

  CREATE TABLE IF NOT EXISTS scribble_words (
    id         TEXT PRIMARY KEY,
    word       TEXT NOT NULL,
    difficulty TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scribble_seen (
    word_id     TEXT NOT NULL REFERENCES scribble_words(id) ON DELETE CASCADE,
    player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    seen_at     INTEGER NOT NULL,
    PRIMARY KEY (word_id, player_id)
  );

  CREATE TABLE IF NOT EXISTS scribble_drawings (
    id              TEXT PRIMARY KEY,
    match_id        TEXT NOT NULL,
    round_number    INTEGER NOT NULL,
    turn_number     INTEGER NOT NULL,
    artist_id       TEXT REFERENCES players(id) ON DELETE SET NULL,
    artist_name     TEXT NOT NULL,
    word            TEXT NOT NULL,
    draw_ops        TEXT NOT NULL,
    is_round_winner INTEGER NOT NULL DEFAULT 0,
    is_ai_match     INTEGER NOT NULL DEFAULT 0,
    created_at      INTEGER NOT NULL,
    UNIQUE (match_id, turn_number)
  );

  CREATE TABLE IF NOT EXISTS scribble_drawing_reactions (
    drawing_id TEXT NOT NULL REFERENCES scribble_drawings(id) ON DELETE CASCADE,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reaction   TEXT NOT NULL CHECK (reaction IN ('cool', 'creative', 'funny')),
    created_at INTEGER NOT NULL,
    PRIMARY KEY (drawing_id, player_id)
  );

  CREATE TABLE IF NOT EXISTS scribble_drawing_favorites (
    match_id    TEXT NOT NULL,
    round_number INTEGER NOT NULL,
    player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    drawing_id  TEXT NOT NULL REFERENCES scribble_drawings(id) ON DELETE CASCADE,
    created_at  INTEGER NOT NULL,
    PRIMARY KEY (match_id, round_number, player_id)
  );

  CREATE TABLE IF NOT EXISTS arcade_results (
    id          TEXT PRIMARY KEY,
    game_type   TEXT NOT NULL,
    winner_id   TEXT REFERENCES players(id) ON DELETE SET NULL,
    players     TEXT NOT NULL,
    scores      TEXT NOT NULL,
    reason      TEXT NOT NULL,
    started_at  INTEGER NOT NULL,
    ended_at    INTEGER NOT NULL,
    source_match_id TEXT
  );

  -- Info-Board: the answers to the questions everyone asks five times per
  -- evening (WLAN password, Discord link, game-server IPs, house rules).
  -- Plain title+content entries; group/event ownership and moderation roles
  -- are applied by the Phase-5c migration and REST router.
  CREATE TABLE IF NOT EXISTS info_entries (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  -- Sammelbestellungen ("wer will was von Luigi's"): one order is opened,
  -- everyone adds their own items while it's open, closing freezes the list
  -- for reading out to the phone/delivery app. price_cents is optional —
  -- splitting the bill is the usual pain, but forcing prices would slow
  -- down the common "just write what you want" case.
  CREATE TABLE IF NOT EXISTS food_orders (
    id           TEXT PRIMARY KEY,
    event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title        TEXT NOT NULL,
    created_by   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at   INTEGER NOT NULL,
    closed_at    INTEGER,
    finalized_at INTEGER, -- set by the creator/admin once closed; reversible via /reopen, which clears it back to closed
    send_at      INTEGER, -- optional, editable: when the order will actually be placed/picked up
    notes        TEXT,    -- optional, editable: free-text info (e.g. "bar zahlen", "Mindestbestellwert 15€")
    link         TEXT,    -- optional, editable: URL to the menu/delivery service
    paypal_link  TEXT,    -- optional, editable: PayPal(.me) link co-orderers pay their share to
    tip_percent  INTEGER  -- optional, editable: 0-100, added on top of the paypal_link payment amount
  );

  CREATE TABLE IF NOT EXISTS food_order_items (
    id          TEXT PRIMARY KEY,
    order_id    TEXT NOT NULL REFERENCES food_orders(id) ON DELETE CASCADE,
    player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    quantity    INTEGER NOT NULL DEFAULT 1,
    price_cents INTEGER,
    paid        INTEGER NOT NULL DEFAULT 0,
    paid_by     TEXT REFERENCES players(id) ON DELETE SET NULL, -- who last marked it paid; NULL while unpaid
    paid_at     INTEGER, -- when it was last marked paid; NULL while unpaid
    created_at  INTEGER NOT NULL
  );

  -- An-/Abreise: one self-service row per player/event, plus separate
  -- arrival/departure carpool groups that players can join/leave.
  CREATE TABLE IF NOT EXISTS arrivals (
    event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    arrival_at   INTEGER,
    departure_at INTEGER,
    note         TEXT,
    updated_at   INTEGER NOT NULL,
    PRIMARY KEY (event_id, player_id)
  );

  -- created_by is always the driver (enforced in arrivals.ts: can't leave,
  -- only delete the whole group) - start_at/start_location/eta_at are the
  -- driver's plan (when/where they set off, and when they expect to
  -- arrive), seats_total caps how many others (not counting the driver) can
  -- join via carpool_members.
  CREATE TABLE IF NOT EXISTS carpools (
    id             TEXT PRIMARY KEY,
    event_id       TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    direction      TEXT NOT NULL,
    label          TEXT NOT NULL,
    start_at       INTEGER,
    start_location TEXT,
    eta_at         INTEGER,
    seats_total    INTEGER NOT NULL DEFAULT 3,
    created_by     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at     INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS carpool_members (
    carpool_id TEXT NOT NULL REFERENCES carpools(id) ON DELETE CASCADE,
    player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    PRIMARY KEY (carpool_id, player_id)
  );

  CREATE INDEX IF NOT EXISTS idx_skills_game ON skills(game_id);
  CREATE INDEX IF NOT EXISTS idx_preferences_game ON preferences(game_id);
  CREATE INDEX IF NOT EXISTS idx_live_status_games_game ON live_status_games(game_id);
  CREATE INDEX IF NOT EXISTS idx_votes_round ON votes(round);
  CREATE INDEX IF NOT EXISTS idx_votes_event ON votes(event_id);
  CREATE INDEX IF NOT EXISTS idx_vote_rounds_event ON vote_rounds(event_id);
  CREATE INDEX IF NOT EXISTS idx_seat_neighbors_event_player ON seat_neighbors(event_id, player_id);
  CREATE INDEX IF NOT EXISTS idx_matches_game ON matches(game_id);
  CREATE INDEX IF NOT EXISTS idx_matches_event ON matches(event_id);
  CREATE INDEX IF NOT EXISTS idx_matchmaking_draws_event ON matchmaking_draws(event_id);
  CREATE INDEX IF NOT EXISTS idx_matchmaking_draws_game ON matchmaking_draws(game_id);
  CREATE INDEX IF NOT EXISTS idx_tournaments_event ON tournaments(event_id);
  CREATE INDEX IF NOT EXISTS idx_tournament_teams_tournament ON tournament_teams(tournament_id);
  CREATE INDEX IF NOT EXISTS idx_tournament_matches_tournament ON tournament_matches(tournament_id);
  CREATE INDEX IF NOT EXISTS idx_play_sessions_player ON play_sessions(player_id);
  CREATE INDEX IF NOT EXISTS idx_play_sessions_game ON play_sessions(game_id);
  CREATE INDEX IF NOT EXISTS idx_play_sessions_open ON play_sessions(ended_at);
  CREATE INDEX IF NOT EXISTS idx_play_sessions_event ON play_sessions(event_id);
  CREATE INDEX IF NOT EXISTS idx_push_subscriptions_player ON push_subscriptions(player_id);
  CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status);
  CREATE INDEX IF NOT EXISTS idx_broadcasts_created ON broadcasts(created_at);
  CREATE INDEX IF NOT EXISTS idx_push_log_created ON push_log(created_at);
  CREATE INDEX IF NOT EXISTS idx_push_log_seen_player ON push_log_seen(player_id, push_id);
  CREATE INDEX IF NOT EXISTS idx_push_log_hidden_player ON push_log_hidden(player_id, push_id);
  CREATE INDEX IF NOT EXISTS idx_quiz_seen_player ON quiz_seen(player_id);
  CREATE INDEX IF NOT EXISTS idx_scribble_seen_player ON scribble_seen(player_id);
  CREATE INDEX IF NOT EXISTS idx_scribble_drawings_artist ON scribble_drawings(artist_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_scribble_drawings_winners ON scribble_drawings(is_round_winner, created_at);
  CREATE INDEX IF NOT EXISTS idx_scribble_reactions_player ON scribble_drawing_reactions(player_id);
  CREATE INDEX IF NOT EXISTS idx_scribble_favorites_drawing ON scribble_drawing_favorites(drawing_id);
  CREATE INDEX IF NOT EXISTS idx_food_orders_event ON food_orders(event_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_food_order_items_order ON food_order_items(order_id);
  CREATE INDEX IF NOT EXISTS idx_arrivals_event ON arrivals(event_id, arrival_at, departure_at);
  CREATE INDEX IF NOT EXISTS idx_carpools_event ON carpools(event_id, direction, created_at);
  CREATE INDEX IF NOT EXISTS idx_carpool_members_carpool ON carpool_members(carpool_id);
`);

type Migration = {
  version: number;
  name: string;
  up: () => void;
  // Rebuilding a table that other tables reference via FOREIGN KEY (rename-out,
  // recreate, copy back, rename-in) needs `PRAGMA foreign_keys = OFF` for the
  // duration, because SQLite otherwise fires each referencing row's ON DELETE
  // action (e.g. CASCADE) the moment the referenced table is dropped — wiping
  // the very child rows the rebuild is supposed to preserve. That pragma is a
  // documented no-op while a transaction is open, so it cannot be toggled
  // inside the shared per-migration transaction below; this flag makes
  // runRegisteredMigrations() run this one migration in its own transaction
  // with foreign keys off, then verify referential integrity with
  // `PRAGMA foreign_key_check` inside the same transaction, before recording
  // the migration as applied, and always restore `foreign_keys = ON`
  // afterwards (success or failure) since the rest of the app relies on it
  // staying enforced.
  disableForeignKeysForRebuild?: boolean;
};

// The initial schema above is the baseline for new databases. The numbered
// migrations below bring older databases to that same baseline and keep a
// durable record of which upgrade steps have already run.
db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  );
`);

const hasAppliedMigration = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?');
const recordMigration = db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)');

// Migrations are declared throughout this file in roughly the order they were
// written, but a handful landed out of order across parallel branches (v44 and
// v45 sit textually before v41–v43). Executing them in declaration order would
// apply a higher version before a lower one. To make "lower versions always run
// first" a structural guarantee — rather than a property of how the calls below
// happen to be arranged — every migration is only *registered* here and then
// executed together, sorted by version, by runRegisteredMigrations() once all
// registrations are in place (see the call near the end of this file).
const registeredMigrations: Migration[] = [];
const registeredMigrationVersions = new Set<number>();
let migrationsHaveRun = false;

function registerMigration(migration: Migration): void {
  // Fail fast if a migration is registered after runRegisteredMigrations() has
  // already fired: it would land in the array but never execute (silently
  // leaving the DB one version behind). New migrations must be registered
  // above the runner call, alongside the others.
  if (migrationsHaveRun) {
    throw new Error(
      `Migration ${migration.version} (${migration.name}) wurde nach dem Migrationslauf registriert — Registrierung muss vor runRegisteredMigrations() erfolgen`,
    );
  }
  if (registeredMigrationVersions.has(migration.version)) {
    throw new Error(`Doppelte Migrationsversion ${migration.version} (${migration.name})`);
  }
  registeredMigrationVersions.add(migration.version);
  registeredMigrations.push(migration);
}

// Registered migrations in strict ascending version order, independent of the
// textual registration order above.
function migrationsInRunOrder(): Migration[] {
  return [...registeredMigrations].sort((a, b) => a.version - b.version);
}

// Runs every registered migration that has not been applied yet, in ascending
// version order. Each version is still guarded individually via
// schema_migrations, so an already migrated database re-runs nothing and no
// version is skipped — only the never-applied ones execute, oldest first.
function runMigrationWithForeignKeysDisabled(migration: Migration): void {
  // Must run outside any open transaction: `PRAGMA foreign_keys` is a no-op
  // once a BEGIN is in flight, so this call has to happen before the
  // transaction below starts, not inside it.
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      migration.up();
      // Checked inside the transaction, before recording the migration as
      // applied: throwing here rolls the migration's own DDL back right
      // alongside the schema_migrations insert, so a violation can never
      // leave a broken schema recorded as a successfully applied version.
      const orphans = db.pragma('foreign_key_check') as unknown[];
      if (orphans.length > 0) {
        throw new Error(
          `Migration ${migration.version} (${migration.name}) left dangling foreign keys: ${JSON.stringify(orphans)}`,
        );
      }
      recordMigration.run(migration.version, migration.name, Date.now());
    })();
  } finally {
    // Restored unconditionally: on success this simply re-enables the pragma
    // the app expects for the rest of its lifetime; on failure the throw above
    // (or from migration.up() itself) already rolled the transaction back, so
    // this just leaves the connection in its normal enforced state.
    db.pragma('foreign_keys = ON');
  }
}

function runRegisteredMigrations(): void {
  migrationsHaveRun = true;
  for (const migration of migrationsInRunOrder()) {
    if (hasAppliedMigration.get(migration.version)) continue;
    if (migration.disableForeignKeysForRebuild) {
      runMigrationWithForeignKeysDisabled(migration);
      continue;
    }
    db.transaction(() => {
      migration.up();
      recordMigration.run(migration.version, migration.name, Date.now());
    })();
  }
}

// Exposed for the migration tests: the versions in the exact order they will
// run (ascending), so a regression back to declaration-order execution is
// caught even though the two orders currently converge on the same schema.
export function getMigrationRunOrder(): number[] {
  return migrationsInRunOrder().map((migration) => migration.version);
}

export function getAppliedMigrations(): Array<{ version: number; name: string; applied_at: number }> {
  return db.prepare('SELECT version, name, applied_at FROM schema_migrations ORDER BY version').all() as Array<{
    version: number;
    name: string;
    applied_at: number;
  }>;
}

// Migration: older databases were created before the `avatar` column existed.
// CREATE TABLE IF NOT EXISTS above only applies to brand-new databases, so
// add it here if missing (checked via PRAGMA rather than a version counter —
// simple and idempotent, matches the size of this project).
function migrateAvatarColumn(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'avatar')) return;
  db.exec('ALTER TABLE players ADD COLUMN avatar TEXT');
}
registerMigration({ version: 1, name: 'add players.avatar', up: migrateAvatarColumn });

// Migration: older databases predate the is_admin moderation flag.
function migrateAdminColumn(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'is_admin')) return;
  db.exec('ALTER TABLE players ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
}
registerMigration({ version: 2, name: 'add players.is_admin', up: migrateAdminColumn });

// Migration: older databases predate the is_test flag for admin-seeded test
// players (see testUsers.ts).
function migrateTestColumn(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'is_test')) return;
  db.exec('ALTER TABLE players ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0');
}
registerMigration({ version: 3, name: 'add players.is_test', up: migrateTestColumn });

// Migration: older databases predate the optional real_name column (the
// actual person's name, shown in small next to the gamer name in the
// seating plan).
function migrateRealNameColumn(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'real_name')) return;
  db.exec('ALTER TABLE players ADD COLUMN real_name TEXT');
}
registerMigration({ version: 4, name: 'add players.real_name', up: migrateRealNameColumn });

function migrateGameIconImageColumn(): void {
  const columns = db.prepare('PRAGMA table_info(games)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'icon_image')) return;
  db.exec('ALTER TABLE games ADD COLUMN icon_image TEXT');
}
registerMigration({ version: 5, name: 'add games.icon_image', up: migrateGameIconImageColumn });

function migrateGameArcadeKeyColumn(): void {
  const columns = db.prepare('PRAGMA table_info(games)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'arcade_key')) return;
  db.exec('ALTER TABLE games ADD COLUMN arcade_key TEXT');
}
registerMigration({ version: 6, name: 'add games.arcade_key', up: migrateGameArcadeKeyColumn });

// Migration: older databases predate the games/game_catalog merge (see
// server/CLAUDE.md games reorg) — games itself needs the catalog columns
// added, and if a standalone game_catalog table still exists from before the
// merge, its rows get folded into games (and its old 1-5 ratings into
// preferences, ×2 onto the shared 1-10 scale) before the legacy tables are
// dropped. A brand-new database gets both already via the schema above and
// never creates game_catalog in the first place, so this is a no-op there.
function migrateGamesCatalogMergeColumns(): void {
  const columns = db.prepare('PRAGMA table_info(games)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((c) => c.name === name);
  if (!has('platform')) db.exec('ALTER TABLE games ADD COLUMN platform TEXT');
  if (!has('platform_url')) db.exec('ALTER TABLE games ADD COLUMN platform_url TEXT');
  if (!has('trailer_url')) db.exec('ALTER TABLE games ADD COLUMN trailer_url TEXT');
  if (!has('status')) db.exec("ALTER TABLE games ADD COLUMN status TEXT NOT NULL DEFAULT 'catalog'");
  if (!has('created_by'))
    db.exec('ALTER TABLE games ADD COLUMN created_by TEXT REFERENCES players(id) ON DELETE SET NULL');
}
registerMigration({ version: 7, name: 'add games catalog columns', up: migrateGamesCatalogMergeColumns });

function migrateLegacyGameCatalogIntoGames(): void {
  const catalogTableExists = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game_catalog'`)
    .get();
  if (!catalogTableExists) return;

  interface LegacyCatalogRow {
    id: string;
    title: string;
    platform: string | null;
    platform_url: string | null;
    trailer_url: string | null;
    is_suggestion: number;
    created_by: string | null;
    created_at: number;
  }
  const catalogRows = db.prepare('SELECT * FROM game_catalog').all() as LegacyCatalogRow[];
  const findGameByName = db.prepare('SELECT id FROM games WHERE name = ? COLLATE NOCASE');
  // COALESCE: a title that already exists as a game (e.g. "Rocket League" was
  // both a tracked game and a catalog entry before the merge) only gets its
  // blank catalog fields filled in — the tracked row's own data always wins.
  const fillMissing = db.prepare(
    `UPDATE games SET platform = COALESCE(platform, ?), platform_url = COALESCE(platform_url, ?), trailer_url = COALESCE(trailer_url, ?) WHERE id = ?`,
  );
  const insertGame = db.prepare(
    `INSERT INTO games (id, name, icon, min_team_size, max_team_size, created_at, platform, platform_url, trailer_url, status, created_by)
     VALUES (?, ?, '🎮', 1, 5, ?, ?, ?, ?, ?, ?)`,
  );

  // catalog_id -> the games.id its ratings should be re-homed to.
  const resolvedGameId = new Map<string, string>();

  db.transaction(() => {
    for (const row of catalogRows) {
      const existing = findGameByName.get(row.title) as { id: string } | undefined;
      if (existing) {
        fillMissing.run(row.platform, row.platform_url, row.trailer_url, existing.id);
        resolvedGameId.set(row.id, existing.id);
      } else {
        insertGame.run(
          row.id,
          row.title,
          row.created_at,
          row.platform,
          row.platform_url,
          row.trailer_url,
          row.is_suggestion ? 'suggestion' : 'catalog',
          row.created_by,
        );
        resolvedGameId.set(row.id, row.id);
      }
    }

    const ratingRows = db.prepare('SELECT catalog_id, player_id, rating FROM game_catalog_ratings').all() as Array<{
      catalog_id: string;
      player_id: string;
      rating: number;
    }>;
    // Never overwrites a preference the player already has on the merged
    // game — the 1-10 "Bock" scale (changeable on a whim throughout the LAN)
    // is more current than a one-time 1-5 catalog rating from before the merge.
    const insertPreference = db.prepare(
      'INSERT OR IGNORE INTO preferences (player_id, game_id, rating) VALUES (?, ?, ?)',
    );
    for (const r of ratingRows) {
      const gameId = resolvedGameId.get(r.catalog_id);
      if (!gameId) continue;
      insertPreference.run(r.player_id, gameId, Math.min(10, r.rating * 2));
    }

    db.exec('DROP TABLE game_catalog_ratings');
    db.exec('DROP TABLE game_catalog_interest');
    db.exec('DROP TABLE game_catalog');
  })();
}
registerMigration({ version: 8, name: 'merge legacy game catalog', up: migrateLegacyGameCatalogIntoGames });

// Migration: older databases predate the optional "wann geht's raus"
// send_at field on food orders.
function migrateFoodOrderSendAtColumn(): void {
  const columns = db.prepare('PRAGMA table_info(food_orders)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'send_at')) return;
  db.exec('ALTER TABLE food_orders ADD COLUMN send_at INTEGER');
}
registerMigration({ version: 9, name: 'add food_orders.send_at', up: migrateFoodOrderSendAtColumn });

// Migration: older databases predate the optional notes/link fields on food
// orders (free-text info + link to the menu/delivery service).
function migrateFoodOrderNotesLinkColumns(): void {
  const columns = db.prepare('PRAGMA table_info(food_orders)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((c) => c.name === name);
  if (!has('notes')) db.exec('ALTER TABLE food_orders ADD COLUMN notes TEXT');
  if (!has('link')) db.exec('ALTER TABLE food_orders ADD COLUMN link TEXT');
}
registerMigration({ version: 10, name: 'add food order notes links', up: migrateFoodOrderNotesLinkColumns });

// Migration: older databases predate the carpool driver plan (when/where
// they start, ETA, seat count).
function migrateCarpoolPlanColumns(): void {
  const columns = db.prepare('PRAGMA table_info(carpools)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((c) => c.name === name);
  if (!has('start_at')) db.exec('ALTER TABLE carpools ADD COLUMN start_at INTEGER');
  if (!has('start_location')) db.exec('ALTER TABLE carpools ADD COLUMN start_location TEXT');
  if (!has('eta_at')) db.exec('ALTER TABLE carpools ADD COLUMN eta_at INTEGER');
  if (!has('seats_total')) db.exec('ALTER TABLE carpools ADD COLUMN seats_total INTEGER NOT NULL DEFAULT 3');
}
registerMigration({ version: 11, name: 'add carpool plan columns', up: migrateCarpoolPlanColumns });

// Migration: older databases predate the group-knockout format and score
// tracking (both added together) — add the columns they need if missing.
function migrateTournamentColumns(): void {
  const tournamentColumns = db.prepare('PRAGMA table_info(tournaments)').all() as Array<{ name: string }>;
  const has = (name: string) => tournamentColumns.some((c) => c.name === name);
  if (!has('track_score')) db.exec('ALTER TABLE tournaments ADD COLUMN track_score INTEGER NOT NULL DEFAULT 0');
  if (!has('group_count')) db.exec('ALTER TABLE tournaments ADD COLUMN group_count INTEGER');
  if (!has('advancers_per_group')) db.exec('ALTER TABLE tournaments ADD COLUMN advancers_per_group INTEGER');

  const teamColumns = db.prepare('PRAGMA table_info(tournament_teams)').all() as Array<{ name: string }>;
  if (!teamColumns.some((c) => c.name === 'group_index')) {
    db.exec('ALTER TABLE tournament_teams ADD COLUMN group_index INTEGER');
  }

  const matchColumns = db.prepare('PRAGMA table_info(tournament_matches)').all() as Array<{ name: string }>;
  const hasMatchCol = (name: string) => matchColumns.some((c) => c.name === name);
  if (!hasMatchCol('stage')) db.exec('ALTER TABLE tournament_matches ADD COLUMN stage TEXT');
  if (!hasMatchCol('group_index')) db.exec('ALTER TABLE tournament_matches ADD COLUMN group_index INTEGER');
  if (!hasMatchCol('score_a')) db.exec('ALTER TABLE tournament_matches ADD COLUMN score_a INTEGER');
  if (!hasMatchCol('score_b')) db.exec('ALTER TABLE tournament_matches ADD COLUMN score_b INTEGER');

  if (!has('lobby_name')) db.exec('ALTER TABLE tournaments ADD COLUMN lobby_name TEXT');
  if (!has('lobby_password')) db.exec('ALTER TABLE tournaments ADD COLUMN lobby_password TEXT');
}
registerMigration({ version: 12, name: 'add tournament columns', up: migrateTournamentColumns });

// Migration: older databases predate linking a matchmaking draw to the match
// result eventually recorded for it (Team-Historie -> Ergebnis-Historie).
function migrateMatchmakingDrawsColumns(): void {
  const columns = db.prepare('PRAGMA table_info(matchmaking_draws)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'match_id')) {
    db.exec('ALTER TABLE matchmaking_draws ADD COLUMN match_id TEXT REFERENCES matches(id) ON DELETE SET NULL');
  }
  if (!columns.some((c) => c.name === 'source')) {
    db.exec('ALTER TABLE matchmaking_draws ADD COLUMN source TEXT');
  }
}
registerMigration({ version: 13, name: 'add matchmaking draw columns', up: migrateMatchmakingDrawsColumns });

// Migration: older databases predate the foreground-game tracking columns
// (which game of possibly several is actually focused right now).
function migrateForegroundColumns(): void {
  const liveStatusColumns = db.prepare('PRAGMA table_info(live_status)').all() as Array<{ name: string }>;
  if (!liveStatusColumns.some((c) => c.name === 'activity_tracked')) {
    db.exec('ALTER TABLE live_status ADD COLUMN activity_tracked INTEGER NOT NULL DEFAULT 0');
  }
  const liveStatusGamesColumns = db.prepare('PRAGMA table_info(live_status_games)').all() as Array<{ name: string }>;
  if (!liveStatusGamesColumns.some((c) => c.name === 'is_foreground')) {
    db.exec('ALTER TABLE live_status_games ADD COLUMN is_foreground INTEGER NOT NULL DEFAULT 0');
  }
}
registerMigration({ version: 14, name: 'add foreground columns', up: migrateForegroundColumns });

// Migration: older databases predate the points-mode voting round (added
// alongside the "Bock"/preference feature). votes used to have
// UNIQUE(player_id, round) and no points column; points-mode needs several
// rows per player per round (one per game they gave points to), so the
// constraint has to widen to (player_id, round, game_id). better-sqlite3
// can't ALTER an inline UNIQUE constraint, so detect the old one via
// index_info and rebuild the table when found; the points column and
// vote_rounds.mode are plain ADD COLUMNs.
function migrateVotesPointsMode(): void {
  const voteRoundsColumns = db.prepare('PRAGMA table_info(vote_rounds)').all() as Array<{ name: string }>;
  if (!voteRoundsColumns.some((c) => c.name === 'mode')) {
    db.exec("ALTER TABLE vote_rounds ADD COLUMN mode TEXT NOT NULL DEFAULT 'single'");
  }

  const voteColumns = db.prepare('PRAGMA table_info(votes)').all() as Array<{ name: string }>;
  const hasPoints = voteColumns.some((c) => c.name === 'points');

  const indexes = db.prepare('PRAGMA index_list(votes)').all() as Array<{ name: string; unique: number }>;
  const oldUniqueIndex = indexes.find((idx) => {
    if (!idx.unique) return false;
    const cols = (db.prepare(`PRAGMA index_info(${idx.name})`).all() as Array<{ name: string }>).map((c) => c.name);
    return cols.length === 2 && cols[0] === 'player_id' && cols[1] === 'round';
  });

  if (hasPoints && !oldUniqueIndex) return; // already migrated, or a fresh DB

  db.transaction(() => {
    if (!hasPoints) db.exec('ALTER TABLE votes ADD COLUMN points INTEGER');
    if (oldUniqueIndex) {
      db.exec(`
        CREATE TABLE votes_new (
          id         TEXT PRIMARY KEY,
          player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
          game_id    TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
          event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          round      INTEGER NOT NULL,
          points     INTEGER CHECK (points IS NULL OR points BETWEEN 1 AND 10),
          created_at INTEGER NOT NULL,
          UNIQUE (player_id, round, game_id)
        );
      `);
      db.exec(
        'INSERT INTO votes_new (id, player_id, game_id, event_id, round, points, created_at) ' +
          'SELECT id, player_id, game_id, event_id, round, points, created_at FROM votes',
      );
      db.exec('DROP TABLE votes');
      db.exec('ALTER TABLE votes_new RENAME TO votes');
      db.exec('CREATE INDEX IF NOT EXISTS idx_votes_round ON votes(round)');
      db.exec('CREATE INDEX IF NOT EXISTS idx_votes_event ON votes(event_id)');
    }
  })();
}
registerMigration({ version: 15, name: 'add votes points mode', up: migrateVotesPointsMode });

// Migration: older databases predate the round title/info/selected-games
// fields (a round used to be identified only by its number and mode).
function migrateVoteRoundsMetaColumns(): void {
  const columns = db.prepare('PRAGMA table_info(vote_rounds)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'title')) db.exec('ALTER TABLE vote_rounds ADD COLUMN title TEXT');
  if (!columns.some((c) => c.name === 'info')) db.exec('ALTER TABLE vote_rounds ADD COLUMN info TEXT');
  if (!columns.some((c) => c.name === 'selected_game_ids')) {
    db.exec('ALTER TABLE vote_rounds ADD COLUMN selected_game_ids TEXT');
  }
}
registerMigration({ version: 16, name: 'add vote round metadata', up: migrateVoteRoundsMetaColumns });

// Migration: older databases predate the optional location/description
// event fields.
function migrateEventColumns(): void {
  const columns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((c) => c.name === name);
  if (!has('location')) db.exec('ALTER TABLE events ADD COLUMN location TEXT');
  if (!has('description')) db.exec('ALTER TABLE events ADD COLUMN description TEXT');
}
registerMigration({ version: 17, name: 'add event location and description', up: migrateEventColumns });

// Fixed id for the permanent "außerhalb von Events" sentinel — see the
// `events` table comment above for why this exists. Exported so events.ts
// can recognize/exclude it without duplicating the constant.
export const OUTSIDE_EVENTS_ID = 'outside-events';
export const DEFAULT_GROUP_ID = 'default-group';
// Stable id for the permanently available workspace every account belongs to.
// Unlike OUTSIDE_EVENTS_ID this is a real, user-selectable event.
export const BASE_EVENT_ID = 'instance-base-event';

// Migration: older databases predate the tracking_enabled/ended_at event
// columns, event_participants, and players.tracking_paused (all added
// together, replacing the old "exactly one active event" model with
// "several events, at most one tracking"). If this is an upgrade (the
// columns didn't exist yet), preserve continuity by turning tracking on for
// whichever event used to be "active" under the old model and rostering
// every current player onto it — otherwise an in-progress LAN would
// silently stop being tracked the moment the server restarts on the new
// version.
function migrateEventTrackingColumns(): void {
  const columns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  const isUpgrade = !columns.some((c) => c.name === 'tracking_enabled');
  if (isUpgrade) db.exec('ALTER TABLE events ADD COLUMN tracking_enabled INTEGER NOT NULL DEFAULT 0');
  if (!columns.some((c) => c.name === 'ended_at')) db.exec('ALTER TABLE events ADD COLUMN ended_at INTEGER');

  db.exec(`
    CREATE TABLE IF NOT EXISTS event_participants (
      event_id  TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      PRIMARY KEY (event_id, player_id)
    );
  `);

  const playerColumns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (!playerColumns.some((c) => c.name === 'tracking_paused')) {
    db.exec('ALTER TABLE players ADD COLUMN tracking_paused INTEGER NOT NULL DEFAULT 0');
  }

  if (isUpgrade) {
    const previousActiveId = getState('active_event_id');
    if (previousActiveId) {
      db.prepare('UPDATE events SET tracking_enabled = 1 WHERE id = ?').run(previousActiveId);
      const players = db.prepare('SELECT id FROM players').all() as Array<{ id: string }>;
      const insertParticipant = db.prepare(
        'INSERT OR IGNORE INTO event_participants (event_id, player_id) VALUES (?, ?)',
      );
      for (const p of players) insertParticipant.run(previousActiveId, p.id);
    }
  }
}
// Called further down, once app_state (and getState/setState) exist — see
// the call site right after those are defined.

// Gamer names must be unique across the whole player list (case-insensitive)
// so invited players can tell each other apart. A unique index rather than a
// column constraint so it also applies to databases migrating in from before
// this rule existed. Wrapped defensively: if an existing database somehow
// already has two players sharing a name, creating the index would throw and
// take the whole server down on startup, which would be far worse than
// leaving the (rare, pre-existing) duplicate unenforced until someone renames
// one of them.
function ensureUniquePlayerNames(): void {
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_players_name_unique ON players (name COLLATE NOCASE)');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('Konnte eindeutigen Namens-Index nicht anlegen (vermutlich Duplikate in bestehenden Daten):', err);
  }
}
ensureUniquePlayerNames();

// Key/value table for small bits of server state (e.g. current vote round).
db.exec(`
  CREATE TABLE IF NOT EXISTS app_state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

export function getState(key: string): string | undefined {
  const row = db.prepare('SELECT value FROM app_state WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value;
}

export function setState(key: string, value: string): void {
  db.prepare(
    `INSERT INTO app_state (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

// Needs app_state (just above) to exist first for its upgrade-continuity
// backfill, which reads the old active_event_id key.
registerMigration({ version: 18, name: 'add event tracking', up: migrateEventTrackingColumns });

// Historical one-time backfill from the retired all-admin phase. It remains
// idempotent for databases that have already recorded the migration; new
// players are regular participants again (see routes/players.ts).
function migrateAllPlayersAdminBackfill(): void {
  if (getState('all_players_admin_backfill') === 'done') return;
  db.exec('UPDATE players SET is_admin = 1');
  setState('all_players_admin_backfill', 'done');
}
registerMigration({ version: 19, name: 'backfill player admins', up: migrateAllPlayersAdminBackfill });

function migrateSeatNeighborsSourceColumn(): void {
  const columns = db.prepare('PRAGMA table_info(seat_neighbors)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'source')) return;
  db.exec("ALTER TABLE seat_neighbors ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'");
}
registerMigration({ version: 20, name: 'add seat neighbor source', up: migrateSeatNeighborsSourceColumn });

// Migration: older databases predate the notification center's extra
// push_log fields (deep-link url, recipient list, all/direct audience).
// Legacy rows keep player_ids = NULL, which the center treats as "for
// everyone" — the old log never recorded recipients.
function migratePushLogFeedColumns(): void {
  const columns = db.prepare('PRAGMA table_info(push_log)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((c) => c.name === name);
  if (!has('url')) db.exec('ALTER TABLE push_log ADD COLUMN url TEXT');
  if (!has('audience')) db.exec("ALTER TABLE push_log ADD COLUMN audience TEXT NOT NULL DEFAULT 'all'");
  if (!has('player_ids')) db.exec('ALTER TABLE push_log ADD COLUMN player_ids TEXT');
}
registerMigration({ version: 21, name: 'add push log feed columns', up: migratePushLogFeedColumns });

// Migration: the "Jetzt zocken" ping feature was removed (spontaneous
// play requests go through Durchsagen or a vote round instead) — drop its
// tables from databases that still carry them. Dropping a table drops its
// indexes with it.
function removeGamePingTables(): void {
  // Kept as a no-op migration marker. Phase 5c restores this domain in
  // migration 35; databases upgrading from before version 22 must retain
  // their legacy rows so that migration can preserve them as group history.
}
registerMigration({ version: 22, name: 'remove game ping tables', up: removeGamePingTables });

function createScribbleGalleryTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS scribble_drawings (
      id              TEXT PRIMARY KEY,
      match_id        TEXT NOT NULL,
      round_number    INTEGER NOT NULL,
      turn_number     INTEGER NOT NULL,
      artist_id       TEXT REFERENCES players(id) ON DELETE SET NULL,
      artist_name     TEXT NOT NULL,
      word            TEXT NOT NULL,
      draw_ops        TEXT NOT NULL,
      is_round_winner INTEGER NOT NULL DEFAULT 0,
      created_at      INTEGER NOT NULL,
      UNIQUE (match_id, turn_number)
    );
    CREATE TABLE IF NOT EXISTS scribble_drawing_reactions (
      drawing_id TEXT NOT NULL REFERENCES scribble_drawings(id) ON DELETE CASCADE,
      player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      reaction   TEXT NOT NULL CHECK (reaction IN ('cool', 'creative', 'funny')),
      created_at INTEGER NOT NULL,
      PRIMARY KEY (drawing_id, player_id)
    );
    CREATE TABLE IF NOT EXISTS scribble_drawing_favorites (
      match_id      TEXT NOT NULL,
      round_number  INTEGER NOT NULL,
      player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      drawing_id    TEXT NOT NULL REFERENCES scribble_drawings(id) ON DELETE CASCADE,
      created_at    INTEGER NOT NULL,
      PRIMARY KEY (match_id, round_number, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_scribble_drawings_artist ON scribble_drawings(artist_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_scribble_drawings_winners ON scribble_drawings(is_round_winner, created_at);
    CREATE INDEX IF NOT EXISTS idx_scribble_reactions_player ON scribble_drawing_reactions(player_id);
    CREATE INDEX IF NOT EXISTS idx_scribble_favorites_drawing ON scribble_drawing_favorites(drawing_id);
  `);
}
registerMigration({ version: 23, name: 'add scribble drawing gallery', up: createScribbleGalleryTables });

// Banner notifications about short-lived subjects need their own lifecycle:
// the push log remains a history, while topic_key/resolved_at/expires_at let
// banner queries skip a vote, lobby, order, draft, tournament or match once
// it is no longer actionable. Legacy rows deliberately keep topic_key NULL
// and therefore behave like permanent announcements.
function migratePushLogLifecycleColumns(): void {
  const columns = db.prepare('PRAGMA table_info(push_log)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((column) => column.name === name);
  if (!has('topic_key')) db.exec('ALTER TABLE push_log ADD COLUMN topic_key TEXT');
  if (!has('expires_at')) db.exec('ALTER TABLE push_log ADD COLUMN expires_at INTEGER');
  if (!has('resolved_at')) db.exec('ALTER TABLE push_log ADD COLUMN resolved_at INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS idx_push_log_topic_lifecycle ON push_log(topic_key, resolved_at, expires_at)');
}
registerMigration({ version: 24, name: 'add push log lifecycle', up: migratePushLogLifecycleColumns });

// Durchsagen now have an explicit lifetime (legacy messages receive the same
// one-hour default as new ones), and banner dismissals are stored per player.
function migrateBroadcastLifecycleAndPushSeen(): void {
  const columns = db.prepare('PRAGMA table_info(broadcasts)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((column) => column.name === name);
  if (!has('ends_at')) db.exec('ALTER TABLE broadcasts ADD COLUMN ends_at INTEGER');
  if (!has('ended_at')) db.exec('ALTER TABLE broadcasts ADD COLUMN ended_at INTEGER');
  db.exec('UPDATE broadcasts SET ends_at = created_at + 3600000 WHERE ends_at IS NULL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_log_seen (
      push_id    TEXT NOT NULL REFERENCES push_log(id) ON DELETE CASCADE,
      player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      seen_at    INTEGER NOT NULL,
      PRIMARY KEY (push_id, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_push_log_seen_player ON push_log_seen(player_id, push_id);
  `);
}
registerMigration({ version: 25, name: 'add broadcast lifecycle and push seen', up: migrateBroadcastLifecycleAndPushSeen });

// Real per-user login (see docs/KONZEPT-USER-MANAGEMENT.md): players gain a
// password (NULL = not yet claimed/registered), sessions are looked up by the
// hash of their token (the token itself is never stored), and invites are the
// only way in — either claiming an existing player row or registering a new
// one. purpose distinguishes 'register' | 'claim' | 'reset' so a stale claim
// link can never double as a password-reset master key once the account is
// claimed (see accounts.ts).
function migrateAccountsAuth(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((column) => column.name === name);
  if (!has('password_hash')) db.exec('ALTER TABLE players ADD COLUMN password_hash TEXT');
  if (!has('last_login_at')) db.exec('ALTER TABLE players ADD COLUMN last_login_at INTEGER');

  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id           TEXT PRIMARY KEY,
      player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      token_hash   TEXT NOT NULL UNIQUE,
      created_at   INTEGER NOT NULL,
      last_seen_at INTEGER NOT NULL,
      expires_at   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_player ON sessions(player_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS invites (
      code        TEXT PRIMARY KEY,
      purpose     TEXT NOT NULL, -- 'register' | 'claim' | 'reset' | 'test_login'
      player_id   TEXT REFERENCES players(id) ON DELETE CASCADE, -- set for claim/reset
      created_by  TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at  INTEGER NOT NULL,
      expires_at  INTEGER NOT NULL, -- finite lifetime; 0 is a legacy no-expiry sentinel
      revoked_at  INTEGER,
      used_at     INTEGER,
      used_by     TEXT REFERENCES players(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_invites_player ON invites(player_id);
  `);
}
registerMigration({ version: 26, name: 'add accounts auth (sessions, invites)', up: migrateAccountsAuth });

// Early development databases may already have recorded migration 26 with
// created_by NOT NULL and without ON DELETE actions. Rebuild the table once
// instead of asking developers to delete their database: migration history
// is immutable, so a corrected CREATE TABLE in migration 26 alone would not
// repair an already-upgraded installation.
function repairInviteAuditForeignKeys(): void {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'invites'").get() as
    { sql: string } | undefined;
  if (!table) {
    migrateAccountsAuth();
    return;
  }

  db.exec(`
    ALTER TABLE invites RENAME TO invites_migration_27;
    CREATE TABLE invites (
      code        TEXT PRIMARY KEY,
      purpose     TEXT NOT NULL,
      player_id   TEXT REFERENCES players(id) ON DELETE CASCADE,
      created_by  TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at  INTEGER NOT NULL,
      expires_at  INTEGER NOT NULL, -- finite lifetime; 0 is a legacy no-expiry sentinel
      revoked_at  INTEGER,
      used_at     INTEGER,
      used_by     TEXT REFERENCES players(id) ON DELETE SET NULL
    );
    INSERT INTO invites (code, purpose, player_id, created_by, created_at, expires_at, revoked_at, used_at, used_by)
      SELECT code, purpose, player_id, created_by, created_at,
             COALESCE(expires_at, created_at + 1209600000),
             revoked_at, used_at, used_by
      FROM invites_migration_27;
    DROP TABLE invites_migration_27;
    CREATE INDEX idx_invites_player ON invites(player_id);
  `);
}
registerMigration({ version: 27, name: 'repair invite audit foreign keys', up: repairInviteAuditForeignKeys });

// Critical admin actions require a freshly confirmed password. Keeping the
// timestamp on the individual session (rather than the player) means a
// confirmation on one phone never unlocks another unattended device.
function addSessionReauthentication(): void {
  const columns = db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'reauthenticated_at')) {
    db.exec('ALTER TABLE sessions ADD COLUMN reauthenticated_at INTEGER');
  }
}
registerMigration({ version: 28, name: 'add session reauthentication', up: addSessionReauthentication });

function addAccountDeactivationAndAdminLog(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'deactivated_at')) {
    db.exec('ALTER TABLE players ADD COLUMN deactivated_at INTEGER');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_log (
      id              TEXT PRIMARY KEY,
      actor_player_id TEXT REFERENCES players(id) ON DELETE SET NULL,
      action          TEXT NOT NULL,
      target_type     TEXT NOT NULL,
      target_id       TEXT,
      details         TEXT,
      created_at      INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_log_created ON admin_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_admin_log_actor ON admin_log(actor_player_id, created_at);
  `);
  // The legacy test-user rollout deliberately marked every existing player as
  // admin. Unclaimed identities never made an explicit role choice, so clear
  // those compatibility flags before required auth is enabled. A claimed
  // bootstrap admin (and any roles granted afterwards) remains untouched.
  db.prepare('UPDATE players SET is_admin = 0 WHERE password_hash IS NULL OR is_test = 1').run();
}
registerMigration({ version: 29, name: 'add account deactivation and admin log', up: addAccountDeactivationAndAdminLog });

// Phase 5a originally introduced the group tables. They now retain the
// start-group authorization model and migration compatibility; production no
// longer exposes any way to create additional groups.
function addGroupFoundation(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS groups (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      description TEXT,
      created_by  TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at  INTEGER NOT NULL,
      archived_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS group_memberships (
      group_id                TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      player_id               TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      role                    TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
      status                  TEXT NOT NULL CHECK (status IN ('invited', 'active', 'removed', 'left')),
      joined_at               INTEGER,
      ended_at                INTEGER,
      outside_tracking_enabled INTEGER NOT NULL DEFAULT 0 CHECK (outside_tracking_enabled IN (0, 1)),
      invited_by              TEXT REFERENCES players(id) ON DELETE SET NULL,
      PRIMARY KEY (group_id, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_group_memberships_player
      ON group_memberships(player_id, status, group_id);
    CREATE INDEX IF NOT EXISTS idx_group_memberships_group_role
      ON group_memberships(group_id, status, role);

    CREATE TABLE IF NOT EXISTS group_invites (
      code             TEXT PRIMARY KEY,
      group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      target_player_id TEXT REFERENCES players(id) ON DELETE CASCADE,
      created_by       TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at       INTEGER NOT NULL,
      expires_at       INTEGER NOT NULL,
      revoked_at       INTEGER,
      used_at          INTEGER,
      used_by          TEXT REFERENCES players(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_group_invites_group
      ON group_invites(group_id, created_at);
  `);

  const playerColumns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (!playerColumns.some((column) => column.name === 'test_owner_group_id')) {
    db.exec('ALTER TABLE players ADD COLUMN test_owner_group_id TEXT REFERENCES groups(id) ON DELETE SET NULL');
  }

  const now = Date.now();
  const owner = db
    .prepare(
      `SELECT id
       FROM players
       WHERE password_hash IS NOT NULL AND deactivated_at IS NULL AND is_test = 0
       ORDER BY is_admin DESC, created_at, id
       LIMIT 1`,
    )
    .get() as { id: string } | undefined;

  db.prepare(
    `INSERT OR IGNORE INTO groups (id, name, description, created_by, created_at, archived_at)
     VALUES (?, 'RespawnHQ', 'Automatisch migrierte Startgruppe', ?, ?, NULL)`,
  ).run(DEFAULT_GROUP_ID, owner?.id ?? null, now);

  const players = db
    .prepare(
      `SELECT id, is_admin, is_test, tracking_paused
       FROM players
       WHERE deactivated_at IS NULL`,
    )
    .all() as Array<{ id: string; is_admin: number; is_test: number; tracking_paused: number }>;
  const insertMembership = db.prepare(
    `INSERT OR IGNORE INTO group_memberships
       (group_id, player_id, role, status, joined_at, ended_at, outside_tracking_enabled, invited_by)
     VALUES (?, ?, ?, 'active', ?, NULL, ?, NULL)`,
  );
  for (const player of players) {
    const role = player.id === owner?.id ? 'owner' : player.is_admin && !player.is_test ? 'admin' : 'member';
    insertMembership.run(DEFAULT_GROUP_ID, player.id, role, now, player.tracking_paused ? 0 : 1);
    if (player.is_test) {
      db.prepare('UPDATE players SET test_owner_group_id = ? WHERE id = ?').run(DEFAULT_GROUP_ID, player.id);
    }
  }
}
registerMigration({ version: 30, name: 'add multi-group foundation', up: addGroupFoundation });

// Phase 5b gives events and audit records an owning group. The broader feature
// tables follow in 5c; columns stay nullable at the SQLite level during this
// compatibility stage so the existing sentinel and instance-level audit can
// coexist with group-owned rows. Application writes require a group for every
// real event and every group action.
function addGroupAuthorizationFoundation(): void {
  const eventColumns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  if (!eventColumns.some((column) => column.name === 'group_id')) {
    db.exec('ALTER TABLE events ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE RESTRICT');
  }
  if (!eventColumns.some((column) => column.name === 'status')) {
    db.exec(
      "ALTER TABLE events ADD COLUMN status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'cancelled', 'ended'))",
    );
  }
  db.prepare('UPDATE events SET group_id = ? WHERE group_id IS NULL').run(DEFAULT_GROUP_ID);
  db.prepare(
    'UPDATE events SET ends_at = starts_at + ? WHERE id != ? AND (ends_at IS NULL OR ends_at <= starts_at)',
  ).run(24 * 60 * 60 * 1000, OUTSIDE_EVENTS_ID);
  db.prepare("UPDATE events SET status = 'ended' WHERE ended_at IS NOT NULL").run();
  db.exec('CREATE INDEX IF NOT EXISTS idx_events_group_start ON events(group_id, starts_at DESC)');

  const auditColumns = db.prepare('PRAGMA table_info(admin_log)').all() as Array<{ name: string }>;
  if (!auditColumns.some((column) => column.name === 'group_id')) {
    db.exec('ALTER TABLE admin_log ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE SET NULL');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_admin_log_group_created ON admin_log(group_id, created_at DESC)');
}
registerMigration({ version: 31, name: 'add group authorization foundation', up: addGroupAuthorizationFoundation });

// Phase 5c (cluster 1): game catalog, skills, preferences and live/presence
// data become group-owned. Columns stay nullable at the SQLite level (same
// compatibility stance as 5b) and are backfilled to the migrated default
// group; application code treats them as required for every real write.
// game_process_names.process_name carried a column-level UNIQUE constraint
// that SQLite cannot relax via ALTER TABLE, so that table is rebuilt to scope
// uniqueness to (group_id, process_name). This preserves the retained
// group_id boundary even though production exposes only the start group.
function addCatalogAndPresenceGroupScoping(): void {
  const addGroupIdColumn = (table: string, onDelete: 'RESTRICT' | 'CASCADE' = 'RESTRICT'): void => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((c) => c.name === 'group_id')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE ${onDelete}`);
    }
  };

  addGroupIdColumn('games');
  // The 5 built-in Arcade titles (arcade_key set) are system-wide fixtures,
  // not entries in the start group's curated catalog — they stay group_id =
  // NULL forever; only real catalog/suggestion games get an owner.
  db.prepare('UPDATE games SET group_id = ? WHERE group_id IS NULL AND arcade_key IS NULL').run(DEFAULT_GROUP_ID);
  // Composite unique index so game_process_names (and future tables) can
  // enforce a composite foreign key of (group_id, game_id) -> (group_id, id),
  // guaranteeing a child row's group can never drift from its game's group.
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_games_group_pk ON games(group_id, id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_games_group_name ON games(group_id, name COLLATE NOCASE)');

  addGroupIdColumn('skills');
  db.prepare(
    `UPDATE skills SET group_id = (SELECT g.group_id FROM games g WHERE g.id = skills.game_id)
     WHERE group_id IS NULL`,
  ).run();
  db.exec('CREATE INDEX IF NOT EXISTS idx_skills_group ON skills(group_id)');

  addGroupIdColumn('preferences');
  db.prepare(
    `UPDATE preferences SET group_id = (SELECT g.group_id FROM games g WHERE g.id = preferences.game_id)
     WHERE group_id IS NULL`,
  ).run();
  db.exec('CREATE INDEX IF NOT EXISTS idx_preferences_group ON preferences(group_id)');

  addGroupIdColumn('live_status_games');
  db.prepare(
    `UPDATE live_status_games SET group_id = (SELECT g.group_id FROM games g WHERE g.id = live_status_games.game_id)
     WHERE group_id IS NULL`,
  ).run();
  db.exec('CREATE INDEX IF NOT EXISTS idx_live_status_games_group ON live_status_games(group_id)');

  addGroupIdColumn('play_sessions');
  db.prepare(
    `UPDATE play_sessions
     SET group_id = COALESCE(
       (SELECT g.group_id FROM games g WHERE g.id = play_sessions.game_id),
       (SELECT e.group_id FROM events e WHERE e.id = play_sessions.event_id),
       ?
     )
     WHERE group_id IS NULL`,
  ).run(DEFAULT_GROUP_ID);
  db.exec('CREATE INDEX IF NOT EXISTS idx_play_sessions_group ON play_sessions(group_id, started_at DESC)');

  const processNameColumns = db.prepare('PRAGMA table_info(game_process_names)').all() as Array<{ name: string }>;
  if (!processNameColumns.some((c) => c.name === 'group_id')) {
    db.exec(`
      CREATE TABLE game_process_names_new (
        id           TEXT PRIMARY KEY,
        game_id      TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
        group_id     TEXT REFERENCES groups(id) ON DELETE RESTRICT,
        process_name TEXT NOT NULL,
        FOREIGN KEY (group_id, game_id) REFERENCES games(group_id, id) ON DELETE CASCADE
      );
    `);
    db.exec(`
      INSERT INTO game_process_names_new (id, game_id, group_id, process_name)
      SELECT gpn.id, gpn.game_id, g.group_id, gpn.process_name
      FROM game_process_names gpn
      JOIN games g ON g.id = gpn.game_id
    `);
    db.exec('DROP TABLE game_process_names');
    db.exec('ALTER TABLE game_process_names_new RENAME TO game_process_names');
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_game_process_names_group_process ON game_process_names(group_id, process_name)',
    );
    db.exec('CREATE INDEX IF NOT EXISTS idx_game_process_names_game ON game_process_names(game_id)');
  }
}
registerMigration({ version: 32, name: 'add catalog and presence group scoping', up: addCatalogAndPresenceGroupScoping });

// Phase 5c (cluster 2): matches, matchmaking draws and tournaments become
// group-owned. All three already carry event_id, and events have had
// group_id since 5b, so the backfill joins through that instead of games
// (unlike cluster 1's games-owned tables). Event ownership is authoritative
// for a match/draw/tournament's retained group_id; game ownership is not used
// to infer it. tournament_teams/tournament_matches stay
// without their own column: they're always reached via tournament_id, so
// their group is resolved with a join to tournaments rather than a
// denormalized copy that could drift.
function addCompetitionGroupScoping(): void {
  const addGroupIdColumn = (table: string): void => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((c) => c.name === 'group_id')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN group_id TEXT REFERENCES groups(id) ON DELETE RESTRICT`);
    }
  };

  addGroupIdColumn('matches');
  db.prepare(
    `UPDATE matches SET group_id = (SELECT e.group_id FROM events e WHERE e.id = matches.event_id)
     WHERE group_id IS NULL`,
  ).run();
  db.exec('CREATE INDEX IF NOT EXISTS idx_matches_group_played ON matches(group_id, played_at DESC)');

  addGroupIdColumn('matchmaking_draws');
  db.prepare(
    `UPDATE matchmaking_draws SET group_id = (SELECT e.group_id FROM events e WHERE e.id = matchmaking_draws.event_id)
     WHERE group_id IS NULL`,
  ).run();
  db.exec('CREATE INDEX IF NOT EXISTS idx_matchmaking_draws_group ON matchmaking_draws(group_id, generated_at DESC)');

  addGroupIdColumn('tournaments');
  db.prepare(
    `UPDATE tournaments SET group_id = (SELECT e.group_id FROM events e WHERE e.id = tournaments.event_id)
     WHERE group_id IS NULL`,
  ).run();
  db.exec('CREATE INDEX IF NOT EXISTS idx_tournaments_group_created ON tournaments(group_id, created_at DESC)');
}
registerMigration({ version: 33, name: 'add competition group scoping', up: addCompetitionGroupScoping });

// Phase 5c (cluster 3): votes, vote rounds and captain drafts become strict
// group resources. These tables are rebuilt instead of receiving nullable
// compatibility columns: their event link is now optional (NULL means the
// permanent group room), while composite foreign keys guarantee that a real
// event and the selected game belong to the same group. Player references
// retain immutable display snapshots and also reference the corresponding
// group-membership row; application writers additionally require that the
// membership is active at write time.
function addVotesAndDraftsGroupScoping(): void {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_events_group_pk ON events(group_id, id)');

  const ensureHistoricalMembership = (groupId: string, playerId: string, timestamp: number): void => {
    db.prepare(
      `INSERT OR IGNORE INTO group_memberships
         (group_id, player_id, role, status, joined_at, ended_at, outside_tracking_enabled, invited_by)
       SELECT ?, ?, 'member', 'removed', ?, ?, 0, NULL
       WHERE EXISTS (SELECT 1 FROM players WHERE id = ?)`,
    ).run(groupId, playerId, timestamp, timestamp, playerId);
  };

  const voteColumns = db.prepare('PRAGMA table_info(votes)').all() as Array<{ name: string }>;
  const roundsColumns = db.prepare('PRAGMA table_info(vote_rounds)').all() as Array<{ name: string }>;
  const votesAreScoped = voteColumns.some((column) => column.name === 'group_id');
  const roundsAreScoped = roundsColumns.some((column) => column.name === 'group_id');

  if (!votesAreScoped || !roundsAreScoped) {
    const historicalVoters = db
      .prepare(
        `SELECT DISTINCT COALESCE(e.group_id, ?) AS group_id, v.player_id, v.created_at
         FROM votes v
         LEFT JOIN events e ON e.id = v.event_id`,
      )
      .all(DEFAULT_GROUP_ID) as Array<{ group_id: string; player_id: string; created_at: number }>;
    for (const voter of historicalVoters) {
      ensureHistoricalMembership(voter.group_id, voter.player_id, voter.created_at);
    }

    db.transaction(() => {
      db.exec(`
        CREATE TABLE vote_rounds_scoped (
          group_id          TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          round             INTEGER NOT NULL,
          event_id          TEXT,
          started_at        INTEGER NOT NULL,
          closed_at         INTEGER,
          winner_game_ids   TEXT,
          mode              TEXT NOT NULL DEFAULT 'single' CHECK (mode IN ('single', 'points')),
          title             TEXT,
          info              TEXT,
          selected_game_ids TEXT,
          PRIMARY KEY (group_id, round),
          FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE
        );

        CREATE TABLE votes_scoped (
          id                   TEXT PRIMARY KEY,
          group_id             TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          player_id            TEXT NOT NULL,
          player_name_snapshot TEXT NOT NULL,
          game_id              TEXT NOT NULL,
          event_id             TEXT,
          round                INTEGER NOT NULL,
          points               INTEGER CHECK (points IS NULL OR points BETWEEN 1 AND 10),
          created_at           INTEGER NOT NULL,
          UNIQUE (group_id, player_id, round, game_id),
          FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE RESTRICT,
          FOREIGN KEY (group_id, game_id) REFERENCES games(group_id, id) ON DELETE CASCADE,
          FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE,
          FOREIGN KEY (group_id, round) REFERENCES vote_rounds_scoped(group_id, round) ON DELETE CASCADE
        );
      `);

      db.prepare(
        `INSERT INTO vote_rounds_scoped
           (group_id, round, event_id, started_at, closed_at, winner_game_ids, mode, title, info, selected_game_ids)
         SELECT COALESCE(e.group_id, ?), vr.round,
                CASE WHEN vr.event_id = ? THEN NULL ELSE vr.event_id END,
                vr.started_at, vr.closed_at, vr.winner_game_ids, vr.mode, vr.title, vr.info, vr.selected_game_ids
         FROM vote_rounds vr
         LEFT JOIN events e ON e.id = vr.event_id`,
      ).run(DEFAULT_GROUP_ID, OUTSIDE_EVENTS_ID);

      db.prepare(
        `INSERT INTO votes_scoped
           (id, group_id, player_id, player_name_snapshot, game_id, event_id, round, points, created_at)
         SELECT v.id, COALESCE(e.group_id, ?), v.player_id, p.name, v.game_id,
                CASE WHEN v.event_id = ? THEN NULL ELSE v.event_id END,
                v.round, v.points, v.created_at
         FROM votes v
         JOIN players p ON p.id = v.player_id
         LEFT JOIN events e ON e.id = v.event_id`,
      ).run(DEFAULT_GROUP_ID, OUTSIDE_EVENTS_ID);

      db.exec(`
        DROP TABLE votes;
        DROP TABLE vote_rounds;
        ALTER TABLE vote_rounds_scoped RENAME TO vote_rounds;
        ALTER TABLE votes_scoped RENAME TO votes;
      `);
    })();
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_votes_group_round ON votes(group_id, round);
    CREATE INDEX IF NOT EXISTS idx_votes_group_event ON votes(group_id, event_id);
    CREATE INDEX IF NOT EXISTS idx_vote_rounds_group_event ON vote_rounds(group_id, event_id, round DESC);

    DROP TRIGGER IF EXISTS trg_votes_round_scope_insert;
    CREATE TRIGGER trg_votes_round_scope_insert
    BEFORE INSERT ON votes
    WHEN NOT EXISTS (
      SELECT 1 FROM vote_rounds vr
      WHERE vr.group_id = NEW.group_id AND vr.round = NEW.round AND vr.event_id IS NEW.event_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'vote round group/event mismatch');
    END;

    DROP TRIGGER IF EXISTS trg_votes_round_scope_update;
    CREATE TRIGGER trg_votes_round_scope_update
    BEFORE UPDATE OF group_id, round, event_id ON votes
    WHEN NOT EXISTS (
      SELECT 1 FROM vote_rounds vr
      WHERE vr.group_id = NEW.group_id AND vr.round = NEW.round AND vr.event_id IS NEW.event_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'vote round group/event mismatch');
    END;
  `);

  for (const key of ['vote_round', 'vote_open', 'vote_started_at', 'vote_mode']) {
    db.prepare(
      `INSERT OR IGNORE INTO app_state (key, value)
       SELECT ?, value FROM app_state WHERE key = ?`,
    ).run(`${key}:${DEFAULT_GROUP_ID}`, key);
  }

  const draftColumns = db.prepare('PRAGMA table_info(drafts)').all() as Array<{ name: string }>;
  if (!draftColumns.some((column) => column.name === 'group_id')) {
    const historicalDrafts = db.prepare('SELECT * FROM drafts').all() as Array<{
      id: string;
      event_id: string;
      captain_ids: string;
      pool_ids: string;
      picks: string;
      created_at: number;
    }>;
    for (const draft of historicalDrafts) {
      const event = db.prepare('SELECT group_id FROM events WHERE id = ?').get(draft.event_id) as
        { group_id: string | null } | undefined;
      const groupId = event?.group_id ?? DEFAULT_GROUP_ID;
      const picks = JSON.parse(draft.picks) as Array<{ playerId: string }>;
      const playerIds = [
        ...(JSON.parse(draft.captain_ids) as string[]),
        ...(JSON.parse(draft.pool_ids) as string[]),
        ...picks.map((pick) => pick.playerId),
      ];
      for (const playerId of new Set(playerIds)) {
        ensureHistoricalMembership(groupId, playerId, draft.created_at);
      }
    }

    db.transaction(() => {
      db.exec(`
        CREATE TABLE drafts_scoped (
          id          TEXT PRIMARY KEY,
          group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          event_id    TEXT,
          game_id     TEXT NOT NULL,
          status      TEXT NOT NULL CHECK (status IN ('active', 'completed', 'cancelled')),
          captain_ids TEXT NOT NULL,
          pool_ids    TEXT NOT NULL,
          picks       TEXT NOT NULL,
          created_at  INTEGER NOT NULL,
          FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE,
          FOREIGN KEY (group_id, game_id) REFERENCES games(group_id, id) ON DELETE CASCADE
        );
      `);
      db.prepare(
        `INSERT INTO drafts_scoped
           (id, group_id, event_id, game_id, status, captain_ids, pool_ids, picks, created_at)
         SELECT d.id, COALESCE(e.group_id, ?),
                CASE WHEN d.event_id = ? THEN NULL ELSE d.event_id END,
                d.game_id, d.status, d.captain_ids, d.pool_ids, d.picks, d.created_at
         FROM drafts d
         LEFT JOIN events e ON e.id = d.event_id`,
      ).run(DEFAULT_GROUP_ID, OUTSIDE_EVENTS_ID);
      db.exec('DROP TABLE drafts; ALTER TABLE drafts_scoped RENAME TO drafts;');
    })();
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_group_pk ON drafts(group_id, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_one_active_per_group ON drafts(group_id) WHERE status = 'active';
    CREATE INDEX IF NOT EXISTS idx_drafts_group_status ON drafts(group_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_drafts_group_event ON drafts(group_id, event_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS draft_player_refs (
      draft_id             TEXT NOT NULL,
      group_id             TEXT NOT NULL,
      player_id            TEXT NOT NULL,
      role                 TEXT NOT NULL CHECK (role IN ('captain', 'pool')),
      player_name_snapshot TEXT NOT NULL,
      player_color_snapshot TEXT NOT NULL,
      player_avatar_snapshot TEXT,
      PRIMARY KEY (draft_id, player_id),
      FOREIGN KEY (group_id, draft_id) REFERENCES drafts(group_id, id) ON DELETE CASCADE,
      FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_draft_player_refs_group_player
      ON draft_player_refs(group_id, player_id);
  `);

  const drafts = db.prepare('SELECT * FROM drafts').all() as Array<{
    id: string;
    group_id: string;
    captain_ids: string;
    pool_ids: string;
  }>;
  const insertDraftPlayer = db.prepare(
    `INSERT OR IGNORE INTO draft_player_refs
       (draft_id, group_id, player_id, role, player_name_snapshot, player_color_snapshot, player_avatar_snapshot)
     SELECT ?, ?, p.id, ?, p.name, p.color, p.avatar FROM players p WHERE p.id = ?`,
  );
  for (const draft of drafts) {
    for (const playerId of JSON.parse(draft.captain_ids) as string[]) {
      insertDraftPlayer.run(draft.id, draft.group_id, 'captain', playerId);
    }
    for (const playerId of JSON.parse(draft.pool_ids) as string[]) {
      insertDraftPlayer.run(draft.id, draft.group_id, 'pool', playerId);
    }
    const pickedIds = db.prepare('SELECT picks FROM drafts WHERE id = ?').get(draft.id) as { picks: string };
    for (const pick of JSON.parse(pickedIds.picks) as Array<{ playerId: string }>) {
      insertDraftPlayer.run(draft.id, draft.group_id, 'pool', pick.playerId);
    }
  }
}
registerMigration({ version: 34, name: 'add votes and drafts group scoping', up: addVotesAndDraftsGroupScoping });

function migrateScopedGamePings(
  ensureHistoricalMembership: (groupId: string, playerId: string, timestamp: number) => void,
): void {
  const pingTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game_pings'").get();
  const pingColumns = pingTable ? (db.prepare('PRAGMA table_info(game_pings)').all() as Array<{ name: string }>) : [];
  if (pingTable && !pingColumns.some((column) => column.name === 'group_id')) {
    const legacyPings = db.prepare('SELECT id, player_id, event_id, created_at FROM game_pings').all() as Array<{
      id: string;
      player_id: string;
      event_id: string;
      created_at: number;
    }>;
    const legacyInterested = db.prepare('SELECT ping_id, player_id FROM game_ping_interested').all() as Array<{
      ping_id: string;
      player_id: string;
    }>;
    const pingById = new Map(legacyPings.map((ping) => [ping.id, ping]));
    for (const ping of legacyPings) {
      const event = db.prepare('SELECT group_id FROM events WHERE id = ?').get(ping.event_id) as
        | { group_id: string | null }
        | undefined;
      ensureHistoricalMembership(event?.group_id ?? DEFAULT_GROUP_ID, ping.player_id, ping.created_at);
    }
    for (const interested of legacyInterested) {
      const ping = pingById.get(interested.ping_id);
      if (!ping) continue;
      const event = db.prepare('SELECT group_id FROM events WHERE id = ?').get(ping.event_id) as
        | { group_id: string | null }
        | undefined;
      ensureHistoricalMembership(event?.group_id ?? DEFAULT_GROUP_ID, interested.player_id, ping.created_at);
    }
    db.exec(
      'ALTER TABLE game_ping_interested RENAME TO game_ping_interested_legacy; ALTER TABLE game_pings RENAME TO game_pings_legacy;',
    );
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS game_pings (
      id                     TEXT PRIMARY KEY,
      group_id               TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id               TEXT,
      player_id              TEXT NOT NULL,
      player_name_snapshot   TEXT NOT NULL,
      player_color_snapshot  TEXT NOT NULL,
      player_avatar_snapshot TEXT,
      game_id                TEXT NOT NULL,
      game_name_snapshot     TEXT NOT NULL,
      game_icon_snapshot     TEXT NOT NULL,
      message                TEXT,
      created_at             INTEGER NOT NULL,
      expires_at             INTEGER NOT NULL,
      cancelled_at           INTEGER,
      FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE,
      FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_game_pings_group_pk ON game_pings(group_id, id);
    CREATE INDEX IF NOT EXISTS idx_game_pings_group_scope_created
      ON game_pings(group_id, event_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_game_pings_group_active
      ON game_pings(group_id, event_id, expires_at) WHERE cancelled_at IS NULL;

    CREATE TABLE IF NOT EXISTS game_ping_interested (
      ping_id                TEXT NOT NULL,
      group_id               TEXT NOT NULL,
      player_id              TEXT NOT NULL,
      player_name_snapshot   TEXT NOT NULL,
      player_color_snapshot  TEXT NOT NULL,
      player_avatar_snapshot TEXT,
      created_at             INTEGER NOT NULL,
      PRIMARY KEY (ping_id, player_id),
      FOREIGN KEY (group_id, ping_id) REFERENCES game_pings(group_id, id) ON DELETE CASCADE,
      FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_game_ping_interested_group_player
      ON game_ping_interested(group_id, player_id);

    DROP TRIGGER IF EXISTS trg_game_pings_game_scope_insert;
    CREATE TRIGGER trg_game_pings_game_scope_insert
    BEFORE INSERT ON game_pings
    WHEN NOT EXISTS (SELECT 1 FROM games g WHERE g.group_id = NEW.group_id AND g.id = NEW.game_id)
    BEGIN
      SELECT RAISE(ABORT, 'ping game group mismatch');
    END;

    DROP TRIGGER IF EXISTS trg_game_pings_game_scope_update;
    CREATE TRIGGER trg_game_pings_game_scope_update
    BEFORE UPDATE OF group_id, game_id ON game_pings
    WHEN NOT EXISTS (SELECT 1 FROM games g WHERE g.group_id = NEW.group_id AND g.id = NEW.game_id)
    BEGIN
      SELECT RAISE(ABORT, 'ping game group mismatch');
    END;
  `);

  const legacyPingTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game_pings_legacy'")
    .get();
  if (!legacyPingTable) return;

  db.prepare(
    `INSERT INTO game_pings
       (id, group_id, event_id, player_id, player_name_snapshot, player_color_snapshot, player_avatar_snapshot,
        game_id, game_name_snapshot, game_icon_snapshot, message, created_at, expires_at, cancelled_at)
     SELECT gp.id, COALESCE(e.group_id, ?), CASE WHEN gp.event_id = ? THEN NULL ELSE gp.event_id END,
            gp.player_id, p.name, p.color, p.avatar, gp.game_id, g.name, g.icon,
            gp.message, gp.created_at, gp.expires_at, NULL
     FROM game_pings_legacy gp
     JOIN players p ON p.id = gp.player_id
     JOIN games g ON g.id = gp.game_id
     LEFT JOIN events e ON e.id = gp.event_id`,
  ).run(DEFAULT_GROUP_ID, OUTSIDE_EVENTS_ID);
  db.prepare(
    `INSERT INTO game_ping_interested
       (ping_id, group_id, player_id, player_name_snapshot, player_color_snapshot, player_avatar_snapshot, created_at)
     SELECT i.ping_id, gp.group_id, i.player_id, p.name, p.color, p.avatar, gp.created_at
     FROM game_ping_interested_legacy i
     JOIN game_pings gp ON gp.id = i.ping_id
     JOIN players p ON p.id = i.player_id`,
  ).run();
  db.exec('DROP TABLE game_ping_interested_legacy; DROP TABLE game_pings_legacy;');
}

// Phase 5c (Seating/Pings): both domains become strict group resources with
// an optional same-group event. NULL event_id is the permanent group room.
// Mutable writes require active members in the routes; composite foreign
// keys and display snapshots retain the historical membership proof.
function addSeatingAndPingsGroupScoping(): void {
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_events_group_pk ON events(group_id, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_games_group_pk ON games(group_id, id);
  `);

  const ensureHistoricalMembership = (groupId: string, playerId: string, timestamp: number): void => {
    db.prepare(
      `INSERT OR IGNORE INTO group_memberships
         (group_id, player_id, role, status, joined_at, ended_at, outside_tracking_enabled, invited_by)
       VALUES (?, ?, 'member', 'removed', ?, ?, 0, NULL)`,
    ).run(groupId, playerId, timestamp, timestamp);
  };

  const seatingColumns = db.prepare('PRAGMA table_info(seating_layouts)').all() as Array<{ name: string }>;
  if (!seatingColumns.some((column) => column.name === 'group_id')) {
    const layouts = db.prepare('SELECT event_id, assignments, updated_at FROM seating_layouts').all() as Array<{
      event_id: string;
      assignments: string;
      updated_at: number;
    }>;
    for (const layout of layouts) {
      const event = db.prepare('SELECT group_id FROM events WHERE id = ?').get(layout.event_id) as
        | { group_id: string | null }
        | undefined;
      let assignments: Array<{ playerId?: unknown }> = [];
      try {
        const parsed = JSON.parse(layout.assignments);
        if (Array.isArray(parsed)) assignments = parsed;
      } catch {
        // Existing readLayout already treats invalid legacy JSON as empty.
      }
      for (const assignment of assignments) {
        if (typeof assignment.playerId === 'string') {
          ensureHistoricalMembership(event?.group_id ?? DEFAULT_GROUP_ID, assignment.playerId, layout.updated_at);
        }
      }
    }

    const neighborRows = db.prepare('SELECT event_id, player_id, neighbor_id FROM seat_neighbors').all() as Array<{
      event_id: string;
      player_id: string;
      neighbor_id: string;
    }>;
    for (const row of neighborRows) {
      const event = db.prepare('SELECT group_id FROM events WHERE id = ?').get(row.event_id) as
        | { group_id: string | null }
        | undefined;
      const groupId = event?.group_id ?? DEFAULT_GROUP_ID;
      ensureHistoricalMembership(groupId, row.player_id, Date.now());
      ensureHistoricalMembership(groupId, row.neighbor_id, Date.now());
    }

    db.transaction(() => {
      db.exec(`
        CREATE TABLE seating_layouts_scoped (
          group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          event_id     TEXT,
          top_seats    INTEGER NOT NULL DEFAULT 2,
          right_seats  INTEGER NOT NULL DEFAULT 2,
          bottom_seats INTEGER NOT NULL DEFAULT 2,
          left_seats   INTEGER NOT NULL DEFAULT 2,
          assignments  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(assignments) AND json_type(assignments) = 'array'),
          updated_at   INTEGER NOT NULL,
          FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE
        );
        CREATE TABLE seat_neighbors_scoped (
          group_id               TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
          event_id               TEXT,
          player_id              TEXT NOT NULL,
          neighbor_id            TEXT NOT NULL,
          player_name_snapshot   TEXT NOT NULL,
          neighbor_name_snapshot TEXT NOT NULL,
          source                 TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'auto')),
          CHECK (player_id != neighbor_id),
          FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE,
          FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE CASCADE,
          FOREIGN KEY (group_id, neighbor_id) REFERENCES group_memberships(group_id, player_id) ON DELETE CASCADE
        );
      `);
      db.prepare(
        `INSERT INTO seating_layouts_scoped
           (group_id, event_id, top_seats, right_seats, bottom_seats, left_seats, assignments, updated_at)
         SELECT COALESCE(e.group_id, ?), CASE WHEN sl.event_id = ? THEN NULL ELSE sl.event_id END,
                sl.top_seats, sl.right_seats, sl.bottom_seats, sl.left_seats, sl.assignments, sl.updated_at
         FROM seating_layouts sl LEFT JOIN events e ON e.id = sl.event_id`,
      ).run(DEFAULT_GROUP_ID, OUTSIDE_EVENTS_ID);
      db.prepare(
        `INSERT INTO seat_neighbors_scoped
           (group_id, event_id, player_id, neighbor_id, player_name_snapshot, neighbor_name_snapshot, source)
         SELECT COALESCE(e.group_id, ?), CASE WHEN sn.event_id = ? THEN NULL ELSE sn.event_id END,
                sn.player_id, sn.neighbor_id, p.name, n.name, sn.source
         FROM seat_neighbors sn
         JOIN players p ON p.id = sn.player_id
         JOIN players n ON n.id = sn.neighbor_id
         LEFT JOIN events e ON e.id = sn.event_id`,
      ).run(DEFAULT_GROUP_ID, OUTSIDE_EVENTS_ID);
      db.exec(`
        DROP TABLE seat_neighbors;
        DROP TABLE seating_layouts;
        ALTER TABLE seating_layouts_scoped RENAME TO seating_layouts;
        ALTER TABLE seat_neighbors_scoped RENAME TO seat_neighbors;
      `);
    })();
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_seating_layouts_group_room
      ON seating_layouts(group_id) WHERE event_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_seating_layouts_group_event
      ON seating_layouts(group_id, event_id) WHERE event_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_seat_neighbors_group_room
      ON seat_neighbors(group_id, player_id, neighbor_id) WHERE event_id IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_seat_neighbors_group_event
      ON seat_neighbors(group_id, event_id, player_id, neighbor_id) WHERE event_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_seat_neighbors_group_scope_player
      ON seat_neighbors(group_id, event_id, player_id);

    DROP TRIGGER IF EXISTS trg_seating_layout_membership_insert;
    CREATE TRIGGER trg_seating_layout_membership_insert
    BEFORE INSERT ON seating_layouts
    WHEN EXISTS (
      SELECT 1 FROM json_each(NEW.assignments) assignment
      WHERE NOT EXISTS (
        SELECT 1 FROM group_memberships gm
        WHERE gm.group_id = NEW.group_id
          AND gm.player_id = json_extract(assignment.value, '$.playerId')
      )
    )
    BEGIN
      SELECT RAISE(ABORT, 'seating player group mismatch');
    END;

    DROP TRIGGER IF EXISTS trg_seating_layout_membership_update;
    CREATE TRIGGER trg_seating_layout_membership_update
    BEFORE UPDATE OF group_id, assignments ON seating_layouts
    WHEN EXISTS (
      SELECT 1 FROM json_each(NEW.assignments) assignment
      WHERE NOT EXISTS (
        SELECT 1 FROM group_memberships gm
        WHERE gm.group_id = NEW.group_id
          AND gm.player_id = json_extract(assignment.value, '$.playerId')
      )
    )
    BEGIN
      SELECT RAISE(ABORT, 'seating player group mismatch');
    END;
  `);

  migrateScopedGamePings(ensureHistoricalMembership);
}
registerMigration({ version: 35, name: 'add seating and pings group scoping', up: addSeatingAndPingsGroupScoping });

// Notification-center removal is personal: hiding an entry must never
// delete the shared push-log row for its other recipients.
// Versions 36-38 predate the group-scoping series on their original branch;
// they are registered after it so databases that followed main never skip them.
function createPushLogHiddenTable(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_log_hidden (
      push_id    TEXT NOT NULL REFERENCES push_log(id) ON DELETE CASCADE,
      player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      hidden_at  INTEGER NOT NULL,
      PRIMARY KEY (push_id, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_push_log_hidden_player ON push_log_hidden(player_id, push_id);
  `);
}
registerMigration({ version: 36, name: 'add per-player hidden push log', up: createPushLogHiddenTable });

// Admin-generated historical Hall-of-Fame fixtures must be distinguishable
// from real LANs so the cleanup action can remove them without relying on a
// display-name convention forever. Existing local fixtures used that exact
// prefix, so mark them during the upgrade.
function migrateEventTestColumn(): void {
  const columns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'is_test')) {
    db.exec('ALTER TABLE events ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0');
  }
  db.prepare("UPDATE events SET is_test = 1 WHERE name LIKE 'Respawn Test-LAN %'").run();
}
registerMigration({ version: 37, name: 'add events.is_test', up: migrateEventTestColumn });

// Quantity is separate from the free-text item description so totals can be
// calculated correctly and users no longer have to encode "2x" in the name.
function migrateFoodOrderItemQuantityColumn(): void {
  const columns = db.prepare('PRAGMA table_info(food_order_items)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'quantity')) return;
  db.exec('ALTER TABLE food_order_items ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1');
}
registerMigration({ version: 38, name: 'add food order item quantity', up: migrateFoodOrderItemQuantityColumn });

// Phase 5c (organisation/communication): communication records belong to a
// group room or one concrete event. Recipient snapshots remain durable after
// membership changes; composite foreign keys prevent mismatched retained
// group_id references.
function addOrganisationCommunicationGroupScoping(): void {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_events_group_pk ON events(group_id, id)');

  const broadcastColumns = db.prepare('PRAGMA table_info(broadcasts)').all() as Array<{ name: string }>;
  if (!broadcastColumns.some((column) => column.name === 'group_id')) {
    const senders = db.prepare('SELECT DISTINCT player_id, created_at FROM broadcasts').all() as Array<{
      player_id: string;
      created_at: number;
    }>;
    const ensureMembership = db.prepare(
      `INSERT OR IGNORE INTO group_memberships
         (group_id, player_id, role, status, joined_at, ended_at, outside_tracking_enabled, invited_by)
       VALUES (?, ?, 'member', 'removed', ?, ?, 0, NULL)`,
    );
    for (const sender of senders) {
      ensureMembership.run(DEFAULT_GROUP_ID, sender.player_id, sender.created_at, sender.created_at);
    }
    db.exec(`
      ALTER TABLE broadcasts RENAME TO broadcasts_unscoped;
      CREATE TABLE broadcasts (
        id                   TEXT PRIMARY KEY,
        group_id             TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        event_id             TEXT,
        player_id            TEXT NOT NULL,
        player_name_snapshot TEXT NOT NULL,
        message              TEXT NOT NULL,
        ends_at              INTEGER NOT NULL,
        ended_at             INTEGER,
        recipient_ids        TEXT NOT NULL,
        created_at           INTEGER NOT NULL,
        FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE,
        FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE RESTRICT
      );
      INSERT INTO broadcasts
        (id, group_id, event_id, player_id, player_name_snapshot, message, ends_at, ended_at, recipient_ids, created_at)
      SELECT b.id, '${DEFAULT_GROUP_ID}', NULL, b.player_id, p.name, b.message, b.ends_at, b.ended_at,
             COALESCE((SELECT json_group_array(gm.player_id) FROM group_memberships gm
                       WHERE gm.group_id = '${DEFAULT_GROUP_ID}' AND gm.status = 'active'), '[]'),
             b.created_at
      FROM broadcasts_unscoped b JOIN players p ON p.id = b.player_id;
      DROP TABLE broadcasts_unscoped;
    `);
  }

  const infoColumns = db.prepare('PRAGMA table_info(info_entries)').all() as Array<{ name: string }>;
  if (!infoColumns.some((column) => column.name === 'group_id')) {
    db.exec(`
      ALTER TABLE info_entries RENAME TO info_entries_unscoped;
      CREATE TABLE info_entries (
        id         TEXT PRIMARY KEY,
        group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        event_id   TEXT,
        title      TEXT NOT NULL,
        content    TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE
      );
      INSERT INTO info_entries (id, group_id, event_id, title, content, created_at, updated_at)
      SELECT id, '${DEFAULT_GROUP_ID}', NULL, title, content, created_at, updated_at FROM info_entries_unscoped;
      DROP TABLE info_entries_unscoped;
    `);
  }

  const pushColumns = db.prepare('PRAGMA table_info(push_log)').all() as Array<{ name: string }>;
  if (!pushColumns.some((column) => column.name === 'group_id')) {
    db.exec(`
      DROP TABLE IF EXISTS push_log_seen_migration_39;
      DROP TABLE IF EXISTS push_log_hidden_migration_39;
      CREATE TABLE push_log_seen_migration_39 AS SELECT push_id, player_id, seen_at FROM push_log_seen;
      CREATE TABLE push_log_hidden_migration_39 AS SELECT push_id, player_id, hidden_at FROM push_log_hidden;
      DROP TABLE push_log_seen;
      DROP TABLE push_log_hidden;
      ALTER TABLE push_log RENAME TO push_log_unscoped;
      CREATE TABLE push_log (
        id          TEXT PRIMARY KEY,
        group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
        event_id    TEXT,
        title       TEXT NOT NULL,
        body        TEXT NOT NULL,
        url         TEXT,
        audience    TEXT NOT NULL DEFAULT 'all',
        player_ids  TEXT NOT NULL,
        topic_key   TEXT,
        expires_at  INTEGER,
        resolved_at INTEGER,
        created_at  INTEGER NOT NULL,
        FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE
      );
      INSERT INTO push_log
        (id, group_id, event_id, title, body, url, audience, player_ids, topic_key, expires_at, resolved_at, created_at)
      SELECT id, '${DEFAULT_GROUP_ID}', NULL, title, body, url, audience,
             COALESCE(player_ids, (SELECT json_group_array(player_id) FROM group_memberships
                                   WHERE group_id = '${DEFAULT_GROUP_ID}' AND status = 'active')),
             topic_key, expires_at, resolved_at, created_at
      FROM push_log_unscoped;
      DROP TABLE push_log_unscoped;
      CREATE TABLE push_log_seen (
        push_id   TEXT NOT NULL REFERENCES push_log(id) ON DELETE CASCADE,
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        seen_at   INTEGER NOT NULL,
        PRIMARY KEY (push_id, player_id)
      );
      CREATE TABLE push_log_hidden (
        push_id    TEXT NOT NULL REFERENCES push_log(id) ON DELETE CASCADE,
        player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        hidden_at  INTEGER NOT NULL,
        PRIMARY KEY (push_id, player_id)
      );
      INSERT OR IGNORE INTO push_log_seen SELECT push_id, player_id, seen_at FROM push_log_seen_migration_39;
      INSERT OR IGNORE INTO push_log_hidden SELECT push_id, player_id, hidden_at FROM push_log_hidden_migration_39;
      DROP TABLE push_log_seen_migration_39;
      DROP TABLE push_log_hidden_migration_39;
    `);
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_broadcasts_group_event_created
      ON broadcasts(group_id, event_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_info_entries_group_event_created
      ON info_entries(group_id, event_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_push_log_group_event_created
      ON push_log(group_id, event_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_push_log_topic_lifecycle
      ON push_log(group_id, topic_key, resolved_at, expires_at);
    CREATE INDEX IF NOT EXISTS idx_push_log_seen_player ON push_log_seen(player_id, push_id);
    CREATE INDEX IF NOT EXISTS idx_push_log_hidden_player ON push_log_hidden(player_id, push_id);

    DROP TRIGGER IF EXISTS trg_broadcast_recipients_group_insert;
    CREATE TRIGGER trg_broadcast_recipients_group_insert
    BEFORE INSERT ON broadcasts
    WHEN EXISTS (
      SELECT 1 FROM json_each(NEW.recipient_ids) recipient
      WHERE NOT EXISTS (
        SELECT 1 FROM group_memberships gm
        WHERE gm.group_id = NEW.group_id AND gm.player_id = recipient.value
      )
    )
    BEGIN
      SELECT RAISE(ABORT, 'broadcast recipient group mismatch');
    END;

    DROP TRIGGER IF EXISTS trg_push_log_recipients_group_insert;
    CREATE TRIGGER trg_push_log_recipients_group_insert
    BEFORE INSERT ON push_log
    WHEN EXISTS (
      SELECT 1 FROM json_each(NEW.player_ids) recipient
      WHERE NOT EXISTS (
        SELECT 1 FROM group_memberships gm
        WHERE gm.group_id = NEW.group_id AND gm.player_id = recipient.value
      )
    )
    BEGIN
      SELECT RAISE(ABORT, 'push recipient group mismatch');
    END;
  `);
}
registerMigration({
  version: 39,
  name: 'add organisation communication group scoping',
  up: addOrganisationCommunicationGroupScoping,
});

// Phase 5c (Arcade data cluster): mutable Arcade data belongs to a group and
// optionally to an event. The built-in games rows remain global technical
// title definitions; they are deliberately not used as ownership evidence.
// Existing data predates explicit UI context and is therefore assigned to the
// migrated default group's room (event_id NULL), which is the only lossless
// attribution available.
function addArcadeDataGroupScoping(): void {
  const addColumn = (table: string, definition: string): void => {
    const name = definition.trim().split(/\s+/, 1)[0];
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
    }
  };

  for (const table of [
    'quiz_questions',
    'quiz_seen',
    'scribble_words',
    'scribble_seen',
    'scribble_drawings',
    'scribble_drawing_reactions',
    'scribble_drawing_favorites',
    'arcade_results',
  ]) {
    addColumn(table, 'group_id TEXT REFERENCES groups(id) ON DELETE CASCADE');
    db.prepare(`UPDATE ${table} SET group_id = ? WHERE group_id IS NULL`).run(DEFAULT_GROUP_ID);
  }

  for (const table of [
    'quiz_seen',
    'scribble_seen',
    'scribble_drawings',
    'scribble_drawing_reactions',
    'scribble_drawing_favorites',
    'arcade_results',
  ]) {
    addColumn(table, 'event_id TEXT REFERENCES events(id) ON DELETE SET NULL');
  }
  for (const table of ['quiz_seen', 'scribble_seen', 'scribble_drawing_reactions', 'scribble_drawing_favorites']) {
    addColumn(table, 'player_name_snapshot TEXT');
    db.prepare(
      `UPDATE ${table}
       SET player_name_snapshot = (SELECT p.name FROM players p WHERE p.id = ${table}.player_id)
       WHERE player_name_snapshot IS NULL`,
    ).run();
  }

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_quiz_questions_group_pk ON quiz_questions(group_id, id);
    CREATE INDEX IF NOT EXISTS idx_quiz_questions_group ON quiz_questions(group_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_quiz_seen_group_event ON quiz_seen(group_id, event_id, seen_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_scribble_words_group_pk ON scribble_words(group_id, id);
    CREATE INDEX IF NOT EXISTS idx_scribble_words_group ON scribble_words(group_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_scribble_seen_group_event ON scribble_seen(group_id, event_id, seen_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_scribble_drawings_group_pk ON scribble_drawings(group_id, id);
    CREATE INDEX IF NOT EXISTS idx_scribble_drawings_group_event ON scribble_drawings(group_id, event_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_scribble_reactions_group_event ON scribble_drawing_reactions(group_id, event_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_scribble_favorites_group_event ON scribble_drawing_favorites(group_id, event_id, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_arcade_results_group_pk ON arcade_results(group_id, id);
    CREATE INDEX IF NOT EXISTS idx_arcade_results_group_event ON arcade_results(group_id, event_id, ended_at DESC);
    CREATE TABLE IF NOT EXISTS arcade_result_participants (
      result_id             TEXT NOT NULL,
      group_id              TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      player_id             TEXT,
      participant_key       TEXT NOT NULL,
      player_name_snapshot  TEXT NOT NULL,
      score_snapshot        TEXT NOT NULL,
      is_winner             INTEGER NOT NULL DEFAULT 0 CHECK (is_winner IN (0, 1)),
      PRIMARY KEY (group_id, result_id, participant_key),
      FOREIGN KEY (group_id, result_id) REFERENCES arcade_results(group_id, id) ON DELETE CASCADE,
      FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_arcade_result_participants_player
      ON arcade_result_participants(group_id, player_id, result_id);

    CREATE TRIGGER IF NOT EXISTS trg_arcade_results_legacy_scope_insert
    AFTER INSERT ON arcade_results WHEN NEW.group_id IS NULL
    BEGIN
      UPDATE arcade_results SET group_id = '${DEFAULT_GROUP_ID}' WHERE id = NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_arcade_results_event_group_insert
    BEFORE INSERT ON arcade_results
    WHEN NEW.event_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    )
    BEGIN SELECT RAISE(ABORT, 'arcade result event group mismatch'); END;
    CREATE TRIGGER IF NOT EXISTS trg_arcade_results_event_group_update
    BEFORE UPDATE OF group_id, event_id ON arcade_results
    WHEN NEW.event_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    )
    BEGIN SELECT RAISE(ABORT, 'arcade result event group mismatch'); END;

    CREATE TRIGGER IF NOT EXISTS trg_quiz_seen_scope_insert
    BEFORE INSERT ON quiz_seen WHEN NEW.group_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM quiz_questions q WHERE q.id = NEW.question_id AND q.group_id = NEW.group_id
    ) OR NOT EXISTS (
      SELECT 1 FROM group_memberships gm WHERE gm.group_id = NEW.group_id AND gm.player_id = NEW.player_id
    ) OR (NEW.event_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    ))
    BEGIN SELECT RAISE(ABORT, 'quiz activity scope mismatch'); END;

    CREATE TRIGGER IF NOT EXISTS trg_scribble_seen_scope_insert
    BEFORE INSERT ON scribble_seen WHEN NEW.group_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM scribble_words w WHERE w.id = NEW.word_id AND w.group_id = NEW.group_id
    ) OR NOT EXISTS (
      SELECT 1 FROM group_memberships gm WHERE gm.group_id = NEW.group_id AND gm.player_id = NEW.player_id
    ) OR (NEW.event_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    ))
    BEGIN SELECT RAISE(ABORT, 'scribble activity scope mismatch'); END;

    CREATE TRIGGER IF NOT EXISTS trg_scribble_drawings_scope_insert
    BEFORE INSERT ON scribble_drawings WHEN NEW.group_id IS NOT NULL AND ((
      NEW.artist_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM group_memberships gm WHERE gm.group_id = NEW.group_id AND gm.player_id = NEW.artist_id
      )
    ) OR (NEW.event_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    )))
    BEGIN SELECT RAISE(ABORT, 'scribble drawing scope mismatch'); END;

    CREATE TRIGGER IF NOT EXISTS trg_scribble_drawings_legacy_scope_insert
    AFTER INSERT ON scribble_drawings WHEN NEW.group_id IS NULL
    BEGIN
      UPDATE scribble_drawings SET group_id = '${DEFAULT_GROUP_ID}' WHERE id = NEW.id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_scribble_reactions_scope_insert
    BEFORE INSERT ON scribble_drawing_reactions WHEN NEW.group_id IS NOT NULL AND (NOT EXISTS (
      SELECT 1 FROM scribble_drawings d
      WHERE d.id = NEW.drawing_id AND d.group_id = NEW.group_id AND d.event_id IS NEW.event_id
    ) OR NOT EXISTS (
      SELECT 1 FROM group_memberships gm WHERE gm.group_id = NEW.group_id AND gm.player_id = NEW.player_id
    ))
    BEGIN SELECT RAISE(ABORT, 'scribble reaction scope mismatch'); END;

    CREATE TRIGGER IF NOT EXISTS trg_scribble_reactions_legacy_scope_insert
    AFTER INSERT ON scribble_drawing_reactions WHEN NEW.group_id IS NULL
    BEGIN
      UPDATE scribble_drawing_reactions
      SET group_id = (SELECT d.group_id FROM scribble_drawings d WHERE d.id = NEW.drawing_id),
          event_id = (SELECT d.event_id FROM scribble_drawings d WHERE d.id = NEW.drawing_id),
          player_name_snapshot = (SELECT p.name FROM players p WHERE p.id = NEW.player_id)
      WHERE drawing_id = NEW.drawing_id AND player_id = NEW.player_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_scribble_favorites_scope_insert
    BEFORE INSERT ON scribble_drawing_favorites WHEN NEW.group_id IS NOT NULL AND (NOT EXISTS (
      SELECT 1 FROM scribble_drawings d
      WHERE d.id = NEW.drawing_id AND d.group_id = NEW.group_id AND d.event_id IS NEW.event_id
    ) OR NOT EXISTS (
      SELECT 1 FROM group_memberships gm WHERE gm.group_id = NEW.group_id AND gm.player_id = NEW.player_id
    ))
    BEGIN SELECT RAISE(ABORT, 'scribble favorite scope mismatch'); END;

    CREATE TRIGGER IF NOT EXISTS trg_scribble_favorites_legacy_scope_insert
    AFTER INSERT ON scribble_drawing_favorites WHEN NEW.group_id IS NULL
    BEGIN
      UPDATE scribble_drawing_favorites
      SET group_id = (SELECT d.group_id FROM scribble_drawings d WHERE d.id = NEW.drawing_id),
          event_id = (SELECT d.event_id FROM scribble_drawings d WHERE d.id = NEW.drawing_id),
          player_name_snapshot = (SELECT p.name FROM players p WHERE p.id = NEW.player_id)
      WHERE match_id = NEW.match_id AND round_number = NEW.round_number AND player_id = NEW.player_id;
    END;
  `);

  const ensureHistoricalMembership = db.prepare(
    `INSERT OR IGNORE INTO group_memberships
       (group_id, player_id, role, status, joined_at, ended_at, outside_tracking_enabled, invited_by)
     VALUES (?, ?, 'member', 'removed', ?, ?, 0, NULL)`,
  );
  const resultRows = db.prepare('SELECT id, group_id, winner_id, players, scores, started_at FROM arcade_results').all() as Array<{
    id: string;
    group_id: string;
    winner_id: string | null;
    players: string;
    scores: string;
    started_at: number;
  }>;
  const insertParticipant = db.prepare(
    `INSERT OR IGNORE INTO arcade_result_participants
       (result_id, group_id, player_id, participant_key, player_name_snapshot, score_snapshot, is_winner)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const result of resultRows) {
    let players: Array<{ id?: unknown; playerId?: unknown; name?: unknown }> = [];
    let scores: Array<{ id?: unknown; playerId?: unknown; name?: unknown }> = [];
    try { players = JSON.parse(result.players) as typeof players; } catch { /* keep corrupt legacy payload isolated */ }
    try { scores = JSON.parse(result.scores) as typeof scores; } catch { /* keep corrupt legacy payload isolated */ }
    const scoreById = new Map(scores.map((score) => [String(score.playerId ?? score.id ?? ''), score]));
    for (const player of players) {
      const participantKey = String(player.playerId ?? player.id ?? '');
      if (!participantKey) continue;
      const score = scoreById.get(participantKey) ?? player;
      const realPlayer = db.prepare('SELECT name FROM players WHERE id = ?').get(participantKey) as { name: string } | undefined;
      if (realPlayer) ensureHistoricalMembership.run(result.group_id, participantKey, result.started_at, result.started_at);
      insertParticipant.run(
        result.id,
        result.group_id,
        realPlayer ? participantKey : null,
        participantKey,
        String(score.name ?? player.name ?? realPlayer?.name ?? 'Unbekannt'),
        JSON.stringify(score),
        result.winner_id === participantKey ? 1 : 0,
      );
    }
  }
}
registerMigration({ version: 40, name: 'add arcade data group scoping', up: addArcadeDataGroupScoping });

// Phase 5d: tracking consent is an auditable, append-only decision.  The
// current state is the row with no revoked_at; old group memberships and event
// rosters are imported as historical consent so existing LANs keep working.
function addTrackingConsentHistory(): void {
  const eventColumns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  if (!eventColumns.some((column) => column.name === 'visibility_scope')) {
    db.exec("ALTER TABLE events ADD COLUMN visibility_scope TEXT NOT NULL DEFAULT 'participants' CHECK (visibility_scope IN ('group', 'participants', 'public'))");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS group_tracking_consents (
      id         TEXT PRIMARY KEY,
      group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      granted_at INTEGER NOT NULL,
      revoked_at INTEGER,
      source     TEXT NOT NULL DEFAULT 'user',
      CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
    );
    CREATE INDEX IF NOT EXISTS idx_group_tracking_consent_current
      ON group_tracking_consents(group_id, player_id, revoked_at);
    CREATE TABLE IF NOT EXISTS event_tracking_consents (
      id          TEXT PRIMARY KEY,
      event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      accepted_at INTEGER NOT NULL,
      revoked_at  INTEGER,
      source      TEXT NOT NULL DEFAULT 'user',
      CHECK (revoked_at IS NULL OR revoked_at >= accepted_at),
      UNIQUE (event_id, player_id, accepted_at)
    );
    CREATE INDEX IF NOT EXISTS idx_event_tracking_consent_current
      ON event_tracking_consents(event_id, player_id, revoked_at);
    CREATE TABLE IF NOT EXISTS tracking_live_contexts (
      player_id        TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      group_id         TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id         TEXT REFERENCES events(id) ON DELETE CASCADE,
      last_seen        INTEGER NOT NULL,
      manual_note      TEXT,
      activity_tracked INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, group_id, event_id)
    );
    CREATE TABLE IF NOT EXISTS tracking_live_games (
      player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      group_id      TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id      TEXT REFERENCES events(id) ON DELETE CASCADE,
      game_id       TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      since         INTEGER NOT NULL,
      is_foreground INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (player_id, group_id, event_id, game_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tracking_live_games_group ON tracking_live_games(group_id, player_id);
    CREATE TABLE IF NOT EXISTS push_mutes (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
      muted_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, player_id, event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_push_mutes_player ON push_mutes(player_id, group_id);
    CREATE TABLE IF NOT EXISTS kiosk_tokens (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
      label TEXT,
      created_by TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_kiosk_tokens_group ON kiosk_tokens(group_id, revoked_at);
  `);
  // Guarded like every other column-adding migration in this file: a database
  // that already has allocation_weight (a fresh DB re-running v44 after its
  // schema_migrations record was cleared, or any partially applied state) must
  // not crash on a duplicate-column ALTER. The bare ALTER used to live in the
  // db.exec block above and was the one unguarded schema change here.
  const playSessionColumns = db.prepare('PRAGMA table_info(play_sessions)').all() as Array<{ name: string }>;
  if (!playSessionColumns.some((column) => column.name === 'allocation_weight')) {
    db.exec('ALTER TABLE play_sessions ADD COLUMN allocation_weight REAL NOT NULL DEFAULT 1.0');
  }
  const now = Date.now();
  const insertGroup = db.prepare(
    `INSERT OR IGNORE INTO group_tracking_consents (id, group_id, player_id, granted_at, revoked_at, source)
     SELECT ?, gm.group_id, gm.player_id, COALESCE(gm.joined_at, ?), NULL, 'migration'
     FROM group_memberships gm
     WHERE gm.status = 'active' AND gm.outside_tracking_enabled = 1
       AND NOT EXISTS (SELECT 1 FROM group_tracking_consents c WHERE c.group_id = gm.group_id AND c.player_id = gm.player_id AND c.revoked_at IS NULL)`,
  );
  for (const row of db.prepare("SELECT group_id, player_id FROM group_memberships WHERE status = 'active' AND outside_tracking_enabled = 1").all() as Array<{group_id:string;player_id:string}>) {
    insertGroup.run(`migration-${row.group_id}-${row.player_id}`, now);
  }
  const insertEvent = db.prepare(
    `INSERT OR IGNORE INTO event_tracking_consents (id, event_id, group_id, player_id, accepted_at, revoked_at, source)
     SELECT ?, ep.event_id, e.group_id, ep.player_id, ?, NULL, 'migration'
     FROM event_participants ep JOIN events e ON e.id = ep.event_id
     WHERE ep.event_id = ? AND ep.player_id = ?`,
  );
  for (const row of db.prepare('SELECT event_id, player_id FROM event_participants').all() as Array<{event_id:string;player_id:string}>) {
    insertEvent.run(nanoid(), now, row.event_id, row.player_id);
  }
}
registerMigration({ version: 44, name: 'add historized tracking consents and fan-out contexts', up: addTrackingConsentHistory });

// Packliste: a personal packing checklist per player/event (Grundstock items
// materialized from DEFAULT_CHECKLIST_ITEMS plus freely added custom ones),
// and a shared task/request pool (organizer-distributed to-dos, open or
// assigned to one/several people, plus "kann mir jemand X mitnehmen"
// requests anyone can claim). See routes/checklist.ts for the full lifecycle.
//
// event_id is nullable (NULL = the start group's permanent room, no specific
// event - resolved per request via resolveGroupEventScope) rather than the
// global "outside events" sentinel. This keeps the retained group/event
// boundary explicit in storage. SQLite treats every NULL as distinct
// for UNIQUE/PRIMARY KEY purposes, so nothing below actually relies on a
// SQL-level uniqueness constraint to enforce "exactly one Grundstock
// materialization per player/event" - the check-then-insert in
// ensureDefaultItems() (routes/checklist.ts) is fully synchronous within one
// request, which is what actually guarantees it; the indexes/PK here are
// defense-in-depth query aids, not the uniqueness authority.
function addChecklistTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS checklist_items (
      id           TEXT PRIMARY KEY,
      group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id     TEXT REFERENCES events(id) ON DELETE CASCADE,
      player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      label        TEXT NOT NULL,
      template_key TEXT, -- ties a materialized default row back to its Grundstock entry; NULL for custom items
      checked_at   INTEGER,
      created_at   INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_checklist_items_player
      ON checklist_items(group_id, event_id, player_id);

    -- Marks that the Grundstock was already materialized for this
    -- player/event, independent of whether any of those rows still exist -
    -- without this, deleting a default item (pruning the list on purpose)
    -- would just have it silently reappear on the next fetch.
    CREATE TABLE IF NOT EXISTS checklist_materializations (
      group_id        TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id        TEXT REFERENCES events(id) ON DELETE CASCADE,
      player_id       TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      materialized_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, event_id, player_id)
    );

    CREATE TABLE IF NOT EXISTS checklist_tasks (
      id           TEXT PRIMARY KEY,
      group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id     TEXT REFERENCES events(id) ON DELETE CASCADE,
      type         TEXT NOT NULL CHECK (type IN ('todo', 'item_request')),
      title        TEXT NOT NULL,
      description  TEXT,
      created_by   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      assignee_id  TEXT REFERENCES players(id) ON DELETE CASCADE,
      batch_id     TEXT, -- shared by rows created together via one organizer multi-assign; NULL otherwise
      status       TEXT NOT NULL CHECK (status IN ('open', 'taken', 'done', 'cancelled')),
      created_at   INTEGER NOT NULL,
      taken_at     INTEGER,
      done_at      INTEGER,
      cancelled_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_checklist_tasks_scope ON checklist_tasks(group_id, event_id, status);
    CREATE INDEX IF NOT EXISTS idx_checklist_tasks_assignee ON checklist_tasks(assignee_id, status);
  `);
}
registerMigration({ version: 45, name: 'add checklist items and tasks', up: addChecklistTables });

// Lets whoever collects the money (the order's creator/an admin) check off
// each item once that person has paid their share.
function migrateFoodOrderItemPaidColumn(): void {
  const columns = db.prepare('PRAGMA table_info(food_order_items)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'paid')) return;
  db.exec('ALTER TABLE food_order_items ADD COLUMN paid INTEGER NOT NULL DEFAULT 0');
}
registerMigration({ version: 41, name: 'add food order item paid flag', up: migrateFoodOrderItemPaidColumn });

// finalized_at lets the creator/admin lock a closed order (no more items
// or paid edits while set) - reversible via /reopen, which clears it back
// to closed; paypal_link is the co-orderers' "Bezahlen" target, edited the
// same way as notes/link.
function migrateFoodOrderFinalizeAndPaypalColumns(): void {
  const columns = db.prepare('PRAGMA table_info(food_orders)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((c) => c.name === name);
  if (!has('finalized_at')) {
    db.exec('ALTER TABLE food_orders ADD COLUMN finalized_at INTEGER');
    // Before this migration, closing an order WAS the terminal, frozen
    // state (matches "Geschlossen" today, not the new reopenable
    // "Abgeschickt") — backfill so existing closed history doesn't
    // suddenly gain reopen/paid/edit controls it never had.
    db.prepare('UPDATE food_orders SET finalized_at = closed_at WHERE closed_at IS NOT NULL').run();
  }
  if (!has('paypal_link')) db.exec('ALTER TABLE food_orders ADD COLUMN paypal_link TEXT');
}
registerMigration({
  version: 42,
  name: 'add food order finalize and paypal link',
  up: migrateFoodOrderFinalizeAndPaypalColumns,
});

// tip_percent: how much the creator wants added on top when co-orderers pay
// via the PayPal link.
function migrateFoodOrderTipPercentColumn(): void {
  const columns = db.prepare('PRAGMA table_info(food_orders)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'tip_percent')) return;
  db.exec('ALTER TABLE food_orders ADD COLUMN tip_percent INTEGER');
}
registerMigration({ version: 43, name: 'add food order tip percent', up: migrateFoodOrderTipPercentColumn });

// A Respawn Jam session stores only the shared queue and public playback
// snapshot. Spotify authorization belongs to the local playback controller
// created by migration 46, never to this server database.
function createMusicSessionTables(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS music_sessions (
      id                    TEXT PRIMARY KEY,
      group_id              TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      host_player_id        TEXT REFERENCES players(id) ON DELETE SET NULL,
      device_id             TEXT NOT NULL,
      device_name           TEXT NOT NULL,
      status                TEXT NOT NULL CHECK (status IN ('active', 'ended')),
      current_track_uri     TEXT,
      current_track_json    TEXT,
      playback_is_playing   INTEGER NOT NULL DEFAULT 0,
      playback_progress_ms  INTEGER NOT NULL DEFAULT 0,
      playback_updated_at   INTEGER,
      started_at            INTEGER NOT NULL,
      ended_at              INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_music_sessions_one_active_group
      ON music_sessions(group_id) WHERE status = 'active';

    CREATE TABLE IF NOT EXISTS music_requests (
      id                         TEXT PRIMARY KEY,
      session_id                 TEXT NOT NULL REFERENCES music_sessions(id) ON DELETE CASCADE,
      track_uri                  TEXT NOT NULL,
      track_id                   TEXT NOT NULL,
      track_name                 TEXT NOT NULL,
      artist_name                TEXT NOT NULL,
      album_name                 TEXT,
      image_url                  TEXT,
      duration_ms                INTEGER NOT NULL,
      requested_by               TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      requested_by_name_snapshot TEXT NOT NULL,
      status                     TEXT NOT NULL CHECK (status IN ('sending', 'queued', 'playing', 'played', 'failed')),
      created_at                 INTEGER NOT NULL,
      played_at                  INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_music_requests_session_status
      ON music_requests(session_id, status, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_music_requests_active_track
      ON music_requests(session_id, track_uri)
      WHERE status IN ('sending', 'queued', 'playing');
  `);
}
registerMigration({ version: 46, name: 'add Spotify music sessions', up: createMusicSessionTables });

// Spotify authorization belongs to one dedicated playback device (for
// example the kiosk Raspberry Pi), never to the Respawn server. The server
// only keeps a revocable controller credential and the last public playback
// snapshot. Legacy server-side OAuth rows are deliberately removed.
function migrateMusicToLocalController(): void {
  db.exec(`
    DROP TABLE IF EXISTS spotify_oauth_states;
    DROP TABLE IF EXISTS spotify_connections;

    CREATE TABLE IF NOT EXISTS music_controllers (
      group_id             TEXT PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
      id                   TEXT NOT NULL UNIQUE,
      token_hash           TEXT NOT NULL UNIQUE,
      label                TEXT NOT NULL,
      spotify_display_name TEXT,
      last_seen            INTEGER NOT NULL,
      playback_json        TEXT,
      created_at           INTEGER NOT NULL,
      updated_at           INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS music_controller_pairings (
      code_hash  TEXT PRIMARY KEY,
      group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      created_by TEXT REFERENCES players(id) ON DELETE SET NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_music_controller_pairings_expiry
      ON music_controller_pairings(expires_at);
  `);
}
registerMigration({ version: 47, name: 'move Spotify authorization to local Jam controller', up: migrateMusicToLocalController });

function closeOrphanedLegacyMusicSessions(): void {
  const now = Date.now();
  db.prepare(
    `UPDATE music_requests SET status = 'failed'
     WHERE status IN ('sending', 'queued') AND session_id IN (
       SELECT id FROM music_sessions WHERE status = 'active'
       AND group_id NOT IN (SELECT group_id FROM music_controllers)
     )`,
  ).run();
  db.prepare(
    `UPDATE music_sessions SET status = 'ended', ended_at = ?
     WHERE status = 'active' AND group_id NOT IN (SELECT group_id FROM music_controllers)`,
  ).run(now);
}
registerMigration({ version: 48, name: 'close music sessions orphaned by local controller migration', up: closeOrphanedLegacyMusicSessions });

// Version 45 was used by both the checklist and Jam branches before they
// were merged. Existing databases created from the Jam branch may therefore
// have recorded the music migration as version 45 and skipped the checklist
// migration. Re-run the idempotent checklist DDL once to repair that state.
registerMigration({ version: 49, name: 'repair checklist tables after migration merge', up: addChecklistTables });

// The personal packing list no longer includes an ID card. Remove only the
// materialized built-in rows; custom entries with the same visible label are
// left untouched.
function removeChecklistIdCardDefault(): void {
  db.prepare("DELETE FROM checklist_items WHERE template_key = 'id-card'").run();
}
registerMigration({ version: 50, name: 'remove ID card from checklist defaults', up: removeChecklistIdCardDefault });

// Lets whoever claims a task/request leave a short note along with it (e.g.
// "Bringe einen XBOX Controller mit."), shown to the creator and everyone
// else looking at the taken task instead of just the bare assignee name.
function addChecklistTaskClaimComment(): void {
  const columns = db.prepare('PRAGMA table_info(checklist_tasks)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'claim_comment')) return;
  db.exec('ALTER TABLE checklist_tasks ADD COLUMN claim_comment TEXT');
}
registerMigration({ version: 51, name: 'add checklist task claim comment', up: addChecklistTaskClaimComment });

// Optional due date for a To-Do (docs/KONZEPT-PACKLISTE-TICKETS.md): lets
// "Mir zugewiesen" sort by urgency and surface an overdue/due-soon badge.
// Stored as an epoch-ms timestamp, same convention as the other *_at columns
// on this table, so existing formatting/serialization helpers apply as-is.
function addChecklistTaskDueAt(): void {
  const columns = db.prepare('PRAGMA table_info(checklist_tasks)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'due_at')) return;
  db.exec('ALTER TABLE checklist_tasks ADD COLUMN due_at INTEGER');
}
registerMigration({ version: 52, name: 'add checklist task due date', up: addChecklistTaskDueAt });

// Event invitations reuse the existing event roster instead of introducing a
// second membership model. SQLite applies the DEFAULT to every pre-existing
// row while adding the column, so all historical participants remain accepted
// without a destructive table rebuild.
function addEventParticipantStatus(): void {
  const columns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'status')) return;
  db.exec(
    "ALTER TABLE event_participants ADD COLUMN status TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN ('invited', 'accepted', 'declined'))",
  );
}
registerMigration({ version: 53, name: 'add event participant invitation status', up: addEventParticipantStatus });

// Lets a catalog entry carry a short genre tag and a free-text info note
// (house rules, "nur mit Freunden", server details, ...) alongside the
// existing platform/trailer metadata.
function addGamesInfoGenreColumns(): void {
  const columns = db.prepare('PRAGMA table_info(games)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'info')) db.exec('ALTER TABLE games ADD COLUMN info TEXT');
  if (!columns.some((c) => c.name === 'genre')) db.exec('ALTER TABLE games ADD COLUMN genre TEXT');
}
registerMigration({ version: 54, name: 'add games info and genre columns', up: addGamesInfoGenreColumns });

// Turns the free-text genre column into a fixed multiselect: existing values
// are matched case-insensitively against the allowed genre list and wrapped
// into a JSON array in the same TEXT column (no schema change); anything
// that doesn't match a known genre is cleared, since a stale free-text value
// could no longer be selected or filtered on going forward.
//
// This is a deliberate historical snapshot of the genres that existed when
// migration 55 was written; it is intentionally NOT extended when GAME_GENRES
// in server/src/routes/games.ts grows. A one-shot migration has to produce the
// same result on every installation regardless of which server version first
// ran it — otherwise the same legacy free text would survive on a late-migrated
// database and be cleared on an early-migrated one. Genres added later are
// selectable in the UI, they just don't retro-match legacy free text.
const GAME_GENRES_AT_MIGRATION_55 = [
  'Shooter',
  'Fighting',
  'Racing',
  'Sport',
  'Party',
  'Strategie',
  'Rollenspiel',
  'Plattformer',
  'Puzzle',
  'Simulation',
  'Kartenspiel',
  'Geschicklichkeit',
  'Koop',
  'Horror',
  'Sonstiges',
];
function normalizeGamesGenreToMultiselect(): void {
  const rows = db.prepare('SELECT id, genre FROM games WHERE genre IS NOT NULL').all() as Array<{
    id: string;
    genre: string;
  }>;
  const update = db.prepare('UPDATE games SET genre = ? WHERE id = ?');
  for (const row of rows) {
    const trimmed = row.genre.trim();
    if (trimmed.startsWith('[')) continue; // already migrated (idempotent re-run)
    if (!trimmed) {
      update.run(null, row.id);
      continue;
    }
    const match = GAME_GENRES_AT_MIGRATION_55.find((g) => g.toLowerCase() === trimmed.toLowerCase());
    update.run(match ? JSON.stringify([match]) : null, row.id);
  }
}
registerMigration({
  version: 55,
  name: 'normalize games genre column to multiselect json',
  up: normalizeGamesGenreToMultiselect,
});

function addArcadeResultSourceMatchId(): void {
  const columns = db.prepare('PRAGMA table_info(arcade_results)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'source_match_id')) {
    db.exec('ALTER TABLE arcade_results ADD COLUMN source_match_id TEXT');
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_arcade_results_source_match ON arcade_results(group_id, game_type, source_match_id)',
  );
}
registerMigration({
  version: 56,
  name: 'link arcade results to source matches',
  up: addArcadeResultSourceMatchId,
});

function addScribbleDrawingIsAiMatch(): void {
  const columns = db.prepare('PRAGMA table_info(scribble_drawings)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'is_ai_match')) {
    db.exec('ALTER TABLE scribble_drawings ADD COLUMN is_ai_match INTEGER NOT NULL DEFAULT 0');
  }
}
registerMigration({
  version: 57,
  name: 'mark scribble drawings from AI matches at persist time',
  up: addScribbleDrawingIsAiMatch,
});

// The former shared-login flow could create players and grant admin flags
// long after the group and consent migrations had already run. Bring those
// late legacy rows onto the now-authoritative membership/consent model before
// startup reconciles the denormalized players.is_admin flag from group roles.
function backfillLegacyAuthCutoverState(): void {
  const now = Date.now();

  db.prepare(
    `INSERT INTO group_memberships
       (group_id, player_id, role, status, joined_at, ended_at, outside_tracking_enabled, invited_by)
     SELECT ?, p.id,
            CASE WHEN p.is_admin = 1 AND p.is_test = 0 THEN 'admin' ELSE 'member' END,
            'active', p.created_at, NULL,
            CASE WHEN p.tracking_paused = 1 THEN 0 ELSE 1 END,
            NULL
     FROM players p
     WHERE p.deactivated_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM group_memberships gm WHERE gm.group_id = ? AND gm.player_id = p.id
       )`,
  ).run(DEFAULT_GROUP_ID, DEFAULT_GROUP_ID);

  const legacyAdmins = db
    .prepare(
      `SELECT p.id
       FROM players p
       JOIN group_memberships gm ON gm.group_id = ? AND gm.player_id = p.id
       WHERE p.is_admin = 1 AND p.is_test = 0 AND p.deactivated_at IS NULL
         AND gm.status = 'active' AND gm.role = 'member'`,
    )
    .all(DEFAULT_GROUP_ID) as Array<{ id: string }>;
  const promote = db.prepare(
    `UPDATE group_memberships SET role = 'admin'
     WHERE group_id = ? AND player_id = ? AND status = 'active' AND role = 'member'`,
  );
  const audit = db.prepare(
    `INSERT INTO admin_log (id, actor_player_id, group_id, action, target_type, target_id, details, created_at)
     VALUES (?, NULL, ?, 'admin_granted', 'player', ?, ?, ?)`,
  );
  for (const player of legacyAdmins) {
    promote.run(DEFAULT_GROUP_ID, player.id);
    audit.run(
      nanoid(),
      DEFAULT_GROUP_ID,
      player.id,
      JSON.stringify({ via: 'legacy_auth_cutover', role: 'admin' }),
      now,
    );
  }

  // A recorded revocation wins over the old membership projection. Only
  // members with no consent history at all receive the migration grant.
  db.prepare(
    `UPDATE group_memberships AS gm
     SET outside_tracking_enabled = 0
     WHERE gm.status = 'active' AND gm.outside_tracking_enabled = 1
       AND EXISTS (
         SELECT 1 FROM group_tracking_consents c
         WHERE c.group_id = gm.group_id AND c.player_id = gm.player_id
       )
       AND NOT EXISTS (
         SELECT 1 FROM group_tracking_consents c
         WHERE c.group_id = gm.group_id AND c.player_id = gm.player_id AND c.revoked_at IS NULL
       )`,
  ).run();

  const membershipsWithoutConsent = db
    .prepare(
      `SELECT gm.group_id, gm.player_id, COALESCE(gm.joined_at, p.created_at, ?) AS granted_at
       FROM group_memberships gm
       JOIN players p ON p.id = gm.player_id
       WHERE gm.status = 'active' AND gm.outside_tracking_enabled = 1
         AND NOT EXISTS (
           SELECT 1 FROM group_tracking_consents c
           WHERE c.group_id = gm.group_id AND c.player_id = gm.player_id
         )`,
    )
    .all(now) as Array<{ group_id: string; player_id: string; granted_at: number }>;
  const insertConsent = db.prepare(
    `INSERT INTO group_tracking_consents (id, group_id, player_id, granted_at, revoked_at, source)
     VALUES (?, ?, ?, ?, NULL, 'migration')`,
  );
  for (const membership of membershipsWithoutConsent) {
    insertConsent.run(nanoid(), membership.group_id, membership.player_id, membership.granted_at);
  }

  // Before this cutover, required auth always had to be configured explicitly;
  // an unset value and "legacy" both selected the shared-login behavior. Read
  // that retired setting only as one-shot migration provenance: accepted roster
  // rows from a required-auth installation must never be reinterpreted as
  // tracking consent merely because no consent history exists.
  const previousAuthModeWasLegacy =
    process.env.AUTH_MODE === undefined || process.env.AUTH_MODE === '' || process.env.AUTH_MODE === 'legacy';
  if (previousAuthModeWasLegacy) {
    const eventParticipantsWithoutConsent = db
      .prepare(
        `SELECT ep.event_id, e.group_id, ep.player_id
         FROM event_participants ep
         JOIN events e ON e.id = ep.event_id
         JOIN players p ON p.id = ep.player_id
         WHERE ep.status = 'accepted' AND p.deactivated_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM event_tracking_consents c
             WHERE c.event_id = ep.event_id AND c.player_id = ep.player_id
           )`,
      )
      .all() as Array<{ event_id: string; group_id: string; player_id: string }>;
    const insertEventConsent = db.prepare(
      `INSERT INTO event_tracking_consents (id, event_id, group_id, player_id, accepted_at, revoked_at, source)
       VALUES (?, ?, ?, ?, ?, NULL, 'migration')`,
    );
    for (const participant of eventParticipantsWithoutConsent) {
      insertEventConsent.run(nanoid(), participant.event_id, participant.group_id, participant.player_id, now);
    }
  }
}
registerMigration({
  version: 58,
  name: 'backfill legacy auth cutover memberships and grants',
  up: backfillLegacyAuthCutoverState,
});

// Lets a catalog entry carry a default for the "Sitznachbarn" draw checkbox
// (routes/matchmaking.ts, routes/games.ts) — some games (LAN shooters, where
// crosstalk between neighbors matters) usually want it on, others (racing,
// arcade) usually don't. The draw form prefills from this default when the
// game is selected but always still accepts an explicit per-draw override.
function addGamesConsiderSeatNeighborsDefault(): void {
  const columns = db.prepare('PRAGMA table_info(games)').all() as Array<{ name: string }>;
  if (columns.some((c) => c.name === 'consider_seat_neighbors_default')) return;
  db.exec('ALTER TABLE games ADD COLUMN consider_seat_neighbors_default INTEGER NOT NULL DEFAULT 0');
}
registerMigration({
  version: 59,
  name: 'add games consider seat neighbors default',
  up: addGamesConsiderSeatNeighborsDefault,
});

// Keeps the public metadata of a playlist started through Jam alongside the
// ordinary current-track snapshot. Spotify authorization and private playlist
// contents remain on the local controller; Respawn only needs enough context
// to present the active source and keep queue controls honest after a restart.
function addMusicPlaybackContext(): void {
  const columns = db.prepare('PRAGMA table_info(music_sessions)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'playback_context_json')) return;
  db.exec('ALTER TABLE music_sessions ADD COLUMN playback_context_json TEXT');
}
registerMigration({
  version: 60,
  name: 'add music playlist playback context',
  up: addMusicPlaybackContext,
});

// A controller can remain reachable while Spotify itself needs a new login or
// is temporarily unavailable. Keeping that small public status separate from
// the playback snapshot prevents a Spotify outage from looking like a dead
// controller and avoids clearing the last known track on transient failures.
function addMusicControllerConnectionStatus(): void {
  const columns = db.prepare('PRAGMA table_info(music_controllers)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'connection_status_json')) return;
  db.exec('ALTER TABLE music_controllers ADD COLUMN connection_status_json TEXT');
}
registerMigration({
  version: 61,
  name: 'add music controller connection status',
  up: addMusicControllerConnectionStatus,
});

// Stores the versioned first-login tour and the catalog-rating checkpoint per
// account. Existing accounts are marked completed so enabling the feature does
// not interrupt current users; registration and claim explicitly reset their
// own row to pending in routes/auth.ts.
function createPlayerOnboardingState(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS player_onboarding (
      player_id                 TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      version                   INTEGER NOT NULL DEFAULT 1,
      status                    TEXT NOT NULL DEFAULT 'completed'
                                CHECK (status IN ('pending', 'active', 'completed', 'skipped')),
      last_core_step            INTEGER NOT NULL DEFAULT 9 CHECK (last_core_step BETWEEN 0 AND 9),
      rating_status             TEXT NOT NULL DEFAULT 'completed'
                                CHECK (rating_status IN ('pending', 'active', 'completed', 'deferred')),
      rating_candidate_ids_json TEXT NOT NULL DEFAULT '[]',
      seen_views_json           TEXT NOT NULL DEFAULT '[]',
      completed_at              INTEGER,
      updated_at                INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_player_onboarding_status ON player_onboarding(status, rating_status);
    INSERT OR IGNORE INTO player_onboarding
      (player_id, version, status, last_core_step, rating_status, rating_candidate_ids_json, seen_views_json, completed_at, updated_at)
    SELECT id, 1, 'completed', 9, 'completed', '[]', '[]', NULL, created_at
    FROM players;
  `);
}
registerMigration({
  version: 62,
  name: 'add player onboarding state',
  up: createPlayerOnboardingState,
});

// Every migration is registered by now — run them all in ascending version
// order (see registerMigration/runRegisteredMigrations above). This is the
// single place migrations actually execute.
// Establishes the account-wide event workspace invariant: every active
// account participates in one permanently open base event and has exactly one
// persisted active event. Registration/claim invites may additionally select
// the event that becomes active when the code is redeemed.
function createPlayerEventContext(): void {
  db.prepare(
    `INSERT OR IGNORE INTO events
       (id, name, starts_at, ends_at, location, description, tracking_enabled, ended_at,
        is_test, group_id, status, visibility_scope)
     VALUES (?, 'Allgemein', 0, NULL, NULL, 'Dauerhaft geöffneter gemeinsamer Bereich',
             0, NULL, 0, ?, 'published', 'participants')`,
  ).run(BASE_EVENT_ID, DEFAULT_GROUP_ID);

  db.prepare(
    `INSERT INTO app_state (key, value) VALUES ('base_event_id', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(BASE_EVENT_ID);

  db.exec(`
    CREATE TABLE IF NOT EXISTS player_event_contexts (
      player_id       TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      active_event_id TEXT NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
      updated_at      INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_player_event_contexts_active_event
      ON player_event_contexts(active_event_id);
  `);

  const inviteColumns = db.prepare('PRAGMA table_info(invites)').all() as Array<{ name: string }>;
  if (!inviteColumns.some((column) => column.name === 'event_id')) {
    db.exec('ALTER TABLE invites ADD COLUMN event_id TEXT REFERENCES events(id) ON DELETE RESTRICT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_invites_event ON invites(event_id)');

  db.prepare(
    `INSERT INTO event_participants (event_id, player_id, status)
     SELECT ?, p.id, 'accepted'
     FROM players p
     WHERE p.deactivated_at IS NULL
     ON CONFLICT(event_id, player_id) DO UPDATE SET status = 'accepted'`,
  ).run(BASE_EVENT_ID);

  const migratedAt = Date.now();
  db.prepare(
    `INSERT OR IGNORE INTO player_event_contexts (player_id, active_event_id, updated_at)
     SELECT p.id,
            COALESCE((
              SELECT e.id
              FROM events e
              JOIN event_participants ep
                ON ep.event_id = e.id AND ep.player_id = p.id AND ep.status = 'accepted'
              JOIN group_memberships gm
                ON gm.group_id = e.group_id AND gm.player_id = p.id AND gm.status = 'active'
              WHERE e.id NOT IN (?, ?) AND e.group_id = ?
                AND e.tracking_enabled = 1 AND e.status = 'published' AND e.ended_at IS NULL
                AND e.starts_at <= ? AND (e.ends_at IS NULL OR e.ends_at > ?)
              -- Correlate the ORDER BY signal subqueries to ep.player_id, not the
              -- outer p.id. ep.player_id equals p.id via the join above, so the
              -- selected event and its ordering are identical, but the reference
              -- now points one level up (into this subquery's own FROM) instead
              -- of two. Older SQLite versions reject the two-level reference with
              -- "no such column: p.id" and abort the whole migration on startup.
              ORDER BY
                EXISTS (
                  SELECT 1 FROM tracking_live_contexts tlc
                  WHERE tlc.player_id = ep.player_id AND tlc.group_id = e.group_id AND tlc.event_id = e.id
                ) DESC,
                COALESCE((
                  SELECT MAX(tlc.last_seen) FROM tracking_live_contexts tlc
                  WHERE tlc.player_id = ep.player_id AND tlc.group_id = e.group_id AND tlc.event_id = e.id
                ), 0) DESC,
                EXISTS (
                  SELECT 1 FROM play_sessions ps
                  WHERE ps.player_id = ep.player_id AND ps.group_id = e.group_id
                    AND ps.event_id = e.id AND ps.ended_at IS NULL
                ) DESC,
                e.starts_at DESC,
                e.id
              LIMIT 1
            ), ?),
            ?
     FROM players p
     WHERE p.deactivated_at IS NULL`,
  ).run(
    OUTSIDE_EVENTS_ID,
    BASE_EVENT_ID,
    DEFAULT_GROUP_ID,
    migratedAt,
    migratedAt,
    BASE_EVENT_ID,
    migratedAt,
  );

  db.prepare(
    `UPDATE invites
     SET event_id = ?
     WHERE purpose IN ('register', 'claim') AND event_id IS NULL`,
  ).run(BASE_EVENT_ID);
}
registerMigration({
  version: 63,
  name: 'add base event and player event context',
  up: createPlayerEventContext,
});

// Keeps the evidence needed for personal cross-event history even after an
// organizer removes the current roster row. Triggers cover every write path,
// including maintenance scripts and future features that update the roster
// without going through events.ts.
function createEventParticipationHistory(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_participation_history (
      event_id      TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id     TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      accepted_at   INTEGER,
      declined_at   INTEGER,
      removed_at    INTEGER,
      updated_at    INTEGER NOT NULL,
      PRIMARY KEY (event_id, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_event_participation_history_player
      ON event_participation_history(player_id, accepted_at);

    INSERT OR IGNORE INTO event_participation_history
      (event_id, player_id, accepted_at, declined_at, removed_at, updated_at)
    SELECT ep.event_id, ep.player_id,
           CASE WHEN ep.status = 'accepted' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
           CASE WHEN ep.status = 'declined' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
           NULL,
           CAST(strftime('%s', 'now') AS INTEGER) * 1000
    FROM event_participants ep;

    CREATE TRIGGER IF NOT EXISTS trg_event_participation_history_insert
    AFTER INSERT ON event_participants
    BEGIN
      INSERT INTO event_participation_history
        (event_id, player_id, accepted_at, declined_at, removed_at, updated_at)
      VALUES (
        NEW.event_id,
        NEW.player_id,
        CASE WHEN NEW.status = 'accepted' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
        CASE WHEN NEW.status = 'declined' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
        NULL,
        CAST(strftime('%s', 'now') AS INTEGER) * 1000
      )
      ON CONFLICT(event_id, player_id) DO UPDATE SET
        accepted_at = CASE
          WHEN NEW.status = 'accepted' THEN COALESCE(event_participation_history.accepted_at, excluded.updated_at)
          ELSE event_participation_history.accepted_at
        END,
        declined_at = CASE WHEN NEW.status = 'declined' THEN excluded.updated_at ELSE event_participation_history.declined_at END,
        updated_at = excluded.updated_at;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_event_participation_history_update
    AFTER UPDATE OF status ON event_participants
    BEGIN
      INSERT INTO event_participation_history
        (event_id, player_id, accepted_at, declined_at, removed_at, updated_at)
      VALUES (
        NEW.event_id,
        NEW.player_id,
        CASE WHEN NEW.status = 'accepted' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
        CASE WHEN NEW.status = 'declined' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
        NULL,
        CAST(strftime('%s', 'now') AS INTEGER) * 1000
      )
      ON CONFLICT(event_id, player_id) DO UPDATE SET
        accepted_at = CASE
          WHEN NEW.status = 'accepted' THEN COALESCE(event_participation_history.accepted_at, excluded.updated_at)
          ELSE event_participation_history.accepted_at
        END,
        declined_at = CASE WHEN NEW.status = 'declined' THEN excluded.updated_at ELSE event_participation_history.declined_at END,
        updated_at = excluded.updated_at;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_event_participation_history_delete
    AFTER DELETE ON event_participants
    WHEN EXISTS (SELECT 1 FROM players p WHERE p.id = OLD.player_id)
     AND EXISTS (SELECT 1 FROM events e WHERE e.id = OLD.event_id)
    BEGIN
      INSERT INTO event_participation_history
        (event_id, player_id, accepted_at, declined_at, removed_at, updated_at)
      VALUES (
        OLD.event_id,
        OLD.player_id,
        CASE WHEN OLD.status = 'accepted' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
        CASE WHEN OLD.status = 'declined' THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 END,
        CAST(strftime('%s', 'now') AS INTEGER) * 1000,
        CAST(strftime('%s', 'now') AS INTEGER) * 1000
      )
      ON CONFLICT(event_id, player_id) DO UPDATE SET
        removed_at = excluded.updated_at,
        updated_at = excluded.updated_at;
    END;
  `);
}
registerMigration({
  version: 64,
  name: 'add event participation history',
  up: createEventParticipationHistory,
});

function scopeActiveDraftsPerEvent(): void {
  db.prepare('UPDATE drafts SET event_id = ? WHERE event_id IS NULL').run(BASE_EVENT_ID);
  db.exec(`
    DROP INDEX IF EXISTS idx_drafts_one_active_per_group;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_drafts_one_active_per_event
      ON drafts(group_id, event_id) WHERE status = 'active';
  `);
}
registerMigration({
  version: 65,
  name: 'scope active drafts per event',
  up: scopeActiveDraftsPerEvent,
});

function scopeMusicSessionsPerEvent(): void {
  const columns = db.prepare('PRAGMA table_info(music_sessions)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'event_id')) {
    db.exec('ALTER TABLE music_sessions ADD COLUMN event_id TEXT REFERENCES events(id) ON DELETE RESTRICT');
  }
  db.prepare('UPDATE music_sessions SET event_id = ? WHERE event_id IS NULL').run(BASE_EVENT_ID);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_music_sessions_event_status
      ON music_sessions(event_id, status, started_at);
    CREATE TRIGGER IF NOT EXISTS trg_music_sessions_event_group_insert
    BEFORE INSERT ON music_sessions
    WHEN NEW.event_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'music session event/group mismatch');
    END;
    CREATE TRIGGER IF NOT EXISTS trg_music_sessions_event_group_update
    BEFORE UPDATE OF event_id, group_id ON music_sessions
    WHEN NEW.event_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'music session event/group mismatch');
    END;
  `);
}
registerMigration({
  version: 66,
  name: 'scope music sessions per event',
  up: scopeMusicSessionsPerEvent,
});

function addEventIdentityToPushLog(): void {
  const columns = db.prepare('PRAGMA table_info(push_log)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'event_name_snapshot')) {
    db.exec('ALTER TABLE push_log ADD COLUMN event_name_snapshot TEXT');
  }
  if (!columns.some((column) => column.name === 'notification_type')) {
    db.exec('ALTER TABLE push_log ADD COLUMN notification_type TEXT');
  }
  if (!columns.some((column) => column.name === 'target_id')) {
    db.exec('ALTER TABLE push_log ADD COLUMN target_id TEXT');
  }
  db.prepare('UPDATE push_log SET event_id = ? WHERE event_id IS NULL').run(BASE_EVENT_ID);
  db.exec(`
    UPDATE push_log
    SET event_name_snapshot = COALESCE(
          event_name_snapshot,
          (SELECT e.name FROM events e WHERE e.id = push_log.event_id),
          'Allgemein'
        ),
        notification_type = COALESCE(notification_type, 'legacy'),
        target_id = COALESCE(target_id, topic_key, id);
    INSERT INTO push_mutes (group_id, player_id, event_id, muted_at)
    SELECT group_id, player_id, '${BASE_EVENT_ID}', MAX(muted_at)
    FROM push_mutes
    WHERE event_id IS NULL
    GROUP BY group_id, player_id
    ON CONFLICT(group_id, player_id, event_id) DO UPDATE SET
      muted_at = MAX(push_mutes.muted_at, excluded.muted_at);
    DELETE FROM push_mutes WHERE event_id IS NULL;
  `);
}
registerMigration({
  version: 67,
  name: 'add event identity to push notifications',
  up: addEventIdentityToPushLog,
});

function repairParticipationHistoryDeleteTrigger(): void {
  db.exec('DROP TRIGGER IF EXISTS trg_event_participation_history_delete');
  createEventParticipationHistory();
}
registerMigration({
  version: 68,
  name: 'repair participation history account deletion',
  up: repairParticipationHistoryDeleteTrigger,
});

registerMigration({
  version: 69,
  name: 'repair participation history event deletion',
  up: repairParticipationHistoryDeleteTrigger,
});

function enforceParticipantEventVisibility(): void {
  db.prepare(
    `UPDATE events
     SET visibility_scope = 'participants'
     WHERE id != ? AND visibility_scope != 'participants'`,
  ).run(OUTSIDE_EVENTS_ID);
}
registerMigration({
  version: 70,
  name: 'enforce participant event visibility',
  up: enforceParticipantEventVisibility,
});

// Before the permanent base event existed, several operational tables used
// NULL as the start group's implicit room. That room is no longer a valid
// runtime scope: legacy records must remain reachable through "Allgemein".
// Live tracking rows are merged (rather than merely updated) because SQLite
// permits duplicate composite keys when one key part is NULL.
//
// This covers the operational and arcade tables only. The competition and
// seating tables that could also hold a NULL event are backfilled by v72 —
// they were missed here, and their readers were tightened to strict equality
// in the same change, which is what made the omission unreachable data
// rather than merely untidy.
function backfillLegacyOperationalDataToBaseEvent(): void {
  // Some early v44 databases recorded the migration before these two tables
  // were included in it. Ensure the compatibility tables exist before v71
  // touches them; the helper is intentionally idempotent.
  createPushMuteTable();
  const updateSimpleScope = db.prepare(
    `UPDATE broadcasts SET event_id = ? WHERE group_id = ? AND event_id IS NULL`,
  );
  updateSimpleScope.run(BASE_EVENT_ID, DEFAULT_GROUP_ID);

  for (const table of [
    'info_entries',
    'push_log',
    'quiz_seen',
    'scribble_seen',
    'scribble_drawings',
    'scribble_drawing_reactions',
    'scribble_drawing_favorites',
    'arcade_results',
    'checklist_items',
    'checklist_tasks',
    'kiosk_tokens',
  ]) {
    db.prepare(`UPDATE ${table} SET event_id = ? WHERE group_id = ? AND event_id IS NULL`).run(
      BASE_EVENT_ID,
      DEFAULT_GROUP_ID,
    );
  }

  db.prepare(
    `INSERT OR IGNORE INTO checklist_materializations
       (group_id, event_id, player_id, materialized_at)
     SELECT group_id, ?, player_id, materialized_at
     FROM checklist_materializations
     WHERE group_id = ? AND event_id IS NULL`,
  ).run(BASE_EVENT_ID, DEFAULT_GROUP_ID);
  db.prepare(
    'DELETE FROM checklist_materializations WHERE group_id = ? AND event_id IS NULL',
  ).run(DEFAULT_GROUP_ID);

  db.prepare(
    `INSERT INTO tracking_live_contexts
       (player_id, group_id, event_id, last_seen, manual_note, activity_tracked)
     SELECT player_id, group_id, ?, last_seen, manual_note, activity_tracked
     FROM tracking_live_contexts
     WHERE group_id = ? AND event_id IS NULL
     ON CONFLICT(player_id, group_id, event_id) DO UPDATE SET
       last_seen = MAX(tracking_live_contexts.last_seen, excluded.last_seen),
       manual_note = COALESCE(excluded.manual_note, tracking_live_contexts.manual_note),
       activity_tracked = MAX(tracking_live_contexts.activity_tracked, excluded.activity_tracked)`,
  ).run(BASE_EVENT_ID, DEFAULT_GROUP_ID);
  db.prepare('DELETE FROM tracking_live_contexts WHERE group_id = ? AND event_id IS NULL').run(DEFAULT_GROUP_ID);

  db.prepare(
    `INSERT INTO tracking_live_games
       (player_id, group_id, event_id, game_id, since, is_foreground)
     SELECT player_id, group_id, ?, game_id, since, is_foreground
     FROM tracking_live_games
     WHERE group_id = ? AND event_id IS NULL
     ON CONFLICT(player_id, group_id, event_id, game_id) DO UPDATE SET
       since = MIN(tracking_live_games.since, excluded.since),
       is_foreground = MAX(tracking_live_games.is_foreground, excluded.is_foreground)`,
  ).run(BASE_EVENT_ID, DEFAULT_GROUP_ID);
  db.prepare('DELETE FROM tracking_live_games WHERE group_id = ? AND event_id IS NULL').run(DEFAULT_GROUP_ID);

  db.prepare(
    `INSERT INTO push_mutes (group_id, player_id, event_id, muted_at)
     SELECT group_id, player_id, ?, muted_at
     FROM push_mutes
     WHERE group_id = ? AND event_id IS NULL
     ON CONFLICT(group_id, player_id, event_id) DO UPDATE SET
       muted_at = MAX(push_mutes.muted_at, excluded.muted_at)`,
  ).run(BASE_EVENT_ID, DEFAULT_GROUP_ID);
  db.prepare('DELETE FROM push_mutes WHERE group_id = ? AND event_id IS NULL').run(DEFAULT_GROUP_ID);
}
registerMigration({
  version: 71,
  name: 'backfill legacy operational data to base event',
  up: backfillLegacyOperationalDataToBaseEvent,
});

// v71 backfilled the operational tables but left the competition and seating
// ones behind, even though they carry the same nullable event_id and the same
// legacy NULL rows: before this PR, POST /api/votes/start stored NULL whenever
// no event was tracking. Their readers were tightened to strict equality at
// the same time (`JOIN events` + `vr.event_id = ?` in routes/votes.ts), so
// those rows stopped being reachable through any route at all — a closed vote
// round that still exists in the database but no history endpoint can return.
//
// seating_layouts and seat_neighbors *do* carry partial unique indexes on
// (group_id, event_id, ...) — see idx_seating_layouts_group_event and
// idx_seat_neighbors_group_event above — so this UPDATE could in principle
// collide with an existing base-event row. It cannot here: the base event is
// created by v63, and v63..v72 all land in the same release, so every
// migration runs in one uninterrupted sequence with no application write in
// between. A legacy database therefore holds NULL rows or base-event rows,
// never both. A future backfill of these tables must re-establish that
// argument rather than assume it.
function backfillLegacyCompetitionDataToBaseEvent(): void {
  for (const table of ['vote_rounds', 'votes', 'seating_layouts', 'seat_neighbors', 'game_pings']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'event_id')) continue;
    if (!columns.some((column) => column.name === 'group_id')) continue;
    db.prepare(`UPDATE ${table} SET event_id = ? WHERE group_id = ? AND event_id IS NULL`).run(
      BASE_EVENT_ID,
      DEFAULT_GROUP_ID,
    );
  }
}
registerMigration({
  version: 72,
  name: 'backfill legacy competition and seating data to base event',
  up: backfillLegacyCompetitionDataToBaseEvent,
});

// agent_diagnostics.process_names is documented (see its CREATE TABLE comment
// above) as never holding more than the process names currently configured
// for the player's active group(s) — but that guarantee only took effect once
// routes/agent.ts started filtering every report against that allow-list
// before storing it. Rows written by an older agent/server pairing, before
// that filter existed, can still carry raw OS process names (svchost.exe,
// lsass.exe, csrss.exe, ...) picked up by an unfiltered full process scan.
// Re-filter every stored row against each player's current allow-list once so
// the admin diagnostics view stops surfacing them; a player's own PC never
// re-sends a cleared name unless it is actually a configured game process.
function refilterLegacyAgentDiagnostics(): void {
  const rows = db.prepare('SELECT player_id, process_names FROM agent_diagnostics').all() as Array<{
    player_id: string;
    process_names: string;
  }>;
  if (rows.length === 0) return;

  // Mirrors groups.ts's activePlayerGroupIds() inline: db.ts cannot import
  // from groups.ts (which itself imports db.ts) without a circular module
  // dependency, and every other migration in this file already talks to the
  // database directly rather than through domain-module helpers.
  const activeGroupIds = db.prepare(
    `SELECT gm.group_id AS id FROM group_memberships gm
     JOIN groups g ON g.id = gm.group_id AND g.archived_at IS NULL
     WHERE gm.player_id = ? AND gm.status = 'active'`,
  );
  const allowedNamesForGroups = db.prepare(
    `SELECT DISTINCT process_name FROM game_process_names WHERE group_id IN (SELECT value FROM json_each(?))`,
  );
  const update = db.prepare('UPDATE agent_diagnostics SET process_names = ? WHERE player_id = ?');

  for (const row of rows) {
    let stored: unknown;
    try {
      stored = JSON.parse(row.process_names);
    } catch {
      stored = [];
    }
    if (!Array.isArray(stored)) stored = [];

    const groupIds = (activeGroupIds.all(row.player_id) as Array<{ id: string }>).map((r) => r.id);
    const allowed = new Set(
      (allowedNamesForGroups.all(JSON.stringify(groupIds.length > 0 ? groupIds : [DEFAULT_GROUP_ID])) as Array<{
        process_name: string;
      }>).map((r) => r.process_name),
    );
    const filtered = (stored as unknown[]).filter((name): name is string => typeof name === 'string' && allowed.has(name));

    // String comparison (rather than just a length check) also normalizes a
    // row whose JSON failed to parse above back to a valid empty array,
    // instead of leaving unreadable content behind.
    const normalized = JSON.stringify(filtered);
    if (normalized !== row.process_names) update.run(normalized, row.player_id);
  }
}
registerMigration({
  version: 73,
  name: 'refilter legacy agent diagnostics process names',
  up: refilterLegacyAgentDiagnostics,
});

// In-app feedback (docs/KONZEPT-FEATURE-NUTZUNGSANALYSE.md, Baustein B): a
// short message plus the view it was sent from, captured automatically so
// admins can see which screen prompted it without the sender typing it out.
// Freeform message is fine here (unlike telemetry) since the player wrote it
// deliberately; device is only a responsive-layout bucket, never a raw
// user agent.
function addFeedbackEntriesTable(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback_entries (
      id         TEXT PRIMARY KEY,
      group_id   TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id  TEXT REFERENCES players(id) ON DELETE CASCADE,
      view       TEXT NOT NULL,
      sentiment  TEXT CHECK (sentiment IN ('positive', 'negative', 'problem', 'idea')),
      message    TEXT NOT NULL,
      device     TEXT NOT NULL CHECK (device IN ('mobile', 'tablet', 'desktop')),
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_entries_group ON feedback_entries(group_id, created_at);
  `);
}
registerMigration({ version: 74, name: 'add feedback entries', up: addFeedbackEntriesTable });

// The core tour grew from 3 steps to one per bottom-nav destination plus
// every area under "Mehr" (see buildSteps() in public/js/onboarding.js), so
// the highest step index a player can persist grew from 9 to 11. Migration
// history is immutable (see repairInviteAuditForeignKeys above), so the
// original CHECK from migration 62 is widened here via the standard SQLite
// rebuild-and-rename technique instead of editing that migration.
function widenOnboardingCoreStepBound(): void {
  db.exec(`
    ALTER TABLE player_onboarding RENAME TO player_onboarding_migration_75;
    CREATE TABLE player_onboarding (
      player_id                 TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      version                   INTEGER NOT NULL DEFAULT 1,
      status                    TEXT NOT NULL DEFAULT 'completed'
                                CHECK (status IN ('pending', 'active', 'completed', 'skipped')),
      last_core_step            INTEGER NOT NULL DEFAULT 9 CHECK (last_core_step BETWEEN 0 AND 11),
      rating_status             TEXT NOT NULL DEFAULT 'completed'
                                CHECK (rating_status IN ('pending', 'active', 'completed', 'deferred')),
      rating_candidate_ids_json TEXT NOT NULL DEFAULT '[]',
      seen_views_json           TEXT NOT NULL DEFAULT '[]',
      completed_at              INTEGER,
      updated_at                INTEGER NOT NULL
    );
    INSERT INTO player_onboarding
      (player_id, version, status, last_core_step, rating_status, rating_candidate_ids_json, seen_views_json, completed_at, updated_at)
    SELECT player_id, version, status, last_core_step, rating_status, rating_candidate_ids_json, seen_views_json, completed_at, updated_at
    FROM player_onboarding_migration_75;
    DROP TABLE player_onboarding_migration_75;
    CREATE INDEX IF NOT EXISTS idx_player_onboarding_status ON player_onboarding(status, rating_status);
  `);
}
registerMigration({
  version: 75,
  name: 'widen onboarding core step bound',
  up: widenOnboardingCoreStepBound,
});

// Marking a position paid used to be creator/admin-only, tracked nowhere.
// Now every group member who can also pay may mark it, so the Bezahlt-Marke
// tooltip can name who actually did it - paid_by/paid_at are set alongside
// `paid` and cleared together with it when unmarked.
function migrateFoodOrderItemPaidByColumns(): void {
  const columns = db.prepare('PRAGMA table_info(food_order_items)').all() as Array<{ name: string }>;
  const has = (name: string) => columns.some((c) => c.name === name);
  if (!has('paid_by')) db.exec('ALTER TABLE food_order_items ADD COLUMN paid_by TEXT REFERENCES players(id) ON DELETE SET NULL');
  if (!has('paid_at')) db.exec('ALTER TABLE food_order_items ADD COLUMN paid_at INTEGER');
}
registerMigration({
  version: 76,
  name: 'add food order item paid_by/paid_at columns',
  up: migrateFoodOrderItemPaidByColumns,
});

// Hourly food-order payment reminders need deduplication that survives both
// server restarts and the intentionally bounded push history. One row per
// player/event is enough; it is overwritten after every successful reminder.
function addFoodOrderPaymentReminderState(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS food_order_payment_reminders (
      group_id    TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      last_sent_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, event_id, player_id)
    );
  `);
}
registerMigration({
  version: 77,
  name: 'add food order payment reminder state',
  up: addFoodOrderPaymentReminderState,
});

// The admin onboarding tour now includes the event filter inside the
// admin-only analytics area. Its highest persisted step index therefore grew
// from 11 to 12. Migration history is immutable, so widen the existing CHECK
// through another SQLite rebuild instead of editing migration 75.
function widenOnboardingCoreStepBoundAgain(): void {
  db.exec(`
    ALTER TABLE player_onboarding RENAME TO player_onboarding_migration_78;
    CREATE TABLE player_onboarding (
      player_id                 TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      version                   INTEGER NOT NULL DEFAULT 1,
      status                    TEXT NOT NULL DEFAULT 'completed'
                                CHECK (status IN ('pending', 'active', 'completed', 'skipped')),
      last_core_step            INTEGER NOT NULL DEFAULT 9 CHECK (last_core_step BETWEEN 0 AND 12),
      rating_status             TEXT NOT NULL DEFAULT 'completed'
                                CHECK (rating_status IN ('pending', 'active', 'completed', 'deferred')),
      rating_candidate_ids_json TEXT NOT NULL DEFAULT '[]',
      seen_views_json           TEXT NOT NULL DEFAULT '[]',
      completed_at              INTEGER,
      updated_at                INTEGER NOT NULL
    );
    INSERT INTO player_onboarding
      (player_id, version, status, last_core_step, rating_status, rating_candidate_ids_json, seen_views_json, completed_at, updated_at)
    SELECT player_id, version, status, last_core_step, rating_status, rating_candidate_ids_json, seen_views_json, completed_at, updated_at
    FROM player_onboarding_migration_78;
    DROP TABLE player_onboarding_migration_78;
    CREATE INDEX IF NOT EXISTS idx_player_onboarding_status ON player_onboarding(status, rating_status);
  `);
}
registerMigration({
  version: 78,
  name: 'widen onboarding core step bound for event selection',
  up: widenOnboardingCoreStepBoundAgain,
});

// Events can collect one fixed contribution per accepted participant. The
// creator is persisted explicitly because creator-only payment corrections
// cannot be inferred safely for historical events; those rows intentionally
// keep created_by NULL. Existing participants start unpaid.
function addEventPaymentColumns(): void {
  const eventColumns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  const hasEventColumn = (name: string) => eventColumns.some((column) => column.name === name);
  if (!hasEventColumn('cost_cents')) {
    db.exec('ALTER TABLE events ADD COLUMN cost_cents INTEGER CHECK (cost_cents IS NULL OR cost_cents > 0)');
  }
  if (!hasEventColumn('paypal_link')) db.exec('ALTER TABLE events ADD COLUMN paypal_link TEXT');
  if (!hasEventColumn('created_by')) {
    db.exec('ALTER TABLE events ADD COLUMN created_by TEXT REFERENCES players(id) ON DELETE SET NULL');
  }

  const participantColumns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (!participantColumns.some((column) => column.name === 'paid')) {
    db.exec('ALTER TABLE event_participants ADD COLUMN paid INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1))');
  }
}
registerMigration({
  version: 79,
  name: 'add event costs and participant payment state',
  up: addEventPaymentColumns,
});

// Event contributions use the same durable two-hour reminder policy as food
// orders. One row per participant/event is enough to survive restarts and
// bounded push-log cleanup without sending too often.
function addEventPaymentReminderState(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_payment_reminders (
      group_id     TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      last_sent_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, event_id, player_id)
    );
  `);
}
registerMigration({
  version: 80,
  name: 'add event payment reminder state',
  up: addEventPaymentReminderState,
});

// Payment provenance mirrors food-order confirmations, while an optional
// due timestamp lets organizers defer reminders until the contribution is
// actually due. Legacy paid rows stay valid with unknown confirmer/time.
function addEventPaymentAuditAndDueDate(): void {
  const eventColumns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  if (!eventColumns.some((column) => column.name === 'payment_due_at')) {
    db.exec('ALTER TABLE events ADD COLUMN payment_due_at INTEGER');
  }
  const participantColumns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (!participantColumns.some((column) => column.name === 'paid_by')) {
    db.exec('ALTER TABLE event_participants ADD COLUMN paid_by TEXT REFERENCES players(id) ON DELETE SET NULL');
  }
  if (!participantColumns.some((column) => column.name === 'paid_at')) {
    db.exec('ALTER TABLE event_participants ADD COLUMN paid_at INTEGER');
  }
}
registerMigration({
  version: 81,
  name: 'add event payment audit and due date',
  up: addEventPaymentAuditAndDueDate,
});

// The accommodation invoice is separate from the fixed contribution each
// accepted participant is asked to pay. Snapshotting that contribution when
// it is confirmed keeps the final balance correct if the organizer adjusts
// the contribution for people who pay later.
function addEventAccommodationAccounting(): void {
  const eventColumns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  if (!eventColumns.some((column) => column.name === 'accommodation_cost_cents')) {
    db.exec(
      'ALTER TABLE events ADD COLUMN accommodation_cost_cents INTEGER CHECK (accommodation_cost_cents IS NULL OR accommodation_cost_cents > 0)',
    );
  }
  const participantColumns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (!participantColumns.some((column) => column.name === 'paid_amount_cents')) {
    db.exec(
      'ALTER TABLE event_participants ADD COLUMN paid_amount_cents INTEGER CHECK (paid_amount_cents IS NULL OR paid_amount_cents > 0)',
    );
    // Existing paid markers predate amount snapshots. The contribution may
    // have changed since payment, so using today's event price would invent
    // accounting data. NULL keeps that uncertainty visible in the summary.
  }
}
registerMigration({
  version: 82,
  name: 'add event accommodation accounting',
  up: addEventAccommodationAccounting,
});

// Integrated event date poll (docs/plans/event-date-poll-concept.md): an event
// with internal draft status can exist before a fixed date is known, and the
// poll that later fixes it — and can fix it again on a later
// reschedule — lives inside the same event/participant tables rather than a
// separate object that gets "converted" into an event.
//
// events.starts_at drops its NOT NULL constraint (only for draft events —
// enforced by the new CHECK below, not by application code alone) and gains
// schedule_revision. SQLite cannot relax a column's NOT NULL or add a CHECK
// via ALTER TABLE, so the table is rebuilt: stage the old rows in a plain
// table, drop `events`, CREATE TABLE `events` fresh with the final schema,
// copy the staged rows back in, drop the staging table. Two things this
// deliberately does NOT do, both tried and rejected while building this
// migration:
//  - `ALTER TABLE events RENAME TO ...` anywhere in the sequence: SQLite's
//    rename implementation rewrites the body of every OTHER trigger/view that
//    references the renamed table by name (verified empirically — it
//    silently retargets e.g. trg_arcade_results_event_group_insert's `SELECT
//    ... FROM events` to the new name), which would either permanently break
//    that trigger (if the temp name is later dropped) or crash the rename
//    itself with "no such table" (if the target name doesn't exist yet at
//    the instant SQLite recompiles that unrelated trigger body mid-rename).
//    Staging into a plain table and using CREATE TABLE for the final `events`
//    never renames anything, so no other schema object is ever touched.
//  - Leaving foreign_keys=ON during the drop: `events` is the parent side of
//    many ON DELETE CASCADE foreign keys (event_participants among them), and
//    dropping a table with foreign_keys=ON fires those cascades immediately,
//    deleting the very rows this rebuild must preserve. Marking this
//    migration disableForeignKeysForRebuild (see the Migration type above)
//    runs it with foreign_keys off and a post-check instead.
function addEventDatePolls(): void {
  const eventColumns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  if (!eventColumns.some((column) => column.name === 'schedule_revision')) {
    db.exec(`
      CREATE TABLE events_staging_83 AS SELECT * FROM events;
      DROP TABLE events;
      CREATE TABLE events (
        id                       TEXT PRIMARY KEY,
        name                     TEXT NOT NULL,
        starts_at                INTEGER,
        ends_at                  INTEGER,
        location                 TEXT,
        description              TEXT,
        cost_cents               INTEGER CHECK (cost_cents IS NULL OR cost_cents > 0),
        accommodation_cost_cents INTEGER CHECK (accommodation_cost_cents IS NULL OR accommodation_cost_cents > 0),
        paypal_link              TEXT,
        payment_due_at           INTEGER,
        created_by               TEXT REFERENCES players(id) ON DELETE SET NULL,
        tracking_enabled         INTEGER NOT NULL DEFAULT 0,
        ended_at                 INTEGER,
        is_test                  INTEGER NOT NULL DEFAULT 0,
        group_id                 TEXT REFERENCES groups(id) ON DELETE RESTRICT,
        status                   TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'cancelled', 'ended')),
        visibility_scope         TEXT NOT NULL DEFAULT 'participants' CHECK (visibility_scope IN ('group', 'participants', 'public')),
        -- Bumped by exactly one every time a date poll round is scheduled
        -- (including the very first one, 0 -> 1). A participant's accepted/
        -- declined roster row is only current when its own
        -- confirmed_schedule_revision matches this value — see
        -- eventParticipation.ts's ACCEPTED_EVENT_PARTICIPANT_SQL.
        schedule_revision        INTEGER NOT NULL DEFAULT 0,
        CHECK (status = 'draft' OR starts_at IS NOT NULL)
      );
      INSERT INTO events
        (id, name, starts_at, ends_at, location, description, cost_cents, accommodation_cost_cents,
         paypal_link, payment_due_at, created_by, tracking_enabled, ended_at, is_test, group_id, status,
         visibility_scope, schedule_revision)
      SELECT id, name, starts_at, ends_at, location, description, cost_cents, accommodation_cost_cents,
             paypal_link, payment_due_at, created_by, tracking_enabled, ended_at, is_test, group_id, status,
             visibility_scope,
             -- Every existing row has a fixed starts_at (the column was NOT
             -- NULL until this migration), so this always lands on 1.
             CASE WHEN starts_at IS NOT NULL THEN 1 ELSE 0 END
      FROM events_staging_83;
      DROP TABLE events_staging_83;
      CREATE INDEX IF NOT EXISTS idx_events_group_start ON events(group_id, starts_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_events_group_pk ON events(group_id, id);
    `);
  }

  const participantColumns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (!participantColumns.some((column) => column.name === 'confirmed_schedule_revision')) {
    // NULL means "never confirmed for any revision" (still-open invitation).
    // Existing accepted/declined rows predate the poll entirely, so they are
    // backfilled against revision 1 — the same revision addEventDatePolls()
    // above just gave every existing (necessarily dated) event.
    db.exec('ALTER TABLE event_participants ADD COLUMN confirmed_schedule_revision INTEGER');
    db.exec(`UPDATE event_participants SET confirmed_schedule_revision = 1 WHERE status IN ('accepted', 'declined')`);
  }

  db.exec(`
    -- Defense in depth for the many call sites (application code and tests
    -- alike) that write status = 'accepted' directly without threading the
    -- event's current schedule_revision through explicitly. events.ts's
    -- respondToEventInvitation/setParticipants and eventContext.ts's
    -- acceptEventParticipation already set confirmed_schedule_revision
    -- themselves — these triggers only fill the gap (WHEN ... IS NULL) when
    -- something else didn't, using "the event's current revision" as the
    -- one sensible default for a plain accept. They never override an
    -- explicitly provided value, so they cannot interfere with a
    -- reconfirmation write's deliberate revision bump.
    CREATE TRIGGER IF NOT EXISTS trg_event_participants_confirm_revision_insert
    AFTER INSERT ON event_participants
    WHEN NEW.status = 'accepted' AND NEW.confirmed_schedule_revision IS NULL
    BEGIN
      UPDATE event_participants
      SET confirmed_schedule_revision = (SELECT schedule_revision FROM events WHERE id = NEW.event_id)
      WHERE event_id = NEW.event_id AND player_id = NEW.player_id;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_event_participants_confirm_revision_update
    AFTER UPDATE OF status ON event_participants
    WHEN NEW.status = 'accepted' AND NEW.confirmed_schedule_revision IS NULL
    BEGIN
      UPDATE event_participants
      SET confirmed_schedule_revision = (SELECT schedule_revision FROM events WHERE id = NEW.event_id)
      WHERE event_id = NEW.event_id AND player_id = NEW.player_id;
    END;

    CREATE TABLE IF NOT EXISTS event_date_polls (
      id                 TEXT PRIMARY KEY,
      event_id           TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      round_number       INTEGER NOT NULL,
      note               TEXT,
      created_by         TEXT REFERENCES players(id) ON DELETE SET NULL,
      response_due_at    INTEGER NOT NULL,
      status             TEXT NOT NULL DEFAULT 'open'
                          CHECK (status IN ('open', 'closed', 'scheduled', 'superseded', 'cancelled')),
      -- Intentionally a plain FK to event_date_poll_options(id), not a
      -- composite (poll_id, id) one: that would need a circular forward
      -- reference between this table and event_date_poll_options (defined
      -- below, itself referencing event_date_polls). "Belongs to this same
      -- round" is instead checked transactionally by the poll result writer.
      selected_option_id TEXT REFERENCES event_date_poll_options(id) ON DELETE SET NULL,
      created_at         INTEGER NOT NULL,
      updated_at         INTEGER NOT NULL,
      UNIQUE (event_id, round_number)
    );
    -- At most one undecided (open or closed-but-not-yet-scheduled) round per
    -- event, and at most one scheduled round per event.
    CREATE UNIQUE INDEX IF NOT EXISTS idx_event_date_polls_undecided
      ON event_date_polls(event_id) WHERE status IN ('open', 'closed');
    CREATE UNIQUE INDEX IF NOT EXISTS idx_event_date_polls_scheduled
      ON event_date_polls(event_id) WHERE status = 'scheduled';
    CREATE INDEX IF NOT EXISTS idx_event_date_polls_event ON event_date_polls(event_id, round_number);

    CREATE TABLE IF NOT EXISTS event_date_poll_options (
      id         TEXT PRIMARY KEY,
      poll_id    TEXT NOT NULL REFERENCES event_date_polls(id) ON DELETE CASCADE,
      starts_on  TEXT NOT NULL, -- ISO calendar date (YYYY-MM-DD), no time zone of its own
      ends_on    TEXT NOT NULL,
      position   INTEGER NOT NULL,
      -- (poll_id, id) backs the composite FKs from event_date_poll_responses
      -- below, guaranteeing a response's option actually belongs to its round.
      UNIQUE (poll_id, id),
      UNIQUE (poll_id, starts_on, ends_on)
    );
    CREATE INDEX IF NOT EXISTS idx_event_date_poll_options_poll ON event_date_poll_options(poll_id, position);

    CREATE TABLE IF NOT EXISTS event_date_poll_invitees (
      poll_id                   TEXT NOT NULL REFERENCES event_date_polls(id) ON DELETE CASCADE,
      player_id                 TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      invited_at                INTEGER NOT NULL,
      last_reminder_at          INTEGER, -- last automatic OR manual reminder; manual sends use a 24h cooldown
      automatic_reminder_stage  INTEGER NOT NULL DEFAULT 0, -- 0 = none sent yet, 1 = 48h-before sent, 2 = 2h-before sent
      automatic_reminder_due_at INTEGER, -- next scheduled automatic reminder; cleared on any close/schedule/cancel
      PRIMARY KEY (poll_id, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_event_date_poll_invitees_due
      ON event_date_poll_invitees(automatic_reminder_due_at) WHERE automatic_reminder_due_at IS NOT NULL;

    CREATE TABLE IF NOT EXISTS event_date_poll_responses (
      poll_id    TEXT NOT NULL,
      option_id  TEXT NOT NULL,
      player_id  TEXT NOT NULL,
      response   TEXT NOT NULL CHECK (response IN ('can', 'if_needed', 'cannot')),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (poll_id, option_id, player_id),
      -- The option must belong to this same round...
      FOREIGN KEY (poll_id, option_id) REFERENCES event_date_poll_options(poll_id, id) ON DELETE CASCADE,
      -- ...and the person must actually be invited to this same round ("Offen"
      -- is the absence of a row here, never a stored value).
      FOREIGN KEY (poll_id, player_id) REFERENCES event_date_poll_invitees(poll_id, player_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_event_date_poll_responses_option ON event_date_poll_responses(option_id);
  `);
}
registerMigration({
  version: 83,
  name: 'add event date polls',
  up: addEventDatePolls,
  disableForeignKeysForRebuild: true,
});

// Generalize the date-poll foundation without throwing away any round,
// response, reminder or audit history created by migration 83. The historical
// table names deliberately remain an implementation detail; callers use the
// generic /polls API from this migration onward.
function generalizeEventPolls(): void {
  const participantColumns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (participantColumns.some((column) => column.name === 'confirmed_schedule_revision')) {
    const participantTriggers = db
      .prepare(
        `SELECT sql FROM sqlite_master
         WHERE type = 'trigger' AND tbl_name = 'event_participants' AND sql IS NOT NULL`,
      )
      .all() as Array<{ sql: string }>;
    db.exec(`
      CREATE TABLE event_participants_staging_84 AS SELECT * FROM event_participants;
      DROP TABLE event_participants;
      CREATE TABLE event_participants (
        event_id                     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        player_id                    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        status                       TEXT NOT NULL DEFAULT 'accepted'
                                     CHECK (status IN ('invited', 'accepted', 'declined')),
        paid                         INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1)),
        paid_by                      TEXT REFERENCES players(id) ON DELETE SET NULL,
        paid_at                      INTEGER,
        paid_amount_cents            INTEGER CHECK (paid_amount_cents IS NULL OR paid_amount_cents > 0),
        confirmed_schedule_revision INTEGER,
        PRIMARY KEY (event_id, player_id)
      );
      INSERT INTO event_participants
        (event_id, player_id, status, paid, paid_by, paid_at, paid_amount_cents, confirmed_schedule_revision)
      SELECT event_id, player_id, status, paid, paid_by, paid_at, paid_amount_cents, confirmed_schedule_revision
      FROM event_participants_staging_84;
      DROP TABLE event_participants_staging_84;
    `);
    for (const trigger of participantTriggers) db.exec(trigger.sql);
  }

  const pollColumns = db.prepare('PRAGMA table_info(event_date_polls)').all() as Array<{ name: string }>;
  if (!pollColumns.some((column) => column.name === 'topic')) {
    db.exec(`
      ALTER TABLE event_date_polls ADD COLUMN topic TEXT NOT NULL DEFAULT 'date_range'
        CHECK (topic IN ('date_range', 'location', 'duration', 'budget', 'custom'));
      ALTER TABLE event_date_polls ADD COLUMN decision_key TEXT NOT NULL DEFAULT 'date';
      ALTER TABLE event_date_polls ADD COLUMN title TEXT NOT NULL DEFAULT 'Termin / Zeitraum';
      ALTER TABLE event_date_polls ADD COLUMN response_mode TEXT NOT NULL DEFAULT 'feasibility'
        CHECK (response_mode IN ('feasibility', 'single_choice', 'multiple_choice'));
      ALTER TABLE event_date_polls ADD COLUMN decision_note TEXT;
      DROP INDEX IF EXISTS idx_event_date_polls_undecided;
      DROP INDEX IF EXISTS idx_event_date_polls_scheduled;
      CREATE UNIQUE INDEX idx_event_polls_undecided
        ON event_date_polls(event_id, decision_key) WHERE status IN ('open', 'closed');
      CREATE UNIQUE INDEX idx_event_polls_decided
        ON event_date_polls(event_id, decision_key) WHERE status = 'scheduled';

      ALTER TABLE event_date_poll_options ADD COLUMN label TEXT;
      ALTER TABLE event_date_poll_options ADD COLUMN description TEXT;
      ALTER TABLE event_date_poll_options ADD COLUMN payload_json TEXT NOT NULL DEFAULT '{}';
      UPDATE event_date_poll_options
      SET label = CASE WHEN starts_on = ends_on THEN starts_on ELSE starts_on || ' – ' || ends_on END,
          payload_json = json_object('startsOn', starts_on, 'endsOn', ends_on)
      WHERE label IS NULL;

      CREATE TABLE event_poll_selected_options (
        poll_id   TEXT NOT NULL REFERENCES event_date_polls(id) ON DELETE CASCADE,
        option_id TEXT NOT NULL,
        position  INTEGER NOT NULL,
        PRIMARY KEY (poll_id, option_id),
        FOREIGN KEY (poll_id, option_id) REFERENCES event_date_poll_options(poll_id, id) ON DELETE CASCADE
      );
      INSERT OR IGNORE INTO event_poll_selected_options (poll_id, option_id, position)
      SELECT id, selected_option_id, 0 FROM event_date_polls WHERE selected_option_id IS NOT NULL;
    `);
  }
}
registerMigration({
  version: 84,
  name: 'generalize event polls',
  up: generalizeEventPolls,
  disableForeignKeysForRebuild: true,
});

// Keep general polls independent from event attendance. Migration 84 briefly
// introduced an "interested" roster state while the feature branch was under
// review; convert those rows back to ordinary pending invitations and restore
// the established three-state participation contract. The additional poll
// column belongs here as the first schema needed by the revised generic UI.
function separateEventPollsFromParticipation(): void {
  const participantTriggers = db
    .prepare(
      `SELECT sql FROM sqlite_master
       WHERE type = 'trigger' AND tbl_name = 'event_participants' AND sql IS NOT NULL`,
    )
    .all() as Array<{ sql: string }>;
  db.exec(`
    CREATE TABLE event_participants_staging_85 AS SELECT * FROM event_participants;
    DROP TABLE event_participants;
    CREATE TABLE event_participants (
      event_id                     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id                    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      status                       TEXT NOT NULL DEFAULT 'accepted'
                                   CHECK (status IN ('invited', 'accepted', 'declined')),
      paid                         INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0, 1)),
      paid_by                      TEXT REFERENCES players(id) ON DELETE SET NULL,
      paid_at                      INTEGER,
      paid_amount_cents            INTEGER CHECK (paid_amount_cents IS NULL OR paid_amount_cents > 0),
      confirmed_schedule_revision INTEGER,
      PRIMARY KEY (event_id, player_id)
    );
    INSERT INTO event_participants
      (event_id, player_id, status, paid, paid_by, paid_at, paid_amount_cents, confirmed_schedule_revision)
    SELECT event_id, player_id, CASE WHEN status = 'interested' THEN 'invited' ELSE status END,
           paid, paid_by, paid_at, paid_amount_cents, confirmed_schedule_revision
    FROM event_participants_staging_85;
    DROP TABLE event_participants_staging_85;
  `);
  for (const trigger of participantTriggers) db.exec(trigger.sql);

  const pollColumns = db.prepare('PRAGMA table_info(event_date_polls)').all() as Array<{ name: string }>;
  if (!pollColumns.some((column) => column.name === 'max_selections')) {
    db.exec(`
      ALTER TABLE event_date_polls ADD COLUMN max_selections INTEGER
        CHECK (max_selections IS NULL OR max_selections >= 1);
    `);
  }

  const pollTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'event_date_polls'")
    .get() as { sql: string };
  if (/UNIQUE\s*\(event_id,\s*round_number\)/i.test(pollTable.sql)) {
    db.exec(`
      CREATE TABLE event_date_polls_rebuilt_85 (
        id                 TEXT PRIMARY KEY,
        event_id           TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        round_number       INTEGER NOT NULL,
        note               TEXT,
        created_by         TEXT REFERENCES players(id) ON DELETE SET NULL,
        response_due_at    INTEGER NOT NULL,
        status             TEXT NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'closed', 'scheduled', 'superseded', 'cancelled')),
        selected_option_id TEXT REFERENCES event_date_poll_options(id) ON DELETE SET NULL,
        created_at         INTEGER NOT NULL,
        updated_at         INTEGER NOT NULL,
        topic              TEXT NOT NULL DEFAULT 'custom'
                            CHECK (topic IN ('date_range', 'location', 'duration', 'budget', 'custom')),
        decision_key       TEXT NOT NULL,
        title              TEXT NOT NULL,
        response_mode      TEXT NOT NULL DEFAULT 'feasibility'
                            CHECK (response_mode IN ('feasibility', 'single_choice', 'multiple_choice')),
        decision_note      TEXT,
        max_selections     INTEGER CHECK (max_selections IS NULL OR max_selections >= 1),
        UNIQUE (event_id, decision_key, round_number)
      );
      INSERT INTO event_date_polls_rebuilt_85
        (id, event_id, round_number, note, created_by, response_due_at, status, selected_option_id,
         created_at, updated_at, topic, decision_key, title, response_mode, decision_note, max_selections)
      SELECT id, event_id, round_number, note, created_by, response_due_at, status, selected_option_id,
             created_at, updated_at, topic, decision_key, title, response_mode, decision_note, max_selections
      FROM event_date_polls;
      DROP TABLE event_date_polls;
      ALTER TABLE event_date_polls_rebuilt_85 RENAME TO event_date_polls;
      CREATE UNIQUE INDEX idx_event_polls_undecided
        ON event_date_polls(event_id, decision_key) WHERE status IN ('open', 'closed');
      CREATE UNIQUE INDEX idx_event_polls_decided
        ON event_date_polls(event_id, decision_key) WHERE status = 'scheduled';
      CREATE INDEX idx_event_date_polls_event
        ON event_date_polls(event_id, decision_key, round_number);
    `);
  }
}
registerMigration({
  version: 85,
  name: 'separate event polls from participation',
  up: separateEventPollsFromParticipation,
  disableForeignKeysForRebuild: true,
});

// Add the generic 1-5 option rating without discarding any existing poll,
// response or round history. SQLite cannot extend CHECK constraints in place,
// so both affected tables are rebuilt transactionally.
function addEventPollRatingMode(): void {
  const pollTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'event_date_polls'")
    .get() as { sql: string };
  if (!pollTable.sql.includes('rating_1_5')) {
    db.exec(`
      CREATE TABLE event_date_polls_rebuilt_86 (
        id                 TEXT PRIMARY KEY,
        event_id           TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        round_number       INTEGER NOT NULL,
        note               TEXT,
        created_by         TEXT REFERENCES players(id) ON DELETE SET NULL,
        response_due_at    INTEGER NOT NULL,
        status             TEXT NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'closed', 'scheduled', 'superseded', 'cancelled')),
        selected_option_id TEXT REFERENCES event_date_poll_options(id) ON DELETE SET NULL,
        created_at         INTEGER NOT NULL,
        updated_at         INTEGER NOT NULL,
        topic              TEXT NOT NULL DEFAULT 'custom'
                            CHECK (topic IN ('date_range', 'location', 'duration', 'budget', 'custom')),
        decision_key       TEXT NOT NULL,
        title              TEXT NOT NULL,
        response_mode      TEXT NOT NULL DEFAULT 'feasibility'
                            CHECK (response_mode IN ('feasibility', 'single_choice', 'multiple_choice', 'rating_1_5')),
        decision_note      TEXT,
        max_selections     INTEGER CHECK (max_selections IS NULL OR max_selections >= 1),
        UNIQUE (event_id, decision_key, round_number)
      );
      INSERT INTO event_date_polls_rebuilt_86
        (id, event_id, round_number, note, created_by, response_due_at, status, selected_option_id,
         created_at, updated_at, topic, decision_key, title, response_mode, decision_note, max_selections)
      SELECT id, event_id, round_number, note, created_by, response_due_at, status, selected_option_id,
             created_at, updated_at, topic, decision_key, title, response_mode, decision_note, max_selections
      FROM event_date_polls;
      DROP TABLE event_date_polls;
      ALTER TABLE event_date_polls_rebuilt_86 RENAME TO event_date_polls;
      CREATE UNIQUE INDEX idx_event_polls_undecided
        ON event_date_polls(event_id, decision_key) WHERE status IN ('open', 'closed');
      CREATE UNIQUE INDEX idx_event_polls_decided
        ON event_date_polls(event_id, decision_key) WHERE status = 'scheduled';
      CREATE INDEX idx_event_date_polls_event
        ON event_date_polls(event_id, decision_key, round_number);
    `);
  }

  const responseTable = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'event_date_poll_responses'")
    .get() as { sql: string };
  if (!responseTable.sql.includes("'5'")) {
    db.exec(`
      CREATE TABLE event_date_poll_responses_rebuilt_86 (
        poll_id    TEXT NOT NULL,
        option_id  TEXT NOT NULL,
        player_id  TEXT NOT NULL,
        response   TEXT NOT NULL CHECK (response IN ('can', 'if_needed', 'cannot', '1', '2', '3', '4', '5')),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (poll_id, option_id, player_id),
        FOREIGN KEY (poll_id, option_id) REFERENCES event_date_poll_options(poll_id, id) ON DELETE CASCADE,
        FOREIGN KEY (poll_id, player_id) REFERENCES event_date_poll_invitees(poll_id, player_id) ON DELETE CASCADE
      );
      INSERT INTO event_date_poll_responses_rebuilt_86
        (poll_id, option_id, player_id, response, updated_at)
      SELECT poll_id, option_id, player_id, response, updated_at
      FROM event_date_poll_responses;
      DROP TABLE event_date_poll_responses;
      ALTER TABLE event_date_poll_responses_rebuilt_86 RENAME TO event_date_poll_responses;
      CREATE INDEX idx_event_date_poll_responses_option ON event_date_poll_responses(option_id);
    `);
  }
}
registerMigration({
  version: 86,
  name: 'add event poll rating mode',
  up: addEventPollRatingMode,
  disableForeignKeysForRebuild: true,
});

function addAnonymousEventPolls(): void {
  const columns = db.prepare('PRAGMA table_info(event_date_polls)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'is_anonymous')) return;
  db.exec(`
    ALTER TABLE event_date_polls
      ADD COLUMN is_anonymous INTEGER NOT NULL DEFAULT 0
      CHECK (is_anonymous IN (0, 1));
  `);
}
registerMigration({
  version: 87,
  name: 'add anonymous event polls',
  up: addAnonymousEventPolls,
});

// A closed round is already a complete result snapshot. Starting a follow-up
// round therefore must not require a second, artificial "result decision"
// state transition. Keep the uniqueness guard only for the genuinely active
// round while preserving every historical status and row.
function allowEventPollRoundsAfterClose(): void {
  db.exec(`
    DROP INDEX IF EXISTS idx_event_polls_undecided;
    CREATE UNIQUE INDEX idx_event_polls_undecided
      ON event_date_polls(event_id, decision_key) WHERE status = 'open';
  `);
}
registerMigration({
  version: 88,
  name: 'allow event poll rounds after close',
  up: allowEventPollRoundsAfterClose,
});

// Establishes the behavior-neutral foundation for flexible event types. Every
// existing selectable event receives the complete LAN preset, preserving all
// current functionality. The historical outside-events sentinel is not a
// workspace and therefore intentionally receives no feature snapshot.
function addEventTypesAndFeatureSnapshots(): void {
  const eventColumns = db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
  if (!eventColumns.some((column) => column.name === 'event_type_key')) {
    db.exec(`ALTER TABLE events ADD COLUMN event_type_key TEXT NOT NULL DEFAULT '${DEFAULT_EVENT_TYPE_KEY}'`);
  }
  if (!eventColumns.some((column) => column.name === 'preset_version')) {
    db.exec(
      `ALTER TABLE events ADD COLUMN preset_version INTEGER NOT NULL DEFAULT ${DEFAULT_EVENT_PRESET_VERSION} CHECK (preset_version > 0)`,
    );
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS event_features (
      event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      feature_key TEXT NOT NULL,
      enabled     INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      changed_at  INTEGER NOT NULL,
      changed_by  TEXT REFERENCES players(id) ON DELETE SET NULL,
      PRIMARY KEY (event_id, feature_key)
    );
  `);

  const eventIds = db
    .prepare('SELECT id FROM events WHERE id != ?')
    .all(OUTSIDE_EVENTS_ID) as Array<{ id: string }>;
  const insertFeature = db.prepare(
    `INSERT OR IGNORE INTO event_features (event_id, feature_key, enabled, changed_at, changed_by)
     VALUES (?, ?, 1, ?, NULL)`,
  );
  const migratedAt = Date.now();
  for (const event of eventIds) {
    for (const featureKey of EVENT_FEATURE_KEYS) {
      insertFeature.run(event.id, featureKey, migratedAt);
    }
  }
}
registerMigration({
  version: 89,
  name: 'add event types and feature snapshots',
  up: addEventTypesAndFeatureSnapshots,
});

// The first implementation draft offered several presets whose only product
// difference was their initial feature list. The smaller MVP deliberately
// keeps one LAN profile and one common profile for every other event. A branch
// database that already tried one of the retired keys is normalized without
// deleting any domain data; only its feature snapshot changes.
function collapseEventTypesToLanAndGeneral(): void {
  const generalPreset = EVENT_TYPE_PRESETS.general;
  const changedAt = Date.now();
  const legacyEvents = db
    .prepare("SELECT id FROM events WHERE id != ? AND event_type_key NOT IN ('lan', 'general')")
    .all(OUTSIDE_EVENTS_ID) as Array<{ id: string }>;
  const updateFeature = db.prepare(
    `UPDATE event_features
     SET enabled = ?, changed_at = ?, changed_by = NULL
     WHERE event_id = ? AND feature_key = ?`,
  );
  const enabled = new Set(generalPreset.recommendedFeatureKeys);
  for (const event of legacyEvents) {
    db.prepare("UPDATE events SET event_type_key = 'general', preset_version = ? WHERE id = ?")
      .run(generalPreset.version, event.id);
    for (const featureKey of EVENT_FEATURE_KEYS) {
      updateFeature.run(enabled.has(featureKey) ? 1 : 0, changedAt, event.id, featureKey);
    }
  }
}
registerMigration({
  version: 90,
  name: 'collapse event types to lan and general',
  up: collapseEventTypesToLanAndGeneral,
});

// Arcade is useful for any gathering and does not depend on the LAN game
// catalog, competition or tracking areas. Upgrade existing general-event
// snapshots as well as the preset used for newly created events.
function enableArcadeForGeneralEvents(): void {
  const changedAt = Date.now();
  db.prepare(
    `UPDATE event_features
     SET enabled = 1, changed_at = ?, changed_by = NULL
     WHERE feature_key = 'arcade'
       AND event_id IN (
         SELECT id FROM events
         WHERE id != ? AND event_type_key = 'general'
       )`,
  ).run(changedAt, OUTSIDE_EVENTS_ID);
  db.prepare(
    `UPDATE events
     SET preset_version = ?
     WHERE id != ? AND event_type_key = 'general'`,
  ).run(EVENT_TYPE_PRESETS.general.version, OUTSIDE_EVENTS_ID);
}
registerMigration({
  version: 91,
  name: 'enable arcade for general events',
  up: enableArcadeForGeneralEvents,
});

// External calendar providers expose no import receipt. Keep explicit
// confirmations and reminder deliveries per participant and schedule
// revision; the composite foreign key clears both if the roster row leaves.
function addEventCalendarReminderState(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS event_calendar_confirmations (
      event_id          TEXT NOT NULL,
      player_id         TEXT NOT NULL,
      schedule_revision INTEGER NOT NULL,
      confirmed_at      INTEGER NOT NULL,
      PRIMARY KEY (event_id, player_id, schedule_revision),
      FOREIGN KEY (event_id, player_id)
        REFERENCES event_participants(event_id, player_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS event_reminder_deliveries (
      event_id          TEXT NOT NULL,
      player_id         TEXT NOT NULL,
      schedule_revision INTEGER NOT NULL,
      kind               TEXT NOT NULL CHECK (kind IN ('calendar', 'upcoming_week', 'upcoming_day')),
      first_sent_at      INTEGER NOT NULL,
      last_sent_at       INTEGER NOT NULL,
      PRIMARY KEY (event_id, player_id, schedule_revision, kind),
      FOREIGN KEY (event_id, player_id)
        REFERENCES event_participants(event_id, player_id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_event_reminder_deliveries_due
      ON event_reminder_deliveries(kind, last_sent_at);
  `);
}
registerMigration({
  version: 92,
  name: 'add event calendar reminder state',
  up: addEventCalendarReminderState,
});

// Migration 92 shipped with a closed reminder-kind allowlist. Rebuild the
// child table so the deliberately one-off Stefan follow-up can be stored
// durably without weakening the constraint for arbitrary values.
function addStefanCalendarFollowupReminderKind(): void {
  db.exec(`
    CREATE TABLE event_reminder_deliveries_rebuilt_93 (
      event_id          TEXT NOT NULL,
      player_id         TEXT NOT NULL,
      schedule_revision INTEGER NOT NULL,
      kind               TEXT NOT NULL CHECK (kind IN ('calendar', 'stefan_calendar_followup', 'upcoming_week', 'upcoming_day')),
      first_sent_at      INTEGER NOT NULL,
      last_sent_at       INTEGER NOT NULL,
      PRIMARY KEY (event_id, player_id, schedule_revision, kind),
      FOREIGN KEY (event_id, player_id)
        REFERENCES event_participants(event_id, player_id) ON DELETE CASCADE
    );
    INSERT INTO event_reminder_deliveries_rebuilt_93
      (event_id, player_id, schedule_revision, kind, first_sent_at, last_sent_at)
      SELECT event_id, player_id, schedule_revision, kind, first_sent_at, last_sent_at
      FROM event_reminder_deliveries;
    DROP TABLE event_reminder_deliveries;
    ALTER TABLE event_reminder_deliveries_rebuilt_93 RENAME TO event_reminder_deliveries;
    CREATE INDEX idx_event_reminder_deliveries_due
      ON event_reminder_deliveries(kind, last_sent_at);
  `);
}
registerMigration({
  version: 93,
  name: 'add Stefan calendar followup reminder kind',
  up: addStefanCalendarFollowupReminderKind,
});

// Migrations 92/93 keyed both tables on events.schedule_revision, which only
// the date-poll concept's "Erneute Bestätigung erforderlich" ever meant to
// advance — a plain metadata reschedule deliberately leaves it (and the
// participants' acceptance) alone, and in practice nothing increments it at
// all. A calendar entry is a literal copy of the period, so it goes stale the
// moment that period moves, regardless of whether the person still attends.
// Key both tables on the period itself instead; SCHEDULE_KEY_SQL builds the
// same value the application does.
export const SCHEDULE_KEY_SQL = "(e.starts_at || '-' || e.ends_at)";

function keyCalendarStateByPeriod(): void {
  db.exec(`
    CREATE TABLE event_calendar_confirmations_rebuilt_94 (
      event_id     TEXT NOT NULL,
      player_id    TEXT NOT NULL,
      schedule_key TEXT NOT NULL,
      confirmed_at INTEGER NOT NULL,
      PRIMARY KEY (event_id, player_id, schedule_key),
      FOREIGN KEY (event_id, player_id)
        REFERENCES event_participants(event_id, player_id) ON DELETE CASCADE
    );
    -- Best effort for rows written under the old key: the period they were
    -- actually confirmed against was never recorded, so the event's current
    -- one is the only available answer. Rows whose event has since lost a
    -- complete period cannot be expressed as a key and are dropped, which
    -- fails safe — the participant is asked to confirm again.
    INSERT OR IGNORE INTO event_calendar_confirmations_rebuilt_94
      (event_id, player_id, schedule_key, confirmed_at)
      SELECT c.event_id, c.player_id, ${SCHEDULE_KEY_SQL}, c.confirmed_at
      FROM event_calendar_confirmations c
      JOIN events e ON e.id = c.event_id
      WHERE e.starts_at IS NOT NULL AND e.ends_at IS NOT NULL;
    DROP TABLE event_calendar_confirmations;
    ALTER TABLE event_calendar_confirmations_rebuilt_94 RENAME TO event_calendar_confirmations;

    CREATE TABLE event_reminder_deliveries_rebuilt_94 (
      event_id      TEXT NOT NULL,
      player_id     TEXT NOT NULL,
      schedule_key  TEXT NOT NULL,
      kind          TEXT NOT NULL CHECK (kind IN ('calendar', 'stefan_calendar_followup', 'upcoming_week', 'upcoming_day')),
      first_sent_at INTEGER NOT NULL,
      last_sent_at  INTEGER NOT NULL,
      PRIMARY KEY (event_id, player_id, schedule_key, kind),
      FOREIGN KEY (event_id, player_id)
        REFERENCES event_participants(event_id, player_id) ON DELETE CASCADE
    );
    INSERT OR IGNORE INTO event_reminder_deliveries_rebuilt_94
      (event_id, player_id, schedule_key, kind, first_sent_at, last_sent_at)
      SELECT d.event_id, d.player_id, ${SCHEDULE_KEY_SQL}, d.kind, d.first_sent_at, d.last_sent_at
      FROM event_reminder_deliveries d
      JOIN events e ON e.id = d.event_id
      WHERE e.starts_at IS NOT NULL AND e.ends_at IS NOT NULL;
    DROP TABLE event_reminder_deliveries;
    ALTER TABLE event_reminder_deliveries_rebuilt_94 RENAME TO event_reminder_deliveries;
    CREATE INDEX idx_event_reminder_deliveries_due
      ON event_reminder_deliveries(kind, last_sent_at);
  `);
}
registerMigration({
  version: 94,
  name: 'key calendar confirmations and reminders by the event period',
  up: keyCalendarStateByPeriod,
});

// Kiosk identities deliberately live outside players. That makes it
// impossible for them to enter rosters, rankings, statistics, invitations or
// push recipient lists, while their login can still mint the narrow kiosk
// token already enforced by the HTTP and Socket.IO boundaries.
function addPerEventKioskAccounts(): void {
  db.exec(`
    CREATE TABLE kiosk_accounts (
      event_id      TEXT PRIMARY KEY,
      group_id      TEXT NOT NULL,
      username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at    INTEGER NOT NULL,
      last_login_at INTEGER,
      FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE
    );
    INSERT INTO kiosk_accounts (event_id, group_id, username, created_at, last_login_at)
      SELECT id, group_id, 'kiosk-' || id, COALESCE(starts_at, 0), NULL
      FROM events
      WHERE event_type_key = 'lan'
        AND group_id IS NOT NULL
        AND id NOT IN ('${BASE_EVENT_ID}', '${OUTSIDE_EVENTS_ID}');
    CREATE TRIGGER create_kiosk_account_for_lan_event
      AFTER INSERT ON events
      WHEN NEW.event_type_key = 'lan'
        AND NEW.group_id IS NOT NULL
        AND NEW.id NOT IN ('${BASE_EVENT_ID}', '${OUTSIDE_EVENTS_ID}')
      BEGIN
        INSERT OR IGNORE INTO kiosk_accounts (event_id, group_id, username, created_at, last_login_at)
        VALUES (NEW.id, NEW.group_id, 'kiosk-' || NEW.id, COALESCE(NEW.starts_at, 0), NULL);
      END;
  `);
}
registerMigration({
  version: 95,
  name: 'add per-event kiosk accounts',
  up: addPerEventKioskAccounts,
});

// Admins work through feedback as an inbox. Persist the completion timestamp
// so the state survives restarts and can be reopened without deleting the
// original submission or its captured context.
function addFeedbackResolutionState(): void {
  const columns = db.prepare('PRAGMA table_info(feedback_entries)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'resolved_at')) {
    db.exec('ALTER TABLE feedback_entries ADD COLUMN resolved_at INTEGER');
  }
}
registerMigration({
  version: 96,
  name: 'add feedback resolution state',
  up: addFeedbackResolutionState,
});

// A submission deadline is no longer mandatory: some polls just want an
// open-ended answer window. SQLite cannot drop a NOT NULL constraint in
// place, so the table is rebuilt with the same columns and indices, minus
// the constraint on response_due_at.
function makeEventPollDeadlineOptional(): void {
  const columns = db.prepare('PRAGMA table_info(event_date_polls)').all() as Array<{ name: string; notnull: number }>;
  const responseDueAtColumn = columns.find((column) => column.name === 'response_due_at');
  if (!responseDueAtColumn || responseDueAtColumn.notnull === 0) return;
  db.exec(`
    CREATE TABLE event_date_polls_rebuilt_97 (
      id                 TEXT PRIMARY KEY,
      event_id           TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      round_number       INTEGER NOT NULL,
      note               TEXT,
      created_by         TEXT REFERENCES players(id) ON DELETE SET NULL,
      response_due_at    INTEGER,
      status             TEXT NOT NULL DEFAULT 'open'
                          CHECK (status IN ('open', 'closed', 'scheduled', 'superseded', 'cancelled')),
      selected_option_id TEXT REFERENCES event_date_poll_options(id) ON DELETE SET NULL,
      created_at         INTEGER NOT NULL,
      updated_at         INTEGER NOT NULL,
      topic              TEXT NOT NULL DEFAULT 'custom'
                          CHECK (topic IN ('date_range', 'location', 'duration', 'budget', 'custom')),
      decision_key       TEXT NOT NULL,
      title              TEXT NOT NULL,
      response_mode      TEXT NOT NULL DEFAULT 'feasibility'
                          CHECK (response_mode IN ('feasibility', 'single_choice', 'multiple_choice', 'rating_1_5')),
      decision_note      TEXT,
      max_selections     INTEGER CHECK (max_selections IS NULL OR max_selections >= 1),
      is_anonymous       INTEGER NOT NULL DEFAULT 0 CHECK (is_anonymous IN (0, 1)),
      UNIQUE (event_id, decision_key, round_number)
    );
    INSERT INTO event_date_polls_rebuilt_97
      (id, event_id, round_number, note, created_by, response_due_at, status, selected_option_id,
       created_at, updated_at, topic, decision_key, title, response_mode, decision_note, max_selections, is_anonymous)
    SELECT id, event_id, round_number, note, created_by, response_due_at, status, selected_option_id,
           created_at, updated_at, topic, decision_key, title, response_mode, decision_note, max_selections, is_anonymous
    FROM event_date_polls;
    DROP TABLE event_date_polls;
    ALTER TABLE event_date_polls_rebuilt_97 RENAME TO event_date_polls;
    CREATE UNIQUE INDEX idx_event_polls_undecided
      ON event_date_polls(event_id, decision_key) WHERE status = 'open';
    CREATE UNIQUE INDEX idx_event_polls_decided
      ON event_date_polls(event_id, decision_key) WHERE status = 'scheduled';
    CREATE INDEX idx_event_date_polls_event
      ON event_date_polls(event_id, decision_key, round_number);
  `);
}
registerMigration({
  version: 97,
  name: 'make event poll deadline optional',
  up: makeEventPollDeadlineOptional,
  disableForeignKeysForRebuild: true,
});

// General events use planning areas without a seating plan. Preserve existing
// layouts and assignments; only disable the feature in their saved snapshots.
registerMigration({
  version: 98,
  name: 'disable seating for general events',
  up: () => {
    db.prepare(
      `UPDATE event_features
       SET enabled = 0, changed_at = ?, changed_by = NULL
       WHERE feature_key = 'seating'
         AND event_id IN (SELECT id FROM events WHERE event_type_key = 'general' AND id != ?)`,
    ).run(Date.now(), OUTSIDE_EVENTS_ID);
    db.prepare(
      "UPDATE events SET preset_version = 3 WHERE event_type_key = 'general' AND preset_version < 3 AND id != ?",
    ).run(OUTSIDE_EVENTS_ID);
  },
});

// A first-login step now explains the active event in the header immediately
// after Home. Preserve the content position of in-progress tours by shifting
// their saved index; completed tours must not be reopened by this migration.
function addOnboardingEventContextStep(): void {
  db.exec(`
    ALTER TABLE player_onboarding RENAME TO player_onboarding_migration_99;
    CREATE TABLE player_onboarding (
      player_id                 TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      version                   INTEGER NOT NULL DEFAULT 1,
      status                    TEXT NOT NULL DEFAULT 'completed'
                                CHECK (status IN ('pending', 'active', 'completed', 'skipped')),
      last_core_step            INTEGER NOT NULL DEFAULT 9 CHECK (last_core_step BETWEEN 0 AND 13),
      rating_status             TEXT NOT NULL DEFAULT 'completed'
                                CHECK (rating_status IN ('pending', 'active', 'completed', 'deferred')),
      rating_candidate_ids_json TEXT NOT NULL DEFAULT '[]',
      seen_views_json           TEXT NOT NULL DEFAULT '[]',
      completed_at              INTEGER,
      updated_at                INTEGER NOT NULL
    );
    INSERT INTO player_onboarding
      (player_id, version, status, last_core_step, rating_status, rating_candidate_ids_json, seen_views_json, completed_at, updated_at)
    SELECT player_id, version, status,
           CASE WHEN status IN ('pending', 'active') AND last_core_step >= 1 THEN last_core_step + 1 ELSE last_core_step END,
           rating_status, rating_candidate_ids_json, seen_views_json, completed_at, updated_at
    FROM player_onboarding_migration_99;
    DROP TABLE player_onboarding_migration_99;
    CREATE INDEX IF NOT EXISTS idx_player_onboarding_status ON player_onboarding(status, rating_status);
  `);
}
registerMigration({
  version: 99,
  name: 'add onboarding event context step',
  up: addOnboardingEventContextStep,
});

// A running round may now keep its interim result to itself: while the poll is
// open only its managers see counts and voter identities, everyone else only
// sees their own answer. Existing rounds adopt the new default (hidden). That
// is the conservative direction: no identity becomes visible earlier than
// before, only the live counts move behind the end of the round.
function addHiddenLiveEventPollResults(): void {
  const columns = db.prepare('PRAGMA table_info(event_date_polls)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'live_results_hidden')) return;
  db.exec(`
    ALTER TABLE event_date_polls
      ADD COLUMN live_results_hidden INTEGER NOT NULL DEFAULT 1
      CHECK (live_results_hidden IN (0, 1));
  `);
}
registerMigration({
  version: 100,
  name: 'add hidden live event poll results',
  up: addHiddenLiveEventPollResults,
});
registerMigration({
  version: 101,
  name: 'track editable event poll options',
  up: () => {
    const columns = db.prepare('PRAGMA table_info(event_date_poll_options)').all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'is_active')) {
      db.exec('ALTER TABLE event_date_poll_options ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))');
    }
    if (!columns.some((column) => column.name === 'description_edited_at')) {
      db.exec('ALTER TABLE event_date_poll_options ADD COLUMN description_edited_at INTEGER');
    }
  },
});

// The packing list becomes its own switchable area, split out of `tasks`.
// Every existing event keeps exactly what it had: the new row inherits the
// enabled state of its `tasks` row, so nobody's packing list disappears
// because a snapshot predates the split.
function addPackingFeature(): void {
  db.prepare(
    `INSERT OR IGNORE INTO event_features (event_id, feature_key, enabled, changed_at, changed_by)
     SELECT event_id, 'packing', enabled, ?, NULL
     FROM event_features
     WHERE feature_key = 'tasks'`,
  ).run(Date.now());
  db.prepare(
    "UPDATE events SET preset_version = 2 WHERE event_type_key = 'lan' AND preset_version < 2 AND id != ?",
  ).run(OUTSIDE_EVENTS_ID);
  db.prepare(
    "UPDATE events SET preset_version = 4 WHERE event_type_key = 'general' AND preset_version < 4 AND id != ?",
  ).run(OUTSIDE_EVENTS_ID);
}
registerMigration({
  version: 102,
  name: 'add packing feature',
  up: addPackingFeature,
});

// Groups are permanently open workspaces without any period, so a published
// event may now legitimately have no start date. Migration 83's
// `CHECK (status = 'draft' OR starts_at IS NOT NULL)` only tolerated that for
// drafts, and SQLite cannot drop a table constraint, so the table is rebuilt
// exactly the way migration 83 does it — staging table, DROP, fresh CREATE,
// copy back — with foreign keys disabled for the same reason documented
// there. The kiosk trigger from migration 95 lives ON events and therefore
// disappears with the DROP; it is recreated unchanged.
//
// The replacement is deliberately no constraint at all rather than
// `... OR event_type_key = 'group'`. A CHECK naming that column pins it into
// the table definition, so SQLite refuses to ever drop or rename it again —
// which is exactly what the legacy-database migration tests do when they
// rebuild a pre-89 fixture. Nothing reintroduces it: updateEvent may now remove
// a period from a published event, so a published row without a start is
// legal. What the CHECK stood for — no tracking without a period — is enforced
// where it belongs, in startTrackingInternal (see events.ts).
function allowUndatedGroupEvents(): void {
  db.exec(`
    CREATE TABLE events_staging_103 AS SELECT * FROM events;
    DROP TABLE events;
    CREATE TABLE events (
      id                       TEXT PRIMARY KEY,
      name                     TEXT NOT NULL,
      starts_at                INTEGER,
      ends_at                  INTEGER,
      location                 TEXT,
      description              TEXT,
      cost_cents               INTEGER CHECK (cost_cents IS NULL OR cost_cents > 0),
      accommodation_cost_cents INTEGER CHECK (accommodation_cost_cents IS NULL OR accommodation_cost_cents > 0),
      paypal_link              TEXT,
      payment_due_at           INTEGER,
      created_by               TEXT REFERENCES players(id) ON DELETE SET NULL,
      tracking_enabled         INTEGER NOT NULL DEFAULT 0,
      ended_at                 INTEGER,
      is_test                  INTEGER NOT NULL DEFAULT 0,
      group_id                 TEXT REFERENCES groups(id) ON DELETE RESTRICT,
      status                   TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'cancelled', 'ended')),
      visibility_scope         TEXT NOT NULL DEFAULT 'participants' CHECK (visibility_scope IN ('group', 'participants', 'public')),
      schedule_revision        INTEGER NOT NULL DEFAULT 0,
      event_type_key           TEXT NOT NULL DEFAULT '${DEFAULT_EVENT_TYPE_KEY}',
      preset_version           INTEGER NOT NULL DEFAULT ${DEFAULT_EVENT_PRESET_VERSION} CHECK (preset_version > 0)
    );
    INSERT INTO events
      (id, name, starts_at, ends_at, location, description, cost_cents, accommodation_cost_cents,
       paypal_link, payment_due_at, created_by, tracking_enabled, ended_at, is_test, group_id, status,
       visibility_scope, schedule_revision, event_type_key, preset_version)
    SELECT id, name, starts_at, ends_at, location, description, cost_cents, accommodation_cost_cents,
           paypal_link, payment_due_at, created_by, tracking_enabled, ended_at, is_test, group_id, status,
           visibility_scope, schedule_revision, event_type_key, preset_version
    FROM events_staging_103;
    DROP TABLE events_staging_103;
    CREATE INDEX IF NOT EXISTS idx_events_group_start ON events(group_id, starts_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_events_group_pk ON events(group_id, id);
    CREATE TRIGGER create_kiosk_account_for_lan_event
      AFTER INSERT ON events
      WHEN NEW.event_type_key = 'lan'
        AND NEW.group_id IS NOT NULL
        AND NEW.id NOT IN ('${BASE_EVENT_ID}', '${OUTSIDE_EVENTS_ID}')
      BEGIN
        INSERT OR IGNORE INTO kiosk_accounts (event_id, group_id, username, created_at, last_login_at)
        VALUES (NEW.id, NEW.group_id, 'kiosk-' || NEW.id, COALESCE(NEW.starts_at, 0), NULL);
      END;
  `);
}
registerMigration({
  version: 103,
  name: 'allow undated group events',
  up: allowUndatedGroupEvents,
  disableForeignKeysForRebuild: true,
});

// Permanent groups use the same game-night workflows as LAN events. Upgrade
// their immutable feature snapshots so Match/Turniere is usable immediately,
// including for groups created before preset version 2.
function enableCompetitionForGroupEvents(): void {
  const changedAt = Date.now();
  db.prepare(
    `INSERT OR IGNORE INTO event_features (event_id, feature_key, enabled, changed_at, changed_by)
     SELECT id, 'competition', 1, ?, NULL
     FROM events
     WHERE event_type_key = 'group' AND id != ?`,
  ).run(changedAt, OUTSIDE_EVENTS_ID);
  db.prepare(
    `UPDATE event_features
     SET enabled = 1, changed_at = ?, changed_by = NULL
     WHERE feature_key = 'competition'
       AND event_id IN (SELECT id FROM events WHERE event_type_key = 'group' AND id != ?)`,
  ).run(changedAt, OUTSIDE_EVENTS_ID);
  db.prepare(
    "UPDATE events SET preset_version = 2 WHERE event_type_key = 'group' AND preset_version < 2 AND id != ?",
  ).run(OUTSIDE_EVENTS_ID);
}
registerMigration({
  version: 104,
  name: 'enable competition for group events',
  up: enableCompetitionForGroupEvents,
});

// A draw can become a tournament instead of a single recorded match.
function migrateDrawTournamentLink(): void {
  const columns = db.prepare('PRAGMA table_info(matchmaking_draws)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'tournament_id')) {
    db.exec('ALTER TABLE matchmaking_draws ADD COLUMN tournament_id TEXT REFERENCES tournaments(id) ON DELETE SET NULL');
  }
}
registerMigration({
  version: 105,
  name: 'link matchmaking draws to tournaments',
  up: migrateDrawTournamentLink,
});

// Migration: a finished To-Do stays visible in the list (marked as done)
// until someone archives it; only archived ones move into the history.
// To-Dos finished before this change were already in the history, so they
// count as archived at their completion time.
function migrateChecklistTaskArchive(): void {
  const columns = db.prepare('PRAGMA table_info(checklist_tasks)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'archived_at')) {
    db.exec('ALTER TABLE checklist_tasks ADD COLUMN archived_at INTEGER');
  }
  db.prepare("UPDATE checklist_tasks SET archived_at = done_at WHERE status = 'done' AND archived_at IS NULL").run();
}
registerMigration({
  version: 106,
  name: 'archive finished checklist tasks',
  up: migrateChecklistTaskArchive,
});

// Migration: several people can sign up for one To-Do. The participants
// live in their own table; checklist_tasks.assignee_id keeps mirroring the
// first one for older readers. Existing assignments become participants.
function migrateChecklistTaskAssignees(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS checklist_task_assignees (
      task_id    TEXT NOT NULL REFERENCES checklist_tasks(id) ON DELETE CASCADE,
      player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      comment    TEXT,
      joined_at  INTEGER NOT NULL,
      PRIMARY KEY (task_id, player_id)
    );
    CREATE INDEX IF NOT EXISTS idx_checklist_task_assignees_player ON checklist_task_assignees(player_id);
  `);
  db.prepare(
    `INSERT OR IGNORE INTO checklist_task_assignees (task_id, player_id, comment, joined_at)
     SELECT id, assignee_id, claim_comment, COALESCE(taken_at, created_at)
     FROM checklist_tasks WHERE assignee_id IS NOT NULL`,
  ).run();
}
registerMigration({
  version: 107,
  name: 'multiple participants per checklist task',
  up: migrateChecklistTaskAssignees,
});

// Privacy package: consent records describe the exact optional purpose and
// the version of the text that was shown. Existing rows intentionally remain
// NULL instead of being relabelled as if an older decision had covered the
// current wording. Historical diagnostic process names are cleared once;
// current code only stores them while a valid tracking context exists.
function addVersionedConsentMetadata(): void {
  for (const table of ['group_tracking_consents', 'event_tracking_consents']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'purpose')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN purpose TEXT`);
    }
    if (!columns.some((column) => column.name === 'text_version')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN text_version TEXT`);
    }
  }
  db.prepare("UPDATE agent_diagnostics SET process_names = '[]' WHERE process_names != '[]'").run();
}
registerMigration({
  version: 108,
  name: 'version privacy consents and clear legacy diagnostic process names',
  up: addVersionedConsentMetadata,
});

// An ended Jam session is historical event data and can contain requests from
// several accounts. Deleting its former host must therefore anonymize only
// the host reference instead of cascading through the session and erasing
// requests that belong to other players.
function preserveEndedMusicSessionsAfterHostDeletion(): void {
  const hostColumn = (db.prepare('PRAGMA table_info(music_sessions)').all() as Array<{
    name: string;
    notnull: number;
  }>).find((column) => column.name === 'host_player_id');
  const hostForeignKey = (db.prepare('PRAGMA foreign_key_list(music_sessions)').all() as Array<{
    from: string;
    on_delete: string;
  }>).find((foreignKey) => foreignKey.from === 'host_player_id');
  if (hostColumn?.notnull === 0 && hostForeignKey?.on_delete === 'SET NULL') return;

  db.exec(`
    CREATE TABLE music_sessions_rebuilt_109 (
      id                    TEXT PRIMARY KEY,
      group_id              TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      host_player_id        TEXT REFERENCES players(id) ON DELETE SET NULL,
      device_id             TEXT NOT NULL,
      device_name           TEXT NOT NULL,
      status                TEXT NOT NULL CHECK (status IN ('active', 'ended')),
      current_track_uri     TEXT,
      current_track_json    TEXT,
      playback_is_playing   INTEGER NOT NULL DEFAULT 0,
      playback_progress_ms  INTEGER NOT NULL DEFAULT 0,
      playback_updated_at   INTEGER,
      started_at            INTEGER NOT NULL,
      ended_at              INTEGER,
      playback_context_json TEXT,
      event_id              TEXT REFERENCES events(id) ON DELETE RESTRICT
    );
    INSERT INTO music_sessions_rebuilt_109
      (id, group_id, host_player_id, device_id, device_name, status, current_track_uri,
       current_track_json, playback_is_playing, playback_progress_ms, playback_updated_at,
       started_at, ended_at, playback_context_json, event_id)
    SELECT id, group_id, host_player_id, device_id, device_name, status, current_track_uri,
           current_track_json, playback_is_playing, playback_progress_ms, playback_updated_at,
           started_at, ended_at, playback_context_json, event_id
    FROM music_sessions;
    DROP TABLE music_sessions;
    ALTER TABLE music_sessions_rebuilt_109 RENAME TO music_sessions;
    CREATE UNIQUE INDEX idx_music_sessions_one_active_group
      ON music_sessions(group_id) WHERE status = 'active';
    CREATE INDEX idx_music_sessions_event_status
      ON music_sessions(event_id, status, started_at);
    CREATE TRIGGER trg_music_sessions_event_group_insert
    BEFORE INSERT ON music_sessions
    WHEN NEW.event_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'music session event/group mismatch');
    END;
    CREATE TRIGGER trg_music_sessions_event_group_update
    BEFORE UPDATE OF event_id, group_id ON music_sessions
    WHEN NEW.event_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM events e WHERE e.id = NEW.event_id AND e.group_id = NEW.group_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'music session event/group mismatch');
    END;
  `);
}
registerMigration({
  version: 109,
  name: 'preserve ended music sessions after host deletion',
  up: preserveEndedMusicSessionsAfterHostDeletion,
  disableForeignKeysForRebuild: true,
});

// The base workspace and general events cannot be tracked. Older rows may
// still carry the enabled flag and live sessions, so clear them during upgrade.
// The standing consent default lives next to tracking_paused.
function excludeBaseWorkspaceFromTrackingAndAddConsentDefault(): void {
  // Draft PR installations may already have used versions 105-107 for the
  // privacy migrations before main claimed 105 for the draw link and 106/107
  // for the To-Do changes. Those versions then count as applied, so their
  // main counterparts would be skipped forever; repair them here instead.
  // Check the recorded name: 106 can be applied with either meaning, and
  // re-running its data backfill would archive newly finished To-Dos.
  migrateDrawTournamentLink();
  const checklistArchiveMigration = db.prepare('SELECT name FROM schema_migrations WHERE version = 106').get() as
    | { name: string }
    | undefined;
  if (checklistArchiveMigration?.name !== 'archive finished checklist tasks') {
    migrateChecklistTaskArchive();
  }
  const checklistAssigneesMigration = db.prepare('SELECT name FROM schema_migrations WHERE version = 107').get() as
    | { name: string }
    | undefined;
  if (checklistAssigneesMigration?.name !== 'multiple participants per checklist task') {
    migrateChecklistTaskAssignees();
  }
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'tracking_consent_default_version')) {
    db.exec('ALTER TABLE players ADD COLUMN tracking_consent_default_version TEXT');
  }
  db.prepare("UPDATE events SET tracking_enabled = 0 WHERE (id = ? OR event_type_key = 'general') AND tracking_enabled = 1").run(BASE_EVENT_ID);
  // Same order and scope as closeEventContexts: a still-open session has to be
  // closed *before* its live rows go, because closeStaleSessions only ever
  // finds an orphan by joining those two tables. Without this the row would
  // stay open forever — inflating that game's playtime (FR-29) and staying
  // outside the ended_play_sessions retention rule, which only takes rows that
  // have an ended_at.
  db.prepare("UPDATE play_sessions SET ended_at = ? WHERE event_id IN (SELECT id FROM events WHERE id = ? OR event_type_key = 'general') AND ended_at IS NULL").run(
    Date.now(),
    BASE_EVENT_ID,
  );
  db.prepare("DELETE FROM tracking_live_contexts WHERE event_id IN (SELECT id FROM events WHERE id = ? OR event_type_key = 'general')").run(BASE_EVENT_ID);
  db.prepare("DELETE FROM tracking_live_games WHERE event_id IN (SELECT id FROM events WHERE id = ? OR event_type_key = 'general')").run(BASE_EVENT_ID);
}
registerMigration({
  version: 110,
  name: 'exclude base and general events from tracking and add standing consent default',
  up: excludeBaseWorkspaceFromTrackingAndAddConsentDefault,
});

// A points ballot now rates every game of its round, and 0 is a deliberate
// answer ("I won't play this") instead of an omitted row. The CHECK from
// migration 34 only allowed 1-10, so the table is rebuilt with the same
// columns, keys and scope triggers and a 0-10 bound: new ballots use 0-5
// (see routes/votes.ts), older closed rounds keep their 1-10 points. votes is
// not referenced by any other table, so the rebuild needs no foreign-key
// suspension.
function allowZeroVotePoints(): void {
  const tableSql = (
    db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'votes'").get() as { sql: string }
  ).sql;
  if (/points\s+BETWEEN\s+0\s+AND\s+10/i.test(tableSql)) return;

  db.exec(`
    CREATE TABLE votes_zero_points_111 (
      id                   TEXT PRIMARY KEY,
      group_id             TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      player_id            TEXT NOT NULL,
      player_name_snapshot TEXT NOT NULL,
      game_id              TEXT NOT NULL,
      event_id             TEXT,
      round                INTEGER NOT NULL,
      points               INTEGER CHECK (points IS NULL OR points BETWEEN 0 AND 10),
      created_at           INTEGER NOT NULL,
      UNIQUE (group_id, player_id, round, game_id),
      FOREIGN KEY (group_id, player_id) REFERENCES group_memberships(group_id, player_id) ON DELETE RESTRICT,
      FOREIGN KEY (group_id, game_id) REFERENCES games(group_id, id) ON DELETE CASCADE,
      FOREIGN KEY (group_id, event_id) REFERENCES events(group_id, id) ON DELETE CASCADE,
      FOREIGN KEY (group_id, round) REFERENCES vote_rounds(group_id, round) ON DELETE CASCADE
    );
    INSERT INTO votes_zero_points_111
      (id, group_id, player_id, player_name_snapshot, game_id, event_id, round, points, created_at)
    SELECT id, group_id, player_id, player_name_snapshot, game_id, event_id, round, points, created_at FROM votes;
    DROP TABLE votes;
    ALTER TABLE votes_zero_points_111 RENAME TO votes;

    CREATE INDEX IF NOT EXISTS idx_votes_group_round ON votes(group_id, round);
    CREATE INDEX IF NOT EXISTS idx_votes_group_event ON votes(group_id, event_id);

    CREATE TRIGGER trg_votes_round_scope_insert
    BEFORE INSERT ON votes
    WHEN NOT EXISTS (
      SELECT 1 FROM vote_rounds vr
      WHERE vr.group_id = NEW.group_id AND vr.round = NEW.round AND vr.event_id IS NEW.event_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'vote round group/event mismatch');
    END;

    CREATE TRIGGER trg_votes_round_scope_update
    BEFORE UPDATE OF group_id, round, event_id ON votes
    WHEN NOT EXISTS (
      SELECT 1 FROM vote_rounds vr
      WHERE vr.group_id = NEW.group_id AND vr.round = NEW.round AND vr.event_id IS NEW.event_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'vote round group/event mismatch');
    END;
  `);
}
registerMigration({ version: 111, name: 'allow zero vote points', up: allowZeroVotePoints });

// Bock and Skill move from 1-10 to the same 0-5 number scale Vote and
// Umfragen use, where 0 is a deliberate "no". Existing values are halved and
// rounded up (1-2 -> 1, ..., 9-10 -> 5), so nobody's earlier rating turns into
// a 0 they never chose. A 1-5 Umfrage rating likewise gains 0 ("lehne ab").
// None of the three tables is referenced by another one, so each is rebuilt
// in place without foreign-key suspension.
// Two stored copies of the old scale follow along, so nothing mixes both:
// - points of a still open Vote round, whose further ballots only allow 0-5
//   (closed rounds keep their historical 1-10 result untouched);
// - the ratings inside saved team draws, whose team totals are re-derived with
//   the new neutral fallback of 3 (captain drafts store no ratings).
function halveRating(rating: number): number {
  return Math.floor((rating + 1) / 2);
}
function moveStoredDrawRatingsToZeroToFive(): void {
  const draws = db.prepare("SELECT id, teams FROM matchmaking_draws WHERE source IS NOT 'draft'").all() as Array<{ id: string; teams: string }>;
  const update = db.prepare('UPDATE matchmaking_draws SET teams = ? WHERE id = ?');
  for (const draw of draws) {
    let teams: unknown;
    try {
      teams = JSON.parse(draw.teams);
    } catch {
      continue;
    }
    if (!Array.isArray(teams)) continue;
    const migrated = teams.map((team) => {
      if (!team || !Array.isArray(team.players)) return team;
      const players = team.players.map((player: { rating?: unknown }) =>
        typeof player?.rating === 'number' ? { ...player, rating: halveRating(player.rating) } : player);
      const totalRating = players.reduce(
        (sum: number, player: { rating?: unknown }) => sum + (typeof player?.rating === 'number' ? player.rating : 3),
        0,
      );
      return { ...team, players, totalRating };
    });
    update.run(JSON.stringify(migrated), draw.id);
  }
}
function moveRatingsToZeroToFive(): void {
  const tableSql = (name: string): string =>
    (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) as { sql: string }).sql;

  for (const table of ['skills', 'preferences']) {
    if (/rating\s+BETWEEN\s+0\s+AND\s+5/i.test(tableSql(table))) continue;
    db.exec(`
      CREATE TABLE ${table}_zero_to_five_112 (
        player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        game_id   TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
        rating    INTEGER NOT NULL CHECK (rating BETWEEN 0 AND 5),
        group_id  TEXT REFERENCES groups(id) ON DELETE RESTRICT,
        PRIMARY KEY (player_id, game_id)
      );
      INSERT INTO ${table}_zero_to_five_112 (player_id, game_id, rating, group_id)
      SELECT player_id, game_id, (rating + 1) / 2, group_id FROM ${table};
      DROP TABLE ${table};
      ALTER TABLE ${table}_zero_to_five_112 RENAME TO ${table};
      CREATE INDEX IF NOT EXISTS idx_${table}_game ON ${table}(game_id);
      CREATE INDEX IF NOT EXISTS idx_${table}_group ON ${table}(group_id);
    `);
  }

  if (!tableSql('event_date_poll_responses').includes("'0'")) {
    db.exec(`
      CREATE TABLE event_date_poll_responses_zero_112 (
        poll_id    TEXT NOT NULL,
        option_id  TEXT NOT NULL,
        player_id  TEXT NOT NULL,
        response   TEXT NOT NULL CHECK (response IN ('can', 'if_needed', 'cannot', '0', '1', '2', '3', '4', '5')),
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (poll_id, option_id, player_id),
        FOREIGN KEY (poll_id, option_id) REFERENCES event_date_poll_options(poll_id, id) ON DELETE CASCADE,
        FOREIGN KEY (poll_id, player_id) REFERENCES event_date_poll_invitees(poll_id, player_id) ON DELETE CASCADE
      );
      INSERT INTO event_date_poll_responses_zero_112 (poll_id, option_id, player_id, response, updated_at)
      SELECT poll_id, option_id, player_id, response, updated_at FROM event_date_poll_responses;
      DROP TABLE event_date_poll_responses;
      ALTER TABLE event_date_poll_responses_zero_112 RENAME TO event_date_poll_responses;
      CREATE INDEX IF NOT EXISTS idx_event_date_poll_responses_option ON event_date_poll_responses(option_id);
    `);
  }

  db.prepare(
    `UPDATE votes SET points = (points + 1) / 2
     WHERE points IS NOT NULL AND EXISTS (
       SELECT 1 FROM vote_rounds vr
       WHERE vr.group_id = votes.group_id AND vr.round = votes.round AND vr.closed_at IS NULL
     )`,
  ).run();
  moveStoredDrawRatingsToZeroToFive();
}
registerMigration({ version: 112, name: 'move bock, skill and poll ratings to 0-5', up: moveRatingsToZeroToFive });

// The Broadcast newsticker names real participants in invented, playful
// headlines, so every player can keep their name out of it.
function addNewstickerOptOut(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'newsticker_opt_out')) return;
  db.exec('ALTER TABLE players ADD COLUMN newsticker_opt_out INTEGER NOT NULL DEFAULT 0 CHECK (newsticker_opt_out IN (0, 1))');
}
registerMigration({ version: 113, name: 'add newsticker opt-out', up: addNewstickerOptOut });

// Knockout tournaments can add a third-place match. Existing tournaments keep
// their plain bracket without one.
function addTournamentThirdPlaceMatch(): void {
  const tournamentColumns = db.prepare('PRAGMA table_info(tournaments)').all() as Array<{ name: string }>;
  if (!tournamentColumns.some((column) => column.name === 'third_place_match')) {
    db.exec('ALTER TABLE tournaments ADD COLUMN third_place_match INTEGER NOT NULL DEFAULT 0');
  }
  const matchColumns = db.prepare('PRAGMA table_info(tournament_matches)').all() as Array<{ name: string }>;
  if (!matchColumns.some((column) => column.name === 'is_third_place')) {
    db.exec('ALTER TABLE tournament_matches ADD COLUMN is_third_place INTEGER NOT NULL DEFAULT 0');
  }
}
registerMigration({ version: 114, name: 'add tournament third-place match', up: addTournamentThirdPlaceMatch });

// A Vote round may be anonymous and may show its interim result while it
// runs, like an Umfrage. Existing rounds keep their behavior: not anonymous
// and with the interim result hidden.
function addVoteRoundPrivacyOptions(): void {
  const columns = db.prepare('PRAGMA table_info(vote_rounds)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'anonymous')) {
    db.exec('ALTER TABLE vote_rounds ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 0 CHECK (anonymous IN (0, 1))');
  }
  if (!columns.some((column) => column.name === 'hide_live_results')) {
    db.exec(
      'ALTER TABLE vote_rounds ADD COLUMN hide_live_results INTEGER NOT NULL DEFAULT 1 CHECK (hide_live_results IN (0, 1))',
    );
  }
}
registerMigration({ version: 115, name: 'add vote round privacy options', up: addVoteRoundPrivacyOptions });

// Before parallel Votes, app_state named the only live round. Older schema
// transitions could leave rows with closed_at = NULL even though that state
// no longer considered them open. Reconcile them once before the round table
// becomes the source of truth, and record the runoff's exact source round.
function prepareParallelVoteRounds(): void {
  const columns = db.prepare('PRAGMA table_info(vote_rounds)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'source_round')) {
    db.exec('ALTER TABLE vote_rounds ADD COLUMN source_round INTEGER');
  }
  db.prepare(
    `DELETE FROM vote_rounds
     WHERE closed_at IS NULL AND NOT EXISTS (
       SELECT 1 FROM app_state opened JOIN app_state current_round
         ON opened.key = 'vote_open:' || vote_rounds.group_id || ':' || vote_rounds.event_id
        AND current_round.key = 'vote_round:' || vote_rounds.group_id || ':' || vote_rounds.event_id
       WHERE opened.value = '1' AND current_round.value = CAST(vote_rounds.round AS TEXT)
     )`,
  ).run();
}
registerMigration({ version: 116, name: 'reconcile open votes and add runoff source', up: prepareParallelVoteRounds });

// A member who declines may leave an excuse that every participant of the
// event sees next to the declined name (the Ausreden-Generator's payoff). It
// belongs to the decline itself, so the row carries it and any new answer or
// re-invitation clears it again.
function addEventDeclineExcuse(): void {
  const columns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'decline_excuse')) {
    db.exec(
      'ALTER TABLE event_participants ADD COLUMN decline_excuse TEXT CHECK (decline_excuse IS NULL OR length(decline_excuse) BETWEEN 1 AND 300)',
    );
  }
}
registerMigration({ version: 117, name: 'add event decline excuse', up: addEventDeclineExcuse });

// Whoever started a Vote round may also end it (Home's "Meine To-Dos" asks
// them to once a round has been left open too long). Rounds started before
// this column existed keep NULL and stay admin-only to close. A plain id
// without a foreign key: players are deactivated rather than deleted, and a
// stale id simply matches nobody.
function addVoteRoundCreator(): void {
  const columns = db.prepare('PRAGMA table_info(vote_rounds)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'created_by')) {
    db.exec('ALTER TABLE vote_rounds ADD COLUMN created_by TEXT');
  }
}
registerMigration({ version: 118, name: 'add vote round creator', up: addVoteRoundCreator });

// An admin can end a tournament that will never be played out (POST
// /api/tournaments/:id/finish). It then reads as completed everywhere, but
// without a champion: the flag keeps the champion lookups from crowning
// whoever happened to lead an unfinished board.
function addTournamentEndedEarly(): void {
  const columns = db.prepare('PRAGMA table_info(tournaments)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'ended_early')) {
    db.exec('ALTER TABLE tournaments ADD COLUMN ended_early INTEGER NOT NULL DEFAULT 0');
  }
}
registerMigration({ version: 119, name: 'add tournament early end', up: addTournamentEndedEarly });

// The organizers created one event by hand just to try things out, before an
// event could be marked as test data. Moving it into Admin mode hides it (and
// its To-Dos) like the generated test events, and "Testdaten aufräumen"
// removes it with them. The exact, case-sensitive name keeps every real event
// untouched.
function markHandmadeTestEvent(): void {
  db.prepare("UPDATE events SET is_test = 1 WHERE name = 'TestEvent' AND is_test = 0").run();
}
registerMigration({ version: 120, name: 'move handmade TestEvent into admin mode', up: markHandmadeTestEvent });

// Home's "Meine To-Dos" asks every participant of a trackable event to decide
// about game tracking. Saying no there records only that the question was
// answered, never a consent: the consent log stays a record of grants and
// their revocations. A later grant in Mein Profil still works as before.
function addTrackingConsentDecline(): void {
  const columns = db.prepare('PRAGMA table_info(event_participants)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'tracking_consent_declined_at')) {
    db.exec('ALTER TABLE event_participants ADD COLUMN tracking_consent_declined_at INTEGER');
  }
}
registerMigration({ version: 121, name: 'add tracking consent decline', up: addTrackingConsentDecline });

// Every account sees the LAN welcome trailer once, including accounts that
// finished the onboarding tour before the trailer existed. Existing rows start
// with NULL ("not seen yet"); the first close stores the time.
function addWelcomeTrailerSeen(): void {
  const columns = db.prepare('PRAGMA table_info(players)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'welcome_trailer_seen_at')) {
    db.exec('ALTER TABLE players ADD COLUMN welcome_trailer_seen_at INTEGER');
  }
}
registerMigration({ version: 122, name: 'add welcome trailer seen marker', up: addWelcomeTrailerSeen });

// Points are opt-in per event; legacy leaderboards keep their original model.
registerMigration({ version: 123, name: 'add event points journal and betting pools', up: () => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS points_settings (
      event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
      group_id TEXT NOT NULL REFERENCES groups(id),
      initial_points INTEGER NOT NULL CHECK(initial_points BETWEEN 0 AND 10000),
      orga_budget INTEGER NOT NULL CHECK(orga_budget BETWEEN 0 AND 1000000),
      orga_allocated INTEGER NOT NULL DEFAULT 0 CHECK(orga_allocated BETWEEN 0 AND 1000000),
      prize_info TEXT NOT NULL DEFAULT '',
      max_stake INTEGER NOT NULL DEFAULT 10 CHECK(max_stake BETWEEN 1 AND 1000),
      daily_limit INTEGER NOT NULL DEFAULT 30 CHECK(daily_limit BETWEEN 1 AND 10000),
      max_rounds INTEGER NOT NULL DEFAULT 6 CHECK(max_rounds BETWEEN 0 AND 100),
      created_at INTEGER NOT NULL,
      closed_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS point_entries (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES groups(id),
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL CHECK(amount BETWEEN -1000000000 AND 1000000000),
      source TEXT NOT NULL CHECK(source IN ('start','task','tip','refund','correction','reversal')),
      source_key TEXT NOT NULL,
      title TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '{}',
      actor_id TEXT REFERENCES players(id) ON DELETE SET NULL,
      original_id TEXT REFERENCES point_entries(id),
      created_at INTEGER NOT NULL,
      UNIQUE(event_id, source_key)
    );
    CREATE INDEX IF NOT EXISTS point_entries_wallet ON point_entries(event_id,player_id,created_at);
    CREATE TABLE IF NOT EXISTS points_snapshots (
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      standings TEXT NOT NULL,
      actor_id TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY(event_id,revision)
    );
    CREATE TRIGGER IF NOT EXISTS points_participant_start_insert AFTER INSERT ON event_participants
    WHEN NEW.status = 'accepted' BEGIN
      INSERT OR IGNORE INTO point_entries
      (id,group_id,event_id,player_id,amount,source,source_key,title,created_at)
      SELECT lower(hex(randomblob(16))),s.group_id,s.event_id,NEW.player_id,s.initial_points,
        'start','start:' || NEW.player_id,'Grundstock zur LAN',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM points_settings s JOIN players p ON p.id = NEW.player_id
      JOIN group_memberships gm ON gm.player_id = p.id AND gm.group_id = s.group_id AND gm.status = 'active'
      WHERE s.event_id = NEW.event_id AND s.closed_at IS NULL AND p.deactivated_at IS NULL AND p.is_test = 0
        AND NOT EXISTS (SELECT 1 FROM point_entries WHERE event_id = NEW.event_id AND source_key = 'start:' || NEW.player_id);
    END;
    CREATE TRIGGER IF NOT EXISTS points_participant_start_update AFTER UPDATE OF status ON event_participants
    WHEN NEW.status = 'accepted' BEGIN
      INSERT OR IGNORE INTO point_entries
      (id,group_id,event_id,player_id,amount,source,source_key,title,created_at)
      SELECT lower(hex(randomblob(16))),s.group_id,s.event_id,NEW.player_id,s.initial_points,
        'start','start:' || NEW.player_id,'Grundstock zur LAN',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM points_settings s JOIN players p ON p.id = NEW.player_id
      JOIN group_memberships gm ON gm.player_id = p.id AND gm.group_id = s.group_id AND gm.status = 'active'
      WHERE s.event_id = NEW.event_id AND s.closed_at IS NULL AND p.deactivated_at IS NULL AND p.is_test = 0
        AND NOT EXISTS (SELECT 1 FROM point_entries WHERE event_id = NEW.event_id AND source_key = 'start:' || NEW.player_id);
    END;
    CREATE TABLE IF NOT EXISTS points_task_rewards (
      task_id TEXT PRIMARY KEY REFERENCES checklist_tasks(id) ON DELETE CASCADE,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      group_id TEXT NOT NULL REFERENCES groups(id),
      per_person INTEGER NOT NULL CHECK(per_person BETWEEN 1 AND 1000),
      slots INTEGER NOT NULL CHECK(slots BETWEEN 1 AND 30),
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS points_task_claims (
      task_id TEXT NOT NULL REFERENCES points_task_rewards(task_id) ON DELETE CASCADE,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      PRIMARY KEY(task_id,player_id)
    );
    CREATE TABLE IF NOT EXISTS betting_rounds (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES groups(id),
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL CHECK(source_type IN ('draw','tournament_match','tournament')),
      source_id TEXT NOT NULL,
      title TEXT NOT NULL,
      outcomes TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open','locked','settled','refunded')),
      closes_at INTEGER NOT NULL,
      locked_at INTEGER,
      settled_at INTEGER,
      result_key TEXT,
      revision INTEGER NOT NULL DEFAULT 0,
      created_by TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      notice_sent INTEGER NOT NULL DEFAULT 0,
      UNIQUE(event_id,source_type,source_id)
    );
    CREATE INDEX IF NOT EXISTS betting_rounds_event ON betting_rounds(event_id,status);
    CREATE TABLE IF NOT EXISTS betting_tips (
      id TEXT PRIMARY KEY,
      round_id TEXT NOT NULL REFERENCES betting_rounds(id) ON DELETE CASCADE,
      player_id TEXT REFERENCES players(id) ON DELETE SET NULL,
      outcome_id TEXT NOT NULL,
      stake INTEGER NOT NULL CHECK(stake BETWEEN 1 AND 1000),
      day TEXT NOT NULL,
      counts_daily INTEGER NOT NULL DEFAULT 1,
      payout INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(round_id,player_id)
    );
  `);
} });

registerMigration({ version: 124, name: 'collect LAN points independently of participant visibility', up: () => {
  const columns = db.prepare('PRAGMA table_info(points_settings)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'visible')) {
    db.exec('ALTER TABLE points_settings ADD COLUMN visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1))');
  }
  if (!columns.some((column) => column.name === 'visibility_revision')) {
    db.exec('ALTER TABLE points_settings ADD COLUMN visibility_revision INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.some((column) => column.name === 'configured_at')) {
    db.exec('ALTER TABLE points_settings ADD COLUMN configured_at INTEGER');
    db.exec('UPDATE points_settings SET configured_at = created_at');
  }
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS points_settings_start_accounts AFTER INSERT ON points_settings BEGIN
      INSERT OR IGNORE INTO point_entries
      (id,group_id,event_id,player_id,amount,source,source_key,title,created_at)
      SELECT lower(hex(randomblob(16))),NEW.group_id,NEW.event_id,p.id,NEW.initial_points,
        'start','start:' || p.id,'Grundstock zur LAN',NEW.created_at
      FROM event_participants ep JOIN players p ON p.id = ep.player_id
      JOIN group_memberships gm ON gm.player_id = p.id AND gm.group_id = NEW.group_id AND gm.status = 'active'
      WHERE ep.event_id = NEW.event_id AND ep.status = 'accepted'
        AND NEW.closed_at IS NULL AND p.deactivated_at IS NULL AND p.is_test = 0;
    END;
    CREATE TRIGGER IF NOT EXISTS points_event_insert AFTER INSERT ON events
    WHEN NEW.event_type_key = 'lan' AND NEW.status = 'published' AND NEW.group_id IS NOT NULL BEGIN
      INSERT OR IGNORE INTO points_settings
      (event_id,group_id,initial_points,orga_budget,created_at,visible)
      VALUES (NEW.id,NEW.group_id,100,400,CAST(unixepoch('subsec')*1000 AS INTEGER),0);
    END;
    CREATE TRIGGER IF NOT EXISTS points_event_publish AFTER UPDATE OF status,event_type_key ON events
    WHEN NEW.event_type_key = 'lan' AND NEW.status = 'published' AND NEW.group_id IS NOT NULL BEGIN
      INSERT OR IGNORE INTO points_settings
      (event_id,group_id,initial_points,orga_budget,created_at,visible)
      VALUES (NEW.id,NEW.group_id,100,400,CAST(unixepoch('subsec')*1000 AS INTEGER),0);
    END;
    INSERT OR IGNORE INTO points_settings
    (event_id,group_id,initial_points,orga_budget,created_at,visible)
    SELECT id,group_id,100,400,CAST(unixepoch('subsec')*1000 AS INTEGER),0 FROM events
    WHERE event_type_key = 'lan' AND status = 'published' AND ended_at IS NULL AND group_id IS NOT NULL;
  `);
} });

// Versions 123/124 retain the existing LAN account and wagering implementation.
// This journal keeps category scores separate from the spendable betting wallet.
registerMigration({ version: 125, name: 'add category points accounts and journal', up: () => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS points_accounts (
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      account TEXT NOT NULL CHECK(account IN ('betting', 'orga', 'playing', 'wallet')),
      created_at INTEGER NOT NULL,
      PRIMARY KEY(event_id, player_id, account)
    );
    CREATE TABLE IF NOT EXISTS points_sources (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      player_id TEXT NOT NULL,
      account TEXT NOT NULL,
      source_key TEXT NOT NULL CHECK(length(source_key) BETWEEN 1 AND 200),
      UNIQUE(event_id, player_id, account, source_key),
      FOREIGN KEY(event_id, player_id, account)
        REFERENCES points_accounts(event_id, player_id, account) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS points_journal (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES points_sources(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL CHECK(revision > 0),
      amount INTEGER NOT NULL CHECK(typeof(amount) = 'integer' AND amount != 0 AND abs(amount) <= 9007199254740991),
      title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200),
      reason TEXT CHECK(reason IS NULL OR length(trim(reason)) BETWEEN 1 AND 500),
      created_at INTEGER NOT NULL,
      UNIQUE(source_id, revision),
      CHECK(revision = 1 OR reason IS NOT NULL)
    );
    CREATE INDEX IF NOT EXISTS points_accounts_player ON points_accounts(player_id, event_id);
    CREATE TRIGGER IF NOT EXISTS points_journal_immutable_update BEFORE UPDATE ON points_journal
      BEGIN SELECT RAISE(ABORT, 'Points journal entries are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS points_journal_immutable_delete BEFORE DELETE ON points_journal
      WHEN EXISTS(SELECT 1 FROM points_sources WHERE id = OLD.source_id)
      BEGIN SELECT RAISE(ABORT, 'Points journal entries are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS points_sources_immutable_update BEFORE UPDATE ON points_sources
      BEGIN SELECT RAISE(ABORT, 'Points sources are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS points_sources_immutable_delete BEFORE DELETE ON points_sources
      WHEN EXISTS(SELECT 1 FROM points_accounts
        WHERE event_id = OLD.event_id AND player_id = OLD.player_id AND account = OLD.account)
      BEGIN SELECT RAISE(ABORT, 'Points sources are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS points_accounts_retained BEFORE DELETE ON points_accounts
      WHEN EXISTS(SELECT 1 FROM events WHERE id = OLD.event_id)
       AND EXISTS(SELECT 1 FROM players WHERE id = OLD.player_id)
      BEGIN SELECT RAISE(ABORT, 'Points accounts remain until event or account erasure'); END;
  `);
  const accountKinds = `(SELECT 'betting' AS account UNION ALL SELECT 'orga' UNION ALL SELECT 'playing' UNION ALL SELECT 'wallet')`;
  for (const operation of ['INSERT', 'UPDATE OF status'] as const) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS points_accounts_participant_${operation === 'INSERT' ? 'insert' : 'update'}
      AFTER ${operation} ON event_participants
      WHEN NEW.status = 'accepted' AND NEW.event_id != '${OUTSIDE_EVENTS_ID}' BEGIN
        INSERT OR IGNORE INTO points_accounts(event_id, player_id, account, created_at)
        SELECT NEW.event_id, NEW.player_id, kinds.account, CAST(unixepoch('subsec') * 1000 AS INTEGER)
        FROM ${accountKinds} kinds WHERE NOT EXISTS (
          SELECT 1 FROM points_accounts a WHERE a.event_id = NEW.event_id
            AND a.player_id = NEW.player_id AND a.account = kinds.account
        );
      END;`);
  }
  db.prepare(`INSERT OR IGNORE INTO points_accounts(event_id, player_id, account, created_at)
    SELECT ep.event_id, ep.player_id, kinds.account, ? FROM event_participants ep
    CROSS JOIN ${accountKinds} kinds WHERE ep.status = 'accepted' AND ep.event_id != ?`
  ).run(Date.now(), OUTSIDE_EVENTS_ID);
} });

registerMigration({ version: 126, name: 'track automatic playing entitlements', up: () => {
  db.exec(`CREATE TABLE IF NOT EXISTS points_playing_awards (
    event_id TEXT NOT NULL,
    player_id TEXT NOT NULL,
    account TEXT NOT NULL DEFAULT 'playing' CHECK(account = 'playing'),
    source_key TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(typeof(amount) = 'integer' AND amount >= 0),
    PRIMARY KEY(event_id, player_id, source_key),
    FOREIGN KEY(event_id, player_id, account)
      REFERENCES points_accounts(event_id, player_id, account) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS points_playing_awards_player ON points_playing_awards(player_id, event_id);`);
} });

registerMigration({ version: 127, name: 'track competition organizers and automatic orga entitlements', up: () => {
  // Older competitions have no attributable organizer. Never infer one from
  // an event owner, participant or whoever happens to edit a historical result.
  for (const table of ['matches', 'tournaments', 'matchmaking_draws', 'drafts']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'created_by')) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN created_by TEXT REFERENCES players(id) ON DELETE SET NULL`);
    }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS points_orga_awards (
    event_id TEXT NOT NULL,
    player_id TEXT NOT NULL,
    account TEXT NOT NULL DEFAULT 'orga' CHECK(account = 'orga'),
    source_key TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(typeof(amount) = 'integer' AND amount >= 0),
    PRIMARY KEY(event_id, player_id, source_key),
    FOREIGN KEY(event_id, player_id, account)
      REFERENCES points_accounts(event_id, player_id, account) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS points_orga_awards_player ON points_orga_awards(player_id, event_id);`);
} });

registerMigration({ version: 128, name: 'track recorded result activity for the kiosk feed', up: () => {
  const columns = db.prepare('PRAGMA table_info(matches)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'recorded_at')) db.exec('ALTER TABLE matches ADD COLUMN recorded_at INTEGER NOT NULL DEFAULT 0');
  if (!columns.some((column) => column.name === 'updated_at')) db.exec('ALTER TABLE matches ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0');
  if (!columns.some((column) => column.name === 'result_revision')) db.exec('ALTER TABLE matches ADD COLUMN result_revision INTEGER NOT NULL DEFAULT 1 CHECK(result_revision >= 1)');
  db.exec(`UPDATE matches SET recorded_at = played_at WHERE recorded_at = 0;
    UPDATE matches SET updated_at = recorded_at WHERE updated_at = 0;
    CREATE INDEX IF NOT EXISTS matches_event_activity ON matches(group_id, event_id, updated_at DESC);`);
} });

registerMigration({ version: 129, name: 'add prospective todo category rewards', up: () => {
  const columns = db.prepare('PRAGMA table_info(checklist_tasks)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'points_model')) {
    db.exec(`ALTER TABLE checklist_tasks ADD COLUMN points_model TEXT NOT NULL DEFAULT 'category' CHECK(points_model IN ('legacy','category'));
      UPDATE checklist_tasks SET points_model = 'legacy';`);
  }
  if (!columns.some((column) => column.name === 'points_value')) {
    // Historical tasks keep their existing promises; never invent a reward for
    // already completed work. New tasks explicitly choose their category value.
    db.exec(`ALTER TABLE checklist_tasks ADD COLUMN points_value INTEGER NOT NULL DEFAULT 0 CHECK(typeof(points_value) = 'integer' AND points_value BETWEEN 0 AND 5)`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS checklist_tasks_points ON checklist_tasks(event_id, points_value, batch_id)');
} });

registerMigration({ version: 130, name: 'use a fixed three point todo reward', up: () => {
  // Completed historical work and explicit old promises stay in their old
  // model. Unrewarded work that is still open can join the new scoring now.
  db.exec(`UPDATE checklist_tasks SET points_model='category',points_value=3
    WHERE type='todo' AND status IN ('open','taken')
      AND NOT EXISTS (SELECT 1 FROM points_task_rewards r WHERE r.task_id=checklist_tasks.id);
    UPDATE checklist_tasks SET points_value=CASE WHEN type='todo' THEN 3 ELSE 0 END
      WHERE points_model='category';`);
} });

registerMigration({ version: 131, name: 'restart points without balances and activate the separate betting wallet', up: () => {
  db.exec(`CREATE TABLE IF NOT EXISTS points_wallet_reset (
      id INTEGER PRIMARY KEY CHECK(id=1), reset_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS points_reset_sources (
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      source_key TEXT NOT NULL,
      player_id TEXT REFERENCES players(id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS points_reset_source_identity
      ON points_reset_sources(event_id,source_key,COALESCE(player_id,''));`);
  // The user explicitly chose a fresh start for every existing event, including
  // category scores and snapshots. Replay must never erase post-reset earnings.
  if (!db.prepare('SELECT 1 FROM points_wallet_reset WHERE id=1').get()) {
    db.exec(`INSERT OR IGNORE INTO points_reset_sources(event_id,source_key,player_id)
        SELECT event_id,source_key,player_id FROM points_sources;
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        SELECT event_id,'match:' || id FROM matches;
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        SELECT event_id,'tournament:' || id || ':placement' FROM tournaments WHERE status='completed';
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        SELECT event_id,'tournament:' || id || ':completion' FROM tournaments WHERE status='completed';
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        SELECT event_id,CASE WHEN batch_id IS NULL THEN 'todo:' || id ELSE 'todo:batch:' || batch_id END
        FROM checklist_tasks WHERE event_id IS NOT NULL AND status='done';
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        SELECT event_id,'food-order:' || id || ':organization' FROM food_orders WHERE closed_at IS NOT NULL;
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        SELECT event_id,'food-order:' || id || ':participation' FROM food_orders WHERE closed_at IS NOT NULL;
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        WITH RECURSIVE decisions(event_id,group_id,round,root,started_at) AS (
          SELECT event_id,group_id,round,round,started_at FROM vote_rounds WHERE source_round IS NULL
          UNION ALL SELECT child.event_id,child.group_id,child.round,d.root,d.started_at
            FROM vote_rounds child JOIN decisions d ON child.source_round=d.round
              AND child.event_id=d.event_id AND child.group_id=d.group_id
        ) SELECT d.event_id,'vote:' || d.root || ':' || d.started_at || ':organization'
          FROM decisions d JOIN vote_rounds v ON v.event_id=d.event_id AND v.group_id=d.group_id
            AND v.round=d.round WHERE v.closed_at IS NOT NULL;
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key)
        SELECT p.event_id,'poll:' || (SELECT original.id FROM event_date_polls original
          WHERE original.event_id=p.event_id AND original.decision_key=p.decision_key
          ORDER BY original.round_number LIMIT 1) || ':organization'
        FROM event_date_polls p WHERE p.status IN ('closed','scheduled','superseded');
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key,player_id)
        SELECT event_id,source_key,player_id FROM points_orga_awards;
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key,player_id)
        SELECT ep.event_id,'bonus:skills',ep.player_id FROM event_participants ep
        JOIN events e ON e.id=ep.event_id WHERE ep.status='accepted'
          AND EXISTS(SELECT 1 FROM games g WHERE g.group_id=e.group_id AND g.status='catalog' AND g.arcade_key IS NULL)
          AND NOT EXISTS(SELECT 1 FROM games g WHERE g.group_id=e.group_id AND g.status='catalog' AND g.arcade_key IS NULL
            AND NOT EXISTS(SELECT 1 FROM skills s WHERE s.player_id=ep.player_id AND s.game_id=g.id
              AND s.group_id=g.group_id AND s.rating BETWEEN 0 AND 5));
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key,player_id)
        SELECT a.event_id,'bonus:arrival',a.player_id FROM arrivals a JOIN events e ON e.id=a.event_id
        WHERE e.starts_at<=CAST(unixepoch('subsec')*1000 AS INTEGER) AND a.updated_at<=e.starts_at AND a.arrival_at IS NOT NULL;
      INSERT OR IGNORE INTO points_reset_sources(event_id,source_key,player_id)
        SELECT a.event_id,'bonus:departure',a.player_id FROM arrivals a JOIN events e ON e.id=a.event_id
        WHERE e.starts_at<=CAST(unixepoch('subsec')*1000 AS INTEGER) AND a.updated_at<=e.starts_at AND a.departure_at IS NOT NULL;
      DROP TRIGGER IF EXISTS points_journal_immutable_delete;
      DROP TRIGGER IF EXISTS points_sources_immutable_delete;
      DELETE FROM points_journal;
      DELETE FROM points_sources;
      DELETE FROM points_playing_awards;
      DELETE FROM points_orga_awards;
      DELETE FROM point_entries;
      DELETE FROM points_snapshots;
      DELETE FROM betting_rounds;
      DELETE FROM points_task_claims;
      DELETE FROM points_task_rewards;
      UPDATE points_settings SET initial_points=100,orga_budget=0,orga_allocated=0,closed_at=NULL;
      UPDATE checklist_tasks SET points_model='category',points_value=3 WHERE type='todo' AND status IN ('open','taken');
      UPDATE push_log SET resolved_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
        WHERE notification_type='betting-open' AND resolved_at IS NULL;
      CREATE TRIGGER points_journal_immutable_delete BEFORE DELETE ON points_journal
        WHEN EXISTS(SELECT 1 FROM points_sources WHERE id=OLD.source_id)
        BEGIN SELECT RAISE(ABORT,'Points journal entries are immutable'); END;
      CREATE TRIGGER points_sources_immutable_delete BEFORE DELETE ON points_sources
        WHEN EXISTS(SELECT 1 FROM points_accounts WHERE event_id=OLD.event_id AND player_id=OLD.player_id AND account=OLD.account)
        BEGIN SELECT RAISE(ABORT,'Points sources are immutable'); END;`);
    db.prepare('INSERT INTO points_wallet_reset(id,reset_at) VALUES(1,?)').run(Date.now());
  }
  // Funding is driven by participation/settings writes, including late acceptance
  // and event publication. Reading a wallet is never needed to mint its start.
  const fund = (event: string, player?: string) => `
    INSERT OR IGNORE INTO points_accounts(event_id,player_id,account,created_at)
      SELECT ep.event_id,ep.player_id,'wallet',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM event_participants ep JOIN points_settings s ON s.event_id=ep.event_id
      JOIN players p ON p.id=ep.player_id JOIN group_memberships gm ON gm.group_id=s.group_id AND gm.player_id=p.id
      WHERE ep.event_id=${event} ${player ? `AND ep.player_id=${player}` : ''}
        AND ep.status='accepted' AND gm.status='active' AND p.deactivated_at IS NULL AND p.is_test=0
        AND s.closed_at IS NULL AND ep.event_id!='${OUTSIDE_EVENTS_ID}'
        AND NOT EXISTS(SELECT 1 FROM points_accounts a WHERE a.event_id=ep.event_id AND a.player_id=ep.player_id AND a.account='wallet');
    INSERT OR IGNORE INTO points_sources(id,event_id,player_id,account,source_key)
      SELECT lower(hex(randomblob(16))),ep.event_id,ep.player_id,'wallet','wallet:start'
      FROM event_participants ep JOIN points_settings s ON s.event_id=ep.event_id
      JOIN players p ON p.id=ep.player_id JOIN group_memberships gm ON gm.group_id=s.group_id AND gm.player_id=p.id
      WHERE ep.event_id=${event} ${player ? `AND ep.player_id=${player}` : ''}
        AND ep.status='accepted' AND gm.status='active' AND p.deactivated_at IS NULL AND p.is_test=0
        AND s.closed_at IS NULL AND ep.event_id!='${OUTSIDE_EVENTS_ID}'
        AND NOT EXISTS(SELECT 1 FROM points_sources a WHERE a.event_id=ep.event_id AND a.player_id=ep.player_id AND a.account='wallet' AND a.source_key='wallet:start');
    INSERT OR IGNORE INTO points_journal(id,source_id,revision,amount,title,created_at)
      SELECT lower(hex(randomblob(16))),s.id,1,100,'Wett-Startguthaben',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM points_sources s WHERE s.event_id=${event} ${player ? `AND s.player_id=${player}` : ''}
        AND s.account='wallet' AND s.source_key='wallet:start'
        AND NOT EXISTS(SELECT 1 FROM points_journal j WHERE j.source_id=s.id);`;
  db.exec(`DROP TRIGGER IF EXISTS points_participant_start_insert;
    DROP TRIGGER IF EXISTS points_participant_start_update;
    DROP TRIGGER IF EXISTS points_settings_start_accounts;
    CREATE TRIGGER points_participant_start_insert AFTER INSERT ON event_participants WHEN NEW.status='accepted'
      BEGIN ${fund('NEW.event_id', 'NEW.player_id')} END;
    CREATE TRIGGER points_participant_start_update AFTER UPDATE OF status ON event_participants WHEN NEW.status='accepted'
      BEGIN ${fund('NEW.event_id', 'NEW.player_id')} END;
    CREATE TRIGGER points_settings_start_accounts AFTER INSERT ON points_settings
      BEGIN ${fund('NEW.event_id')} END;`);
  for (const event of db.prepare('SELECT event_id FROM points_settings').all() as Array<{ event_id: string }>) {
    // Internal identifiers only; actual event IDs remain bound SQL values.
    db.prepare(`UPDATE event_participants SET status=status WHERE event_id=? AND status='accepted'`).run(event.event_id);
  }
} });

registerMigration({ version: 132, name: 'persist creator betting choice on draws and drafts', up: () => {
  for (const table of ['matchmaking_draws', 'drafts']) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((column) => column.name === 'betting_allowed'))
      db.exec(`ALTER TABLE ${table} ADD COLUMN betting_allowed INTEGER NOT NULL DEFAULT 0 CHECK(betting_allowed IN (0,1))`);
  }
  // Existing markets retain the decision under which they were opened.
  db.exec(`UPDATE matchmaking_draws SET betting_allowed=1 WHERE EXISTS (
    SELECT 1 FROM betting_rounds r WHERE r.source_type='draw' AND r.source_id=matchmaking_draws.id)`);
} });

registerMigration({ version: 133, name: 'add private points reports and protected subjects', up: () => {
  db.exec(`CREATE TABLE IF NOT EXISTS points_reports (
    id TEXT PRIMARY KEY,
    group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    reporter_id TEXT REFERENCES players(id) ON DELETE SET NULL,
    target_type TEXT NOT NULL CHECK(target_type IN ('journal','match','tip','betting_round','todo')),
    target_id TEXT NOT NULL,
    title TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '' CHECK(length(reason)<=300),
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','corrected','dismissed')),
    created_at INTEGER NOT NULL,
    resolved_at INTEGER,
    resolved_by TEXT REFERENCES players(id) ON DELETE SET NULL,
    resolution TEXT NOT NULL DEFAULT '' CHECK(length(resolution)<=300)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS points_reports_one_open
    ON points_reports(event_id,reporter_id,target_type,target_id) WHERE status='open' AND reporter_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS points_reports_event ON points_reports(event_id,status);
  CREATE TABLE IF NOT EXISTS points_report_subjects (
    report_id TEXT NOT NULL REFERENCES points_reports(id) ON DELETE CASCADE,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    PRIMARY KEY(report_id,player_id)
  );`);
} });

registerMigration({ version: 134, name: 'fund betting wallets when participant eligibility returns', up: () => {
  // Eligibility can return without another invitation/settings write. Keep
  // funding in that same mutation, without touching participation history.
  const eligible = (player?: string, group?: string) => `SELECT ep.event_id,ep.player_id
    FROM event_participants ep JOIN events e ON e.id=ep.event_id
    JOIN points_settings s ON s.event_id=e.id AND s.group_id=e.group_id
    JOIN players p ON p.id=ep.player_id
    JOIN group_memberships gm ON gm.group_id=e.group_id AND gm.player_id=p.id
    WHERE ep.status='accepted' AND gm.status='active' AND p.deactivated_at IS NULL AND p.is_test=0
      AND e.event_type_key='lan' AND e.is_test=0 AND e.status IN ('published','ended') AND s.closed_at IS NULL
      ${player ? `AND p.id=${player}` : ''} ${group ? `AND gm.group_id=${group}` : ''}`;
  const fund = (player?: string, group?: string) => `
    INSERT OR IGNORE INTO points_accounts(event_id,player_id,account,created_at)
      SELECT x.event_id,x.player_id,'wallet',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM (${eligible(player, group)}) x
      WHERE NOT EXISTS(SELECT 1 FROM points_accounts a
        WHERE a.event_id=x.event_id AND a.player_id=x.player_id AND a.account='wallet');
    INSERT OR IGNORE INTO points_sources(id,event_id,player_id,account,source_key)
      SELECT lower(hex(randomblob(16))),x.event_id,x.player_id,'wallet','wallet:start'
      FROM (${eligible(player, group)}) x
      WHERE NOT EXISTS(SELECT 1 FROM points_sources s WHERE s.event_id=x.event_id
        AND s.player_id=x.player_id AND s.account='wallet' AND s.source_key='wallet:start');
    INSERT OR IGNORE INTO points_journal(id,source_id,revision,amount,title,created_at)
      SELECT lower(hex(randomblob(16))),s.id,1,100,'Wett-Startguthaben',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM points_sources s JOIN (${eligible(player, group)}) x
        ON x.event_id=s.event_id AND x.player_id=s.player_id
      WHERE s.account='wallet' AND s.source_key='wallet:start'
        AND NOT EXISTS(SELECT 1 FROM points_journal j WHERE j.source_id=s.id);`;
  db.exec(`CREATE TRIGGER IF NOT EXISTS points_player_eligibility_returned
    AFTER UPDATE OF deactivated_at,is_test ON players
    WHEN NEW.deactivated_at IS NULL AND NEW.is_test=0 AND (OLD.deactivated_at IS NOT NULL OR OLD.is_test!=0)
    BEGIN ${fund('NEW.id')} END;
    CREATE TRIGGER IF NOT EXISTS points_membership_activated_insert AFTER INSERT ON group_memberships
    WHEN NEW.status='active' AND EXISTS(SELECT 1 FROM event_participants WHERE player_id=NEW.player_id AND status='accepted')
    BEGIN ${fund('NEW.player_id', 'NEW.group_id')} END;
    CREATE TRIGGER IF NOT EXISTS points_membership_activated_update AFTER UPDATE OF status ON group_memberships
    WHEN NEW.status='active' AND OLD.status!='active'
    BEGIN ${fund('NEW.player_id', 'NEW.group_id')} END;
    ${fund()}`);
} });

registerMigration({ version: 135, name: 'cap betting net gains while preserving historical payout rules', up: () => {
  const columns = db.prepare('PRAGMA table_info(betting_rounds)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'payout_policy')) return;
  db.exec(`ALTER TABLE betting_rounds ADD COLUMN payout_policy TEXT NOT NULL DEFAULT 'stake_cap_v1'
    CHECK(payout_policy IN ('pool_v1','stake_cap_v1'));
    UPDATE betting_rounds SET payout_policy='pool_v1'
    WHERE status IN ('settled','refunded') OR settled_at IS NOT NULL OR revision>0
      OR EXISTS(SELECT 1 FROM points_settings s WHERE s.event_id=betting_rounds.event_id AND s.closed_at IS NOT NULL);`);
} });

registerMigration({ version: 136, name: 'score test events with their test identities', up: () => {
  // Test events now carry LAN points so admins can rehearse the flow with the
  // seeded test identities. Regular events keep excluding test accounts. The
  // triggers of versions 131 and 134 are recreated with exactly that account
  // rule and are otherwise unchanged.
  const account = `(p.is_test=0 OR e.is_test=1)`;
  const participantFund = (event: string, player?: string) => {
    const rows = `FROM event_participants ep JOIN points_settings s ON s.event_id=ep.event_id
      JOIN events e ON e.id=ep.event_id
      JOIN players p ON p.id=ep.player_id JOIN group_memberships gm ON gm.group_id=s.group_id AND gm.player_id=p.id
      WHERE ep.event_id=${event} ${player ? `AND ep.player_id=${player}` : ''}
        AND ep.status='accepted' AND gm.status='active' AND p.deactivated_at IS NULL AND ${account}
        AND s.closed_at IS NULL AND ep.event_id!='${OUTSIDE_EVENTS_ID}'`;
    return `
    INSERT OR IGNORE INTO points_accounts(event_id,player_id,account,created_at)
      SELECT ep.event_id,ep.player_id,'wallet',CAST(unixepoch('subsec')*1000 AS INTEGER) ${rows}
        AND NOT EXISTS(SELECT 1 FROM points_accounts a WHERE a.event_id=ep.event_id AND a.player_id=ep.player_id AND a.account='wallet');
    INSERT OR IGNORE INTO points_sources(id,event_id,player_id,account,source_key)
      SELECT lower(hex(randomblob(16))),ep.event_id,ep.player_id,'wallet','wallet:start' ${rows}
        AND NOT EXISTS(SELECT 1 FROM points_sources a WHERE a.event_id=ep.event_id AND a.player_id=ep.player_id AND a.account='wallet' AND a.source_key='wallet:start');
    INSERT OR IGNORE INTO points_journal(id,source_id,revision,amount,title,created_at)
      SELECT lower(hex(randomblob(16))),s.id,1,100,'Wett-Startguthaben',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM points_sources s WHERE s.event_id=${event} ${player ? `AND s.player_id=${player}` : ''}
        AND s.account='wallet' AND s.source_key='wallet:start'
        AND NOT EXISTS(SELECT 1 FROM points_journal j WHERE j.source_id=s.id);`;
  };
  const eligible = (player?: string, group?: string) => `SELECT ep.event_id,ep.player_id
    FROM event_participants ep JOIN events e ON e.id=ep.event_id
    JOIN points_settings s ON s.event_id=e.id AND s.group_id=e.group_id
    JOIN players p ON p.id=ep.player_id
    JOIN group_memberships gm ON gm.group_id=e.group_id AND gm.player_id=p.id
    WHERE ep.status='accepted' AND gm.status='active' AND p.deactivated_at IS NULL AND ${account}
      AND e.event_type_key='lan' AND e.status IN ('published','ended') AND s.closed_at IS NULL
      ${player ? `AND p.id=${player}` : ''} ${group ? `AND gm.group_id=${group}` : ''}`;
  const eligibilityFund = (player?: string, group?: string) => `
    INSERT OR IGNORE INTO points_accounts(event_id,player_id,account,created_at)
      SELECT x.event_id,x.player_id,'wallet',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM (${eligible(player, group)}) x
      WHERE NOT EXISTS(SELECT 1 FROM points_accounts a
        WHERE a.event_id=x.event_id AND a.player_id=x.player_id AND a.account='wallet');
    INSERT OR IGNORE INTO points_sources(id,event_id,player_id,account,source_key)
      SELECT lower(hex(randomblob(16))),x.event_id,x.player_id,'wallet','wallet:start'
      FROM (${eligible(player, group)}) x
      WHERE NOT EXISTS(SELECT 1 FROM points_sources s WHERE s.event_id=x.event_id
        AND s.player_id=x.player_id AND s.account='wallet' AND s.source_key='wallet:start');
    INSERT OR IGNORE INTO points_journal(id,source_id,revision,amount,title,created_at)
      SELECT lower(hex(randomblob(16))),s.id,1,100,'Wett-Startguthaben',CAST(unixepoch('subsec')*1000 AS INTEGER)
      FROM points_sources s JOIN (${eligible(player, group)}) x
        ON x.event_id=s.event_id AND x.player_id=s.player_id
      WHERE s.account='wallet' AND s.source_key='wallet:start'
        AND NOT EXISTS(SELECT 1 FROM points_journal j WHERE j.source_id=s.id);`;
  db.exec(`DROP TRIGGER IF EXISTS points_participant_start_insert;
    DROP TRIGGER IF EXISTS points_participant_start_update;
    DROP TRIGGER IF EXISTS points_settings_start_accounts;
    DROP TRIGGER IF EXISTS points_player_eligibility_returned;
    DROP TRIGGER IF EXISTS points_membership_activated_insert;
    DROP TRIGGER IF EXISTS points_membership_activated_update;
    CREATE TRIGGER points_participant_start_insert AFTER INSERT ON event_participants WHEN NEW.status='accepted'
      BEGIN ${participantFund('NEW.event_id', 'NEW.player_id')} END;
    CREATE TRIGGER points_participant_start_update AFTER UPDATE OF status ON event_participants WHEN NEW.status='accepted'
      BEGIN ${participantFund('NEW.event_id', 'NEW.player_id')} END;
    CREATE TRIGGER points_settings_start_accounts AFTER INSERT ON points_settings
      BEGIN ${participantFund('NEW.event_id')} END;
    CREATE TRIGGER points_player_eligibility_returned
    AFTER UPDATE OF deactivated_at,is_test ON players
    WHEN NEW.deactivated_at IS NULL AND NEW.is_test=0 AND (OLD.deactivated_at IS NOT NULL OR OLD.is_test!=0)
    BEGIN ${eligibilityFund('NEW.id')} END;
    CREATE TRIGGER points_membership_activated_insert AFTER INSERT ON group_memberships
    WHEN NEW.status='active' AND EXISTS(SELECT 1 FROM event_participants WHERE player_id=NEW.player_id AND status='accepted')
    BEGIN ${eligibilityFund('NEW.player_id', 'NEW.group_id')} END;
    CREATE TRIGGER points_membership_activated_update AFTER UPDATE OF status ON group_memberships
    WHEN NEW.status='active' AND OLD.status!='active'
    BEGIN ${eligibilityFund('NEW.player_id', 'NEW.group_id')} END;
    ${eligibilityFund()}`);
} });

registerMigration({ version: 137, name: 'replace betting rounds after lineup changes and remember result refunds',
  disableForeignKeysForRebuild: true, up: () => {
  // A changed lineup refunds an open market with tips and opens a fresh one
  // for the same source, so uniqueness only covers rounds not yet replaced.
  // Result refunds stay correctable when the recorded result is fixed later.
  const columns = db.prepare('PRAGMA table_info(betting_rounds)').all() as Array<{ name: string }>;
  if (columns.some((column) => column.name === 'refund_cause')) return;
  const copied = `id,group_id,event_id,source_type,source_id,title,outcomes,status,closes_at,locked_at,settled_at,
    result_key,revision,created_by,created_at,notice_sent,payout_policy`;
  db.exec(`CREATE TABLE betting_rounds_replaceable (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES groups(id),
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL CHECK(source_type IN ('draw','tournament_match','tournament')),
      source_id TEXT NOT NULL,
      title TEXT NOT NULL,
      outcomes TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open','locked','settled','refunded')),
      closes_at INTEGER NOT NULL,
      locked_at INTEGER,
      settled_at INTEGER,
      result_key TEXT,
      revision INTEGER NOT NULL DEFAULT 0,
      created_by TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      notice_sent INTEGER NOT NULL DEFAULT 0,
      payout_policy TEXT NOT NULL DEFAULT 'stake_cap_v1' CHECK(payout_policy IN ('pool_v1','stake_cap_v1')),
      refund_cause TEXT CHECK(refund_cause IN ('result','replaced')),
      CHECK(refund_cause IS NULL OR status='refunded')
    );
    INSERT INTO betting_rounds_replaceable (${copied}) SELECT ${copied} FROM betting_rounds;
    DROP TABLE betting_rounds;
    ALTER TABLE betting_rounds_replaceable RENAME TO betting_rounds;
    CREATE INDEX betting_rounds_event ON betting_rounds(event_id,status);
    CREATE UNIQUE INDEX betting_rounds_current_source ON betting_rounds(event_id,source_type,source_id)
      WHERE refund_cause IS NOT 'replaced';`);
} });

// Notifications remember which account created what they announce, so the
// banner can always name the creator. Running Durchsagen used the creator's
// name as their title; they move to the same title + creator shape as new
// ones. Every other legacy row keeps no creator and reads as before.
registerMigration({ version: 138, name: 'remember the creator of push notifications', up: () => {
  const columns = db.prepare('PRAGMA table_info(push_log)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'actor_player_id')) {
    db.exec('ALTER TABLE push_log ADD COLUMN actor_player_id TEXT');
  }
  db.exec(`UPDATE push_log
    SET actor_player_id = (SELECT b.player_id FROM broadcasts b WHERE 'broadcast:' || b.id = push_log.topic_key),
        title = 'Durchsage'
    WHERE actor_player_id IS NULL
      AND EXISTS (SELECT 1 FROM broadcasts b WHERE 'broadcast:' || b.id = push_log.topic_key)`);
} });

registerMigration({ version: 139, name: 'allow the same Jam track to be requested more than once', up: () => {
  // A song may wait in the queue several times. The heartbeat still looks
  // requests up by track, so a plain index replaces the unique one.
  db.exec(`DROP INDEX IF EXISTS idx_music_requests_active_track;
    CREATE INDEX IF NOT EXISTS idx_music_requests_session_track ON music_requests(session_id, track_uri, status);`);
} });

registerMigration({ version: 140, name: 'store optional server details on open matchmaking draws', up: () => {
  // Players note where an open Match is hosted (server address and password)
  // right on its draw. Both stay optional; existing draws simply have none.
  const columns = db.prepare('PRAGMA table_info(matchmaking_draws)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'server_address'))
    db.exec('ALTER TABLE matchmaking_draws ADD COLUMN server_address TEXT');
  if (!columns.some((column) => column.name === 'server_password'))
    db.exec('ALTER TABLE matchmaking_draws ADD COLUMN server_password TEXT');
} });

registerMigration({ version: 141, name: 'add potluck lists for things people bring along', up: () => {
  // Mitbring-Listen (a New Year's buffet, a barbecue): one list per occasion,
  // everyone enters what they bring under one of the list's categories. The
  // categories are a small JSON array on the list so the creator can adapt
  // them; an entry keeps its category label. The creator may leave the
  // instance without taking everybody's entries along, so the list keeps
  // living with an unknown creator; an entry belongs to its author alone.
  // `revision` grows with every change to the list or one of its entries, so
  // a client can tell which of two answers about the same list is newer.
  db.exec(`CREATE TABLE IF NOT EXISTS potluck_lists (
      id          TEXT PRIMARY KEY,
      event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      title       TEXT NOT NULL,
      notes       TEXT,
      starts_at   INTEGER,
      categories  TEXT NOT NULL,
      created_by  TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL,
      revision    INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS idx_potluck_lists_event ON potluck_lists(event_id, created_at);
    CREATE TABLE IF NOT EXISTS potluck_entries (
      id          TEXT PRIMARY KEY,
      list_id     TEXT NOT NULL REFERENCES potluck_lists(id) ON DELETE CASCADE,
      player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      category    TEXT NOT NULL,
      description TEXT NOT NULL,
      servings    INTEGER,
      tags        TEXT NOT NULL DEFAULT '',
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_potluck_entries_list ON potluck_entries(list_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_potluck_entries_player ON potluck_entries(player_id);`);
} });

runRegisteredMigrations();

// The active default-group role is the source of truth for instance admin
// rights. Reconcile on every startup; only actual changes are audited.
function reconcileInstanceAdmins(): void {
  const mismatches = db
    .prepare(
      `WITH derived AS (
         SELECT p.id, p.is_admin,
                CASE
                  WHEN p.is_test = 0 AND p.deactivated_at IS NULL AND gm.role IN ('owner', 'admin') THEN 1
                  ELSE 0
                END AS next_is_admin,
                COALESCE(gm.role, 'member') AS role
         FROM players p
         LEFT JOIN group_memberships gm
           ON gm.group_id = ? AND gm.player_id = p.id AND gm.status = 'active'
       )
       SELECT id, is_admin, next_is_admin, role
       FROM derived
       WHERE is_admin != next_is_admin`,
    )
    .all(DEFAULT_GROUP_ID) as Array<{ id: string; is_admin: number; next_is_admin: number; role: string }>;
  if (mismatches.length === 0) return;

  const update = db.prepare('UPDATE players SET is_admin = ? WHERE id = ?');
  const audit = db.prepare(
    `INSERT INTO admin_log (id, actor_player_id, group_id, action, target_type, target_id, details, created_at)
     VALUES (?, NULL, NULL, ?, 'player', ?, ?, ?)`,
  );
  db.transaction(() => {
    const now = Date.now();
    for (const mismatch of mismatches) {
      update.run(mismatch.next_is_admin, mismatch.id);
      audit.run(
        nanoid(),
        mismatch.next_is_admin ? 'admin_granted' : 'admin_revoked',
        mismatch.id,
        JSON.stringify({ via: 'group_role_reconciliation', role: mismatch.role }),
        now,
      );
    }
  })();
}

reconcileInstanceAdmins();

// createPushMuteTable() ensures the delivery tables push_mutes and kiosk_tokens
// (both also created inside v44) *outside* the version counter, on every start.
// This is a deliberate, documented idempotent exception to "all schema lives in
// a numbered migration": databases that recorded v44 in an older build — before
// those tables were part of v44's body — will never re-run v44, so a plain
// version step could not backfill them. Both statements are CREATE TABLE/INDEX
// IF NOT EXISTS, so re-running on an already-current database is a guaranteed
// no-op. It runs after runRegisteredMigrations() so the referenced groups table
// (created by v30) exists on a brand-new database.
createPushMuteTable();

function createPushMuteTable(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_mutes (
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
      muted_at INTEGER NOT NULL,
      PRIMARY KEY (group_id, player_id, event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_push_mutes_player ON push_mutes(player_id, group_id);
    CREATE TABLE IF NOT EXISTS kiosk_tokens (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      event_id TEXT REFERENCES events(id) ON DELETE CASCADE,
      label TEXT,
      created_by TEXT REFERENCES players(id) ON DELETE SET NULL,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_kiosk_tokens_group ON kiosk_tokens(group_id, revoked_at);
  `);
}

// Seed the games we actually play, once, on an empty database. Process-name
// mappings are best-effort defaults and can be edited later in the UI.
function seedGames(): void {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM games').get() as { n: number }).n;
  if (count > 0) return;

  const now = Date.now();
  const insertGame = db.prepare(
    `INSERT INTO games (id, name, icon, min_team_size, max_team_size, created_at, group_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertProc = db.prepare(
    `INSERT OR IGNORE INTO game_process_names (id, game_id, group_id, process_name) VALUES (?, ?, ?, ?)`,
  );

  const defaults: Array<{
    name: string;
    icon: string;
    min: number;
    max: number;
    procs: string[];
  }> = [
    { name: 'Counter-Strike 2', icon: '🔫', min: 1, max: 5, procs: ['cs2.exe'] },
    { name: 'Rocket League', icon: '🚗', min: 1, max: 3, procs: ['rocketleague.exe'] },
    { name: 'League of Legends', icon: '⚔️', min: 1, max: 5, procs: ['league of legends.exe', 'leagueclient.exe'] },
    { name: 'Warcraft III', icon: '🛡️', min: 1, max: 4, procs: ['warcraft iii.exe', 'war3.exe', 'warcraft3.exe'] },
    { name: 'Golf with your Friends', icon: '⛳', min: 1, max: 8, procs: ['golfwithyourfriends.exe'] },
  ];

  const seed = db.transaction(() => {
    for (const g of defaults) {
      const gameId = nanoid();
      insertGame.run(gameId, g.name, g.icon, g.min, g.max, now, DEFAULT_GROUP_ID);
      for (const p of g.procs) {
        insertProc.run(nanoid(), gameId, DEFAULT_GROUP_ID, p.toLowerCase());
      }
    }
  });
  seed();
}

seedGames();

// Seeds a games row for each built-in Arcade title so it can use the same
// live_status_games/play_sessions machinery as agent-tracked PC games (see
// arcade_key's comment on the games table above and arcade/arcadeTracking.ts).
// Runs on every startup (not just on an empty DB, unlike seedGames) and is
// idempotent per row via arcade_key, so it also backfills existing databases
// created before this feature.
export const ARCADE_GAME_DEFS = [
  { key: 'quiz', name: 'Gaming-Quiz', icon: '🧠' },
  { key: 'tetris', name: 'Tetris', icon: '🧩' },
  { key: 'scribble', name: 'Scribble', icon: '✏️' },
  { key: 'blobby', name: 'Blobby Volley', icon: '🏐' },
  { key: 'snake', name: 'Snake', icon: '🐍' },
  { key: 'battleship', name: 'Battleship', icon: '⚓' },
  { key: 'challenge-rush', name: 'Challenge Rush', icon: '🎯' },
  { key: 'chimp', name: 'Chimp Test', icon: '🐒' },
] as const;

function seedArcadeGames(): void {
  const now = Date.now();
  const existing = db.prepare('SELECT id FROM games WHERE arcade_key = ?');
  const insertGame = db.prepare(
    `INSERT INTO games (id, name, icon, min_team_size, max_team_size, created_at, status, arcade_key)
     VALUES (?, ?, ?, 2, 2, ?, 'catalog', ?)`,
  );
  const seed = db.transaction(() => {
    for (const g of ARCADE_GAME_DEFS) {
      if (existing.get(g.key)) continue;
      insertGame.run(nanoid(), g.name, g.icon, now, g.key);
    }
  });
  seed();
}
seedArcadeGames();

// One-time rename (August 2026): seedArcadeGames() above only ever inserts a
// missing arcade_key row, so it never renames a row an earlier startup already
// seeded as "Schiffe versenken". Applies the "Battleship" rename once, guarded
// by an app_state key, same pattern as cleanupCatalogGames() below.
function renameBattleshipArcadeGame(): void {
  const KEY = 'arcade_rename_battleship_2026_08';
  if (getState(KEY)) return;
  db.prepare("UPDATE games SET name = 'Battleship' WHERE arcade_key = 'battleship'").run();
  setState(KEY, String(Date.now()));
}
renameBattleshipArcadeGame();

function seedQuizQuestions(groupId: string): void {
  const count = (
    db.prepare('SELECT COUNT(*) AS n FROM quiz_questions WHERE group_id = ?').get(groupId) as { n: number }
  ).n;
  if (count > 0) return;

  const now = Date.now();
  const insert = db.prepare(
    `INSERT INTO quiz_questions (id, question, answers, category, difficulty, created_at, group_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    for (const q of DEFAULT_QUIZ_QUESTIONS) {
      insert.run(nanoid(), q.question, JSON.stringify(q.answers), q.category, q.difficulty, now, groupId);
    }
  })();
}

// Classic Warcraft III (The Frozen Throne) — deliberately not the generated
// "<title> gameplay trailer" search, which surfaces Reforged material.
const WARCRAFT3_TFT_TRAILER_URL =
  'https://www.youtube.com/results?search_query=Warcraft%203%20The%20Frozen%20Throne%20gameplay';

// One-time catalog revision (July 2026): seedCatalogGames() below only ever
// fills blank fields, so removals/renames from the planning sheet never reach
// a database that has already been seeded. This applies them once, guarded by
// an app_state key. Must run BEFORE seedCatalogGames(), otherwise the seed
// would insert the renamed titles as fresh rows next to the old ones.
function cleanupCatalogGames(): void {
  const KEY = 'catalog_cleanup_2026_07';
  if (getState(KEY)) return;

  const removedTitles = ['CS 1.5', 'CS 1.6', 'CS GO', 'Iron Harvest', 'Splitgate', 'Worms', 'Warcraft 3'];
  const renames: Array<{ from: string; to: string; platformUrl: string; trailerUrl: string }> = [
    {
      from: 'Star Wars Battlefront',
      to: 'Star Wars Battlefront 2',
      platformUrl: 'https://store.steampowered.com/app/1237950/STAR_WARS_Battlefront_II/',
      trailerUrl: 'https://www.youtube.com/results?search_query=Star%20Wars%20Battlefront%202%20gameplay%20trailer',
    },
    {
      from: 'Trackmania',
      to: 'TrackMania Nations Forever',
      platformUrl: 'https://store.steampowered.com/app/11020/TrackMania_Nations_Forever/',
      trailerUrl: 'https://www.youtube.com/results?search_query=TrackMania%20Nations%20Forever%20gameplay%20trailer',
    },
  ];

  const findByName = db.prepare('SELECT id FROM games WHERE name = ? COLLATE NOCASE');
  // Cascades to process names, skills, preferences, votes, matches via the
  // schema's ON DELETE clauses (foreign_keys pragma is ON).
  const deleteGame = db.prepare('DELETE FROM games WHERE name = ? COLLATE NOCASE');
  const applyRename = db.prepare('UPDATE games SET name = ?, platform_url = ?, trailer_url = ? WHERE id = ?');

  db.transaction(() => {
    // "Warcraft 3" (the NAS catalog duplicate) goes away; the tracked
    // "Warcraft III" row stays and gets the NAS platform + classic trailer.
    for (const title of removedTitles) deleteGame.run(title);

    for (const r of renames) {
      const source = findByName.get(r.from) as { id: string } | undefined;
      const target = findByName.get(r.to) as { id: string } | undefined;
      // Skip if the old title is gone or the new one already exists — an
      // admin got there first, and games.name must stay unique.
      if (!source || target) continue;
      applyRename.run(r.to, r.platformUrl, r.trailerUrl, source.id);
    }

    const warcraft = findByName.get('Warcraft III') as { id: string } | undefined;
    if (warcraft) {
      db.prepare('UPDATE games SET platform = ?, trailer_url = ? WHERE id = ?').run(
        'NAS',
        WARCRAFT3_TFT_TRAILER_URL,
        warcraft.id,
      );
    }

    setState(KEY, String(Date.now()));
  })();
}

// Seed the broader "could we play this?" pool directly into games (status
// 'catalog') from the shared planning sheet. Runs every start, not just on an
// empty database, since it also fills in platform/trailer for a title that
// already exists as a tracked game (e.g. "Rocket League") — COALESCE below
// only touches still-blank fields, so an admin's own edit is never reverted.
function seedCatalogGames(): void {
  const now = Date.now();
  const trailer = (title: string) =>
    `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} gameplay trailer`)}`;
  const defaults: Array<{ title: string; platform: string; platformUrl: string | null; trailerUrl?: string }> = [
    {
      title: 'Age of Empires 2',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/813780/Age_of_Empires_II_Definitive_Edition/',
    },
    {
      title: 'Age of Empires 4',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/1466860/Age_of_Empires_IV_Anniversary_Edition/',
    },
    { title: 'Among Us', platform: 'Steam', platformUrl: 'https://store.steampowered.com/app/945360/Among_Us/' },
    {
      title: 'Back 4 Blood',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/924970/Back_4_Blood/',
    },
    {
      title: 'C&C Generals',
      platform: 'EA',
      platformUrl: 'https://www.ea.com/games/command-and-conquer/command-and-conquer-generals',
    },
    {
      title: 'Call of Duty 4 - Modern Warfare',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/7940/Call_of_Duty_4_Modern_Warfare_2007/',
    },
    {
      title: 'Call of Duty II',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/2630/Call_of_Duty_2/',
    },
    { title: 'Chivalry 2', platform: 'Steam', platformUrl: 'https://store.steampowered.com/app/1824220/Chivalry_2/' },
    {
      title: 'Dawn of War',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/4570/Warhammer_40000_Dawn_of_War__Game_of_the_Year_Edition/',
    },
    { title: 'DOTA 2', platform: 'Steam', platformUrl: 'https://store.steampowered.com/app/570/Dota_2/' },
    { title: 'Fall Guys', platform: 'Epic', platformUrl: 'https://store.epicgames.com/p/fall-guys' },
    {
      title: 'Golf with your Friends',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/431240/Golf_With_Your_Friends/',
    },
    { title: 'GRID', platform: 'Steam', platformUrl: 'https://store.steampowered.com/search/?term=GRID' },
    {
      title: 'Halo Infinite',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/1240440/Halo_Infinite/',
    },
    {
      title: 'Hot Wheels Unleashed',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/1271700/HOT_WHEELS_UNLEASHED/',
    },
    {
      title: 'Jedi Knight II',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/6030/STAR_WARS_Jedi_Knight_II_Jedi_Outcast/',
    },
    { title: 'League of Legends', platform: 'Riot', platformUrl: 'https://www.leagueoflegends.com/' },
    { title: 'Rocket League', platform: 'Epic', platformUrl: 'https://store.epicgames.com/p/rocket-league' },
    {
      title: 'Sea of Thieves',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/1172620/Sea_of_Thieves_2024_Edition/',
    },
    {
      title: 'Star Wars Battlefront 2',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/1237950/STAR_WARS_Battlefront_II/',
    },
    { title: 'Starcraft 2', platform: 'Battle.net', platformUrl: 'https://starcraft2.blizzard.com/' },
    {
      title: 'Team Fortress 2',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/440/Team_Fortress_2/',
    },
    {
      title: 'TrackMania Nations Forever',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/11020/TrackMania_Nations_Forever/',
    },
    {
      title: 'Tricky Towers',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/437920/Tricky_Towers/',
    },
    {
      title: 'Ultimate Chicken Horse',
      platform: 'Steam',
      platformUrl: 'https://store.steampowered.com/app/386940/Ultimate_Chicken_Horse/',
    },
    { title: 'UT2003', platform: 'NAS', platformUrl: null },
    { title: 'UT2004', platform: 'NAS', platformUrl: null },
    // The classic The Frozen Throne install from the NAS, not Reforged — hence
    // the explicit trailer override instead of the generated title search.
    { title: 'Warcraft III', platform: 'NAS', platformUrl: null, trailerUrl: WARCRAFT3_TFT_TRAILER_URL },
    { title: 'Wreckfest', platform: 'Steam', platformUrl: 'https://store.steampowered.com/app/228380/Wreckfest/' },
  ];

  // This shared planning-sheet seed only ever targeted the migrated start
  // group; keeping the lookup/insert scoped to it makes that intent explicit
  // within the retained group_id schema.
  const findByName = db.prepare('SELECT id FROM games WHERE name = ? COLLATE NOCASE AND group_id = ?');
  const insertGame = db.prepare(
    `INSERT INTO games (id, name, icon, min_team_size, max_team_size, created_at, platform, platform_url, trailer_url, status, group_id)
     VALUES (?, ?, '🎮', 1, 5, ?, ?, ?, ?, 'catalog', ?)`,
  );
  const fillMissing = db.prepare(
    `UPDATE games SET platform = COALESCE(platform, ?), platform_url = COALESCE(platform_url, ?), trailer_url = COALESCE(trailer_url, ?) WHERE id = ?`,
  );

  db.transaction(() => {
    for (const g of defaults) {
      const trailerUrl = g.trailerUrl ?? trailer(g.title);
      const existing = findByName.get(g.title, DEFAULT_GROUP_ID) as { id: string } | undefined;
      if (existing) {
        fillMissing.run(g.platform, g.platformUrl, trailerUrl, existing.id);
      } else {
        insertGame.run(nanoid(), g.title, now, g.platform, g.platformUrl, trailerUrl, DEFAULT_GROUP_ID);
      }
    }
  })();
}

function seedScribbleWords(groupId: string): void {
  const count = (
    db.prepare('SELECT COUNT(*) AS n FROM scribble_words WHERE group_id = ?').get(groupId) as { n: number }
  ).n;
  if (count > 0) return;

  const now = Date.now();
  const insert = db.prepare(
    'INSERT INTO scribble_words (id, word, difficulty, created_at, group_id) VALUES (?, ?, ?, ?, ?)',
  );
  db.transaction(() => {
    for (const w of DEFAULT_SCRIBBLE_WORDS) {
      insert.run(nanoid(), w.word, w.difficulty, now, groupId);
    }
  })();
}

export function seedArcadeContentForGroup(groupId: string): void {
  seedQuizQuestions(groupId);
  seedScribbleWords(groupId);
}

for (const group of db.prepare('SELECT id FROM groups').all() as Array<{ id: string }>) {
  seedArcadeContentForGroup(group.id);
}
cleanupCatalogGames();
seedCatalogGames();

// Keep the historical "außerhalb von Events" sentinel available only so old
// databases and migrations can still be read safely. Product code rejects it
// as a workspace and never writes new fachliche data into it.
function seedOutsideEventsEvent(): void {
  const exists = db.prepare('SELECT 1 FROM events WHERE id = ?').get(OUTSIDE_EVENTS_ID);
  if (exists) return;
  db.prepare(
    `INSERT INTO events
       (id, name, starts_at, ends_at, location, description, tracking_enabled, ended_at, group_id, status)
     VALUES (?, ?, ?, NULL, NULL, NULL, 0, NULL, ?, 'published')`,
  ).run(OUTSIDE_EVENTS_ID, 'Außerhalb von Events', Date.now(), DEFAULT_GROUP_ID);
}

seedOutsideEventsEvent();
