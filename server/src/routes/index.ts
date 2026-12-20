// Aggregates all feature routers under /api. Feature routers are added here as
// they are built (players, games, skills, live, votes, matches).

import { Router, type Request } from 'express';
import { pointsRouter } from './points';
import { playersRouter } from './players';
import { gamesRouter } from './games';
import { skillsRouter } from './skills';
import { preferencesRouter } from './preferences';
import { liveRouter } from './live';
import { matchmakingRouter } from './matchmaking';
import { votesRouter } from './votes';
import { matchesRouter } from './matches';
import { leaderboardRouter } from './leaderboard';
import { statsRouter } from './stats';
import { analyticsRouter } from './analytics';
import { eventsRouter } from './events';
import { eventDatePollsRouter } from './eventDatePolls';
import { tournamentsRouter } from './tournaments';
import { qrcodeRouter } from './qrcode';
import { exportRouter } from './export';
import { hallOfFameRouter } from './hallOfFame';
import { seatingRouter } from './seating';
import { digestRouter } from './digest';
import { myTodosRouter } from './myTodos';
import { pushRouter } from './push';
import { agentDownloadRouter } from './agentDownload';
import { draftRouter } from './draft';
import { broadcastsRouter } from './broadcasts';
import { infoBoardRouter } from './infoBoard';
import { foodOrdersRouter } from './foodOrders';
import { potluckRouter } from './potluck';
import { checklistRouter } from './checklist';
import { quizRouter } from './quiz';
import { arcadeRouter } from './arcade';
import { arrivalsRouter } from './arrivals';
import { adminRouter } from './admin';
import { backupRouter } from './backup';
import { authRouter } from './auth';
import { kioskAccessRouter } from './kioskAccess';
import { newstickerRouter } from './newsticker';
import { resultsRouter } from './results';
import { groupsRouter } from './groups';
import { pingsRouter } from './pings';
import { musicRouter } from './music';
import { musicControllerRouter } from '../musicController';
import { onboardingRouter } from './onboarding';
import { feedbackRouter } from './feedback';
import { privacyRouter } from './privacy';
import { requireUser } from '../sessions';
import { config } from '../config';
import { extractToken } from '../auth';
import { requireConfiguredGroupMembership } from '../groupAuthorization';
import { getGroup } from '../groups';
import { BASE_EVENT_ID, DEFAULT_GROUP_ID } from '../db';
import { resolveKioskToken } from '../kioskTokens';
import {
  getOrRepairActiveEvent,
  getSelectableEvent,
  setActiveEventForPlayer,
  type EventContextEvent,
} from '../eventContext';
import { broadcast, Events, switchPlayerEventScope } from '../realtime';
import { clearPlayerLiveStatus, getLiveBoard } from '../liveStatus';
import { getEnabledEventFeatures, requireActiveEventFeatureMutation } from '../eventFeatures';
import { includesTestEvents } from '../testDataVisibility';

export const apiRouter = Router();

// Simple health check, handy for uptime monitoring on the cloud host.
apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, time: Date.now() });
});

apiRouter.use('/auth', authRouter);
apiRouter.use('/kiosk', kioskAccessRouter);

// The dedicated playback device is intentionally not a Respawn player. It
// authenticates with its own paired controller token and therefore reaches
// only this narrow command channel before browser/user authentication.
apiRouter.use('/music/controller', musicControllerRouter);

// Every browser-facing feature API is behind the verified session. Health and
// the anonymous auth flows above stay public.
const KIOSK_GET_PATHS = [
  /^\/live\/?$/,
  /^\/votes\/?$/,
  /^\/votes\/kiosk\/?$/,
  /^\/leaderboard\/?$/,
  /^\/tournaments(?:\/[^/]+)?\/?$/,
  /^\/food-orders\/?$/,
  /^\/music\/kiosk\/?$/,
  /^\/newsticker\/?$/,
  /^\/results\/feed\/?$/,
  /^\/results\/points\/?$/,
  // The dashboard loads the latest group-wide banner alongside the other
  // read-only views; without this a token-only kiosk 401s on the whole
  // Promise.all refresh. getLastPushLogEntry only returns 'all'-audience
  // entries, so no personal push content is exposed.
  /^\/push\/last\/?$/,
];

// The shared-screen credential is read-only except for this single recovery
// command. It cannot start or control a Jam: the handler only retargets the
// already active session to a Spotify device with the exact previous name.
// This lets a reloaded kiosk restore its own short-lived Web Playback device
// id without granting the kiosk any of the participant mutation surface.
const KIOSK_RECOVERY_PATH = /^\/music\/sessions\/device\/?$/;

function kioskRouteAllowed(method: string, pathname: string): boolean {
  if (method === 'GET') return KIOSK_GET_PATHS.some((pattern) => pattern.test(pathname));
  return method === 'PATCH' && KIOSK_RECOVERY_PATH.test(pathname);
}

apiRouter.use((req, res, next) => {
  const kioskAccess =
    req.header('x-kiosk-mode') === '1' &&
    Boolean(config.kioskToken || resolveKioskToken(extractToken(req))) &&
    (extractToken(req) === config.kioskToken || Boolean(resolveKioskToken(extractToken(req)))) &&
    kioskRouteAllowed(req.method, req.path);
  if (kioskAccess) {
    const tokenScope = resolveKioskToken(extractToken(req));
    const groupId = tokenScope?.groupId ?? DEFAULT_GROUP_ID;
    const requestedGroup = req.headers['x-group-id'];
    if (tokenScope && typeof requestedGroup === 'string' && requestedGroup !== groupId) {
      return res.status(404).json({ error: 'Broadcast-Token ist für diese Community nicht freigegeben.' });
    }
    // resolveKioskToken already rejects a DB token whose group is archived;
    // the installation-wide env token has no such row, so re-check the
    // resolved group here — otherwise an env-token kiosk keeps reading an
    // archived group's data long after the socket path stopped delivering it.
    const group = getGroup(groupId);
    if (!group || group.archived_at !== null) {
      return res.status(404).json({ error: 'Broadcast-Community ist nicht verfügbar.' });
    }
    const kioskEventId = tokenScope?.eventId ?? BASE_EVENT_ID;
    req.query.eventId = kioskEventId;
    req.group = group;
    req.kioskScope = { groupId, eventId: kioskEventId };
    return next();
  }
  requireUser(req, res, next);
});

// Resolves req.group for every feature route below (the group-scoped data
// added in Phase 5c reads it directly), skipping re-resolution when the
// kiosk branch above already set it.
apiRouter.use((req, res, next) => {
  if (req.group) return next();
  requireConfiguredGroupMembership(req, res, next);
});

// GET /api/me - the logged-in account, per the real per-user login system
// (see docs/KONZEPT-USER-MANAGEMENT.md).
function serializeActiveEvent(event: EventContextEvent) {
  return {
    id: event.id,
    name: event.name,
    startsAt: event.starts_at,
    endsAt: event.ends_at,
    status: event.status,
    isBase: event.id === BASE_EVENT_ID,
    eventType: event.event_type_key,
    presetVersion: event.preset_version,
    enabledFeatures: getEnabledEventFeatures(event.id),
    isTest: Boolean(event.is_test),
  };
}

function visibleActiveEvent(req: Request): EventContextEvent {
  const activeEvent = getOrRepairActiveEvent(req.player!.id);
  if (includesTestEvents(req) || !activeEvent.is_test) return activeEvent;
  const baseEvent = getSelectableEvent(BASE_EVENT_ID);
  if (!baseEvent) throw new Error('Configured base event is missing or unavailable.');
  return baseEvent;
}

apiRouter.get('/me', requireUser, (req, res) => {
  const p = req.player!;
  const activeEvent = visibleActiveEvent(req);
  res.json({
    id: p.id,
    name: p.name,
    color: p.color,
    avatar: p.avatar,
    isAdmin: Boolean(p.is_admin),
    isTest: Boolean(p.is_test),
    activeEventId: activeEvent.id,
  });
});

// The selected workspace is account-wide rather than tab-local. Switching is
// limited to open events for which the account is an accepted participant.
apiRouter.get('/me/active-event', requireUser, (req, res) => {
  res.json(serializeActiveEvent(visibleActiveEvent(req)));
});

apiRouter.put('/me/active-event', requireUser, (req, res) => {
  const { eventId } = req.body ?? {};
  if (typeof eventId !== 'string' || !eventId) {
    return res.status(400).json({ error: 'eventId ist erforderlich.' });
  }
  const previousEvent = getOrRepairActiveEvent(req.player!.id);
  const event = setActiveEventForPlayer(req.player!.id, eventId);
  if (!event) return res.status(404).json({ error: 'Event nicht gefunden oder nicht freigegeben.' });
  if (event.is_test && !includesTestEvents(req)) {
    setActiveEventForPlayer(req.player!.id, previousEvent.id);
    return res.status(404).json({ error: 'Event nicht gefunden oder nicht freigegeben.' });
  }
  if (previousEvent.id !== event.id) {
    clearPlayerLiveStatus(req.player!.id, Date.now(), previousEvent.id);
    if (previousEvent.group_id) {
      broadcast(Events.liveStatusChanged, getLiveBoard(previousEvent.group_id, previousEvent.id), {
        groupId: previousEvent.group_id,
        eventId: previousEvent.id,
      });
    }
  }
  switchPlayerEventScope(req.player!.id, event.group_id!, event.id);
  return res.json(serializeActiveEvent(event));
});

apiRouter.use('/me/onboarding', onboardingRouter);
apiRouter.use('/me/todos', requireUser, myTodosRouter);
apiRouter.use('/privacy', privacyRouter);
apiRouter.use('/feedback', feedbackRouter);

apiRouter.use('/groups', groupsRouter);

apiRouter.use('/players', playersRouter);
apiRouter.use('/games', requireActiveEventFeatureMutation('games'), gamesRouter);
apiRouter.use('/skills', requireActiveEventFeatureMutation('games'), skillsRouter);
apiRouter.use('/preferences', requireActiveEventFeatureMutation('games'), preferencesRouter);
apiRouter.use('/live', requireActiveEventFeatureMutation('tracking'), liveRouter);
apiRouter.use('/matchmaking', requireActiveEventFeatureMutation('competition'), matchmakingRouter);
apiRouter.use('/votes', requireActiveEventFeatureMutation('games'), votesRouter);
apiRouter.use('/matches', requireActiveEventFeatureMutation('competition'), matchesRouter);
apiRouter.use('/points', pointsRouter);
apiRouter.use('/leaderboard', leaderboardRouter);
apiRouter.use('/stats', statsRouter);
apiRouter.use('/analytics', analyticsRouter);
apiRouter.use('/events', eventsRouter);
apiRouter.use('/events/:eventId/polls', eventDatePollsRouter);
apiRouter.use('/tournaments', requireActiveEventFeatureMutation('competition'), tournamentsRouter);
apiRouter.use('/qrcode', qrcodeRouter);
apiRouter.use('/export', exportRouter);
apiRouter.use('/hall-of-fame', hallOfFameRouter);
apiRouter.use('/seating', requireActiveEventFeatureMutation('seating'), seatingRouter);
apiRouter.use('/pings', requireActiveEventFeatureMutation('games'), pingsRouter);
apiRouter.use('/digest', digestRouter);
apiRouter.use('/push', pushRouter);
apiRouter.use('/agent-download', requireActiveEventFeatureMutation('tracking'), agentDownloadRouter);
apiRouter.use('/draft', requireActiveEventFeatureMutation('competition'), draftRouter);
apiRouter.use('/broadcasts', broadcastsRouter);
apiRouter.use('/newsticker', newstickerRouter);
apiRouter.use('/results', resultsRouter);
apiRouter.use('/info', infoBoardRouter);
apiRouter.use('/food-orders', requireActiveEventFeatureMutation('food'), foodOrdersRouter);
apiRouter.use('/potluck', requireActiveEventFeatureMutation('food'), potluckRouter);
// Packliste and To-Dos are two switchable areas now, so the router guards
// them separately (see checklist.ts) instead of putting one feature in front
// of both.
apiRouter.use('/checklist', checklistRouter);
apiRouter.use('/quiz', requireActiveEventFeatureMutation('arcade'), quizRouter);
apiRouter.use('/arcade', requireActiveEventFeatureMutation('arcade'), arcadeRouter);
apiRouter.use('/arrivals', requireActiveEventFeatureMutation('travel'), arrivalsRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/backup', backupRouter);
apiRouter.use('/music', requireActiveEventFeatureMutation('music'), musicRouter);
