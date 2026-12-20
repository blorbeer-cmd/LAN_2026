// Static source of truth for every route. Render functions and cache handlers
// are attached in viewRegistry.js, while labels, sections, permissions, icons,
// search/navigation metadata and lifecycle dependencies stay data-only here.

const CORE_REALTIME_EVENTS = Object.freeze({
  players: 'players:changed',
  games: 'games:changed',
  skills: 'skills:changed',
  leaderboard: 'leaderboard:changed',
  events: 'events:changed',
});

// `inPlaceLocalRoutes` distinguishes the two shapes a local route can have.
// The default is a sub-page: the route replaces what the view shows (the
// tournament list becoming a tournament board), so it enters like any other
// screen. A view opts in here when its local routes only refine the page that
// is already on screen, leaving the control that switches them in place.
function defineView(definition) {
  return Object.freeze({
    area: 'core',
    requiresRole: null,
    eventFeature: null,
    inPlaceLocalRoutes: false,
    ...definition,
    lifecycle: Object.freeze({
      eventScoped: false,
      invalidateOn: Object.freeze([]),
      refreshOn: Object.freeze([]),
      preserveState: true,
      ...(definition.lifecycle ?? {}),
    }),
  });
}

function search(category, description, aliases, priority) {
  return Object.freeze({ category, description, aliases, priority });
}

function desktopNavigation(group, order, {
  eventTypes = ['lan', 'general', 'group'],
  label,
  iconKey,
} = {}) {
  return Object.freeze({ group, order, eventTypes: Object.freeze(eventTypes), label, iconKey });
}

// Tips, closing and reopening only change the points snapshot. Views that
// show betting state redraw from it; nothing else refetches.
const BETTING_CHANGED = 'betting:changed';

const REFRESH_ON = Object.freeze({
  home: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.skills, CORE_REALTIME_EVENTS.leaderboard, CORE_REALTIME_EVENTS.events],
  matchmaking: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.skills, CORE_REALTIME_EVENTS.leaderboard, BETTING_CHANGED],
  votes: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games],
  leaderboard: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.leaderboard],
  analytics: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.leaderboard, CORE_REALTIME_EVENTS.events],
  profile: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.skills, CORE_REALTIME_EVENTS.events],
  tournaments: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.skills, CORE_REALTIME_EVENTS.leaderboard, BETTING_CHANGED],
  hallOfFame: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.leaderboard, CORE_REALTIME_EVENTS.events],
  seating: [CORE_REALTIME_EVENTS.players],
  myStats: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.leaderboard, CORE_REALTIME_EVENTS.events],
  points: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.leaderboard, CORE_REALTIME_EVENTS.events, BETTING_CHANGED],
  pointsAdmin: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.leaderboard, CORE_REALTIME_EVENTS.events, BETTING_CHANGED],
  broadcast: [CORE_REALTIME_EVENTS.players],
  foodOrders: [CORE_REALTIME_EVENTS.players],
  checklist: [CORE_REALTIME_EVENTS.players],
  checklistPacking: [CORE_REALTIME_EVENTS.players],
  gameCatalog: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.skills, CORE_REALTIME_EVENTS.leaderboard],
  // The times table renders the accepted participant set from the event
  // snapshot, so invitation acceptance/withdrawal changes this view even when
  // the arrivals endpoint itself emits no signal.
  arrivals: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.events],
  events: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.events],
  admin: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.events],
  adminFeatureUsage: [CORE_REALTIME_EVENTS.players],
});

function lifecycle(view, options = {}) {
  const invalidateOn = [...(options.invalidateOn ?? [])];
  if (options.eventScoped) invalidateOn.push('event-context:changed');
  if (options.reconnect) invalidateOn.push('connection:restored');
  return Object.freeze({
    eventScoped: options.eventScoped ?? false,
    invalidateOn: Object.freeze([...new Set(invalidateOn)]),
    refreshOn: Object.freeze(REFRESH_ON[view] ?? []),
    preserveState: options.preserveState ?? true,
  });
}

export const SECTION_MANIFEST = Object.freeze({
  insights: Object.freeze({ label: 'Auswertung', iconKey: 'trophy' }),
  orga: Object.freeze({
    label: 'Orga',
    iconKey: 'clipboard',
    navigation: Object.freeze({ more: Object.freeze({ eventTypes: Object.freeze(['lan', 'group']), order: 5 }) }),
  }),
});

export const VIEW_MANIFEST = Object.freeze({
  home: defineView({
    label: 'Home', iconKey: 'house',
    search: search('Bereich', 'Aktuelles, Live-Status und Überblick', 'start übersicht dashboard', 100),
    navigation: Object.freeze({
      bottom: Object.freeze({
        lan: Object.freeze({ order: 0, ariaLabel: 'Home' }),
        general: Object.freeze({ order: 0, ariaLabel: 'Home' }),
        group: Object.freeze({ order: 0, ariaLabel: 'Home' }),
      }),
      desktop: desktopNavigation('start', 0),
    }),
    lifecycle: lifecycle('home', { eventScoped: true, reconnect: true, invalidateOn: [
      CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.skills,
      'live:changed', 'tournaments:changed', 'push:sent', 'foodOrders:changed',
      'arcade:lobbies-changed', 'visibility:changed',
      CORE_REALTIME_EVENTS.events, 'votes:changed', 'checklist:changed', 'arrivals:changed',
    ] }),
  }),
  matchmaking: defineView({
    label: 'Match', iconKey: 'scale', eventFeature: 'competition',
    search: search('Match', 'Auslosen, Captain Draft und Historie', 'match wettkampf teams auslosen matchmaking captain draft kraft team-historie ergebnis-historie', 98),
    navigation: Object.freeze({
      bottom: Object.freeze({
        lan: Object.freeze({ order: 1, label: 'Match', ariaLabel: 'Match: Teams und Turniere', iconKey: 'tournaments' }),
        group: Object.freeze({ order: 1, label: 'Match', ariaLabel: 'Match: Teams und Turniere', iconKey: 'tournaments' }),
      }),
      desktop: desktopNavigation('lan', 0, { eventTypes: ['lan', 'group'], label: 'Match', iconKey: 'tournaments' }),
    }),
    lifecycle: lifecycle('matchmaking', { eventScoped: true, reconnect: true, invalidateOn: [
      CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.leaderboard,
      'matchmaking:generated', 'matchmaking:draws-changed', 'draft:changed', 'tournaments:changed',
    ] }),
  }),
  votes: defineView({
    label: 'Vote', iconKey: 'vote', eventFeature: 'games',
    search: search('Bereich', 'Gemeinsam das nächste Spiel wählen', 'abstimmung voting punkte spielwahl', 97),
    navigation: Object.freeze({
      bottom: Object.freeze({
        lan: Object.freeze({ order: 2, ariaLabel: 'Abstimmung' }),
        group: Object.freeze({ order: 2, ariaLabel: 'Abstimmung' }),
      }),
      desktop: desktopNavigation('lan', 1, { eventTypes: ['lan', 'group'] }),
    }),
    lifecycle: lifecycle('votes', { eventScoped: true, reconnect: true, invalidateOn: ['votes:closed'] }),
  }),
  leaderboard: defineView({
    label: 'Rangliste', section: 'insights', sectionOrder: 0, iconKey: 'trophy', requiresRole: 'admin', deniedView: 'foodOrders', eventFeature: 'tracking',
    search: search('Auswertung', 'Ergebnisse, Punkte und Platzierungen', 'auswertung rang leaderboard ergebnis match', 96),
    lifecycle: lifecycle('leaderboard', { eventScoped: true }),
  }),
  points: defineView({
    label: 'LAN-Punkte', iconKey: 'trophy', requiresPoints: true,
    search: search('Bereich', 'Punktekonto, Verlauf, Sieger tippen und LAN-Rangliste', 'punkte wetten tippen guthaben journal belohnung', 95),
    navigation: Object.freeze({
      more: Object.freeze({ eventTypes: Object.freeze(['lan']), order: 1 }),
      desktop: desktopNavigation('lan', 3, { eventTypes: ['lan'] }),
    }),
    lifecycle: lifecycle('points', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.leaderboard, 'checklist:changed', 'tournaments:changed', 'matchmaking:draws-changed'] }),
  }),
  pointsAdmin: defineView({
    label: 'LAN-Punkte verwalten', iconKey: 'trophy', requiresRole: 'admin', deniedView: 'points',
    search: search('Admin', 'Punkte aktivieren, Budget, Buchungen und Endwertung verwalten', 'punkte budget grundstock entziehen', 70),
    lifecycle: lifecycle('pointsAdmin', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.leaderboard, 'checklist:changed'] }),
  }),
  // Deliberately not an Orga tab. Orga organises work *inside* the selected
  // workspace; this view picks and creates the workspaces themselves, so it
  // sits one level up: first entry in "Mehr", in the desktop rail's pinned
  // utility area and reachable straight from the topbar switcher.
  events: defineView({
    label: 'Events & Gruppen', iconKey: 'calendar',
    search: search('Bereich', 'Events und Gruppen anlegen, Spiele-Tracking und Teilnehmer verwalten', 'orga einstellungen setup konfiguration tracking teilnehmer einladung gruppe', 85),
    navigation: Object.freeze({
      more: Object.freeze({ eventTypes: Object.freeze(['lan', 'general', 'group']), order: 0 }),
      desktop: desktopNavigation('utility', 0),
    }),
    lifecycle: lifecycle('events'),
  }),
  eventPolls: defineView({
    label: 'Umfragen', section: 'orga', sectionOrder: 0, iconKey: 'vote',
    search: search('Orga', 'Zeitraum, Ort, Dauer und Budget gemeinsam planen', 'orga umfrage termin ort unterkunft dauer budget planung interessiert', 86),
    navigation: Object.freeze({
      bottom: Object.freeze({
        general: Object.freeze({ order: 4, labelBreakAfter: 6, ariaLabel: 'Umfragen' }),
      }),
      desktop: desktopNavigation('orga', 1),
    }),
    lifecycle: lifecycle('eventPolls', { eventScoped: true, invalidateOn: [CORE_REALTIME_EVENTS.events] }),
  }),
  kiosk: defineView({
    label: 'Broadcast', iconKey: 'monitor', requiresRole: 'admin', eventFeature: 'kiosk',
    search: search('Bereich', 'Broadcast-Ansicht öffnen', 'admin einstellungen tv bildschirm dashboard kiosk broadcast-ansicht', 62),
  }),
  analytics: defineView({
    label: 'Statistiken', section: 'insights', sectionOrder: 1, iconKey: 'chart', requiresRole: 'admin', deniedView: 'foodOrders', eventFeature: 'tracking',
    search: search('Auswertung', 'Awards und gemeinsame Statistiken', 'auswertung auswertungen analytics statistik awards spielzeit', 64),
    lifecycle: lifecycle('analytics', { eventScoped: true }),
  }),
  profile: defineView({
    label: 'Mein Profil', iconKey: 'circleUser',
    search: search('Bereich', 'Profil, Agent und Push-Benachrichtigungen', 'account ich agent benachrichtigung', 90),
    navigation: Object.freeze({
      more: Object.freeze({ eventTypes: Object.freeze(['lan', 'general', 'group']), order: 1 }),
      desktop: desktopNavigation('utility', 2),
    }),
    lifecycle: lifecycle('profile', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.events] }),
  }),
  tournaments: defineView({
    label: 'Turniere', iconKey: 'swords', eventFeature: 'competition',
    lifecycle: lifecycle('tournaments', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.leaderboard, 'tournaments:changed'] }),
  }),
  hallOfFame: defineView({
    label: 'Hall of Fame', section: 'insights', sectionOrder: 2, iconKey: 'landmark', requiresRole: 'admin', deniedView: 'foodOrders', eventFeature: 'tracking',
    search: search('Auswertung', 'Champions vergangener Events', 'auswertung champions sieger historie ruhmeshalle', 61),
    lifecycle: lifecycle('hallOfFame', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.leaderboard, CORE_REALTIME_EVENTS.events] }),
  }),
  seating: defineView({
    label: 'Sitzplan', iconKey: 'armchair', requiresRole: 'admin', eventFeature: 'seating',
    search: search('Bereich', 'Plätze und sichtbare Monitore verwalten', 'sitzplatz tisch monitore nachbarn', 67),
    lifecycle: lifecycle('seating', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.players, 'visibility:changed'] }),
  }),
  myStats: defineView({
    label: 'Meine Statistiken', iconKey: 'chart', eventFeature: 'tracking',
    search: search('Bereich', 'Eigene Spielzeit und persönliche Werte', 'stats spielzeit auswertung', 80),
    lifecycle: lifecycle('myStats', { eventScoped: true }),
  }),
  more: defineView({
    label: 'Mehr', iconKey: 'menu',
    search: search('Bereich', 'Alle weiteren Bereiche und Tools', 'menü tools', 95),
    navigation: Object.freeze({
      bottom: Object.freeze({
        lan: Object.freeze({ order: 5, ariaLabel: 'Mehr' }),
        general: Object.freeze({ order: 5, ariaLabel: 'Mehr' }),
        group: Object.freeze({ order: 5, ariaLabel: 'Mehr' }),
      }),
    }),
  }),
  broadcast: defineView({
    label: 'Durchsage', iconKey: 'megaphone',
    search: search('Bereich', 'Eine Mitteilung an alle Geräte senden', 'ansage nachricht push kiosk', 63),
    navigation: Object.freeze({
      more: Object.freeze({ eventTypes: Object.freeze(['lan', 'general', 'group']), order: 4 }),
      desktop: desktopNavigation('other', 0),
    }),
    lifecycle: lifecycle('broadcast', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.players, 'broadcast:new', 'broadcasts:changed'] }),
  }),
  foodOrders: defineView({
    label: 'Essen', iconKey: 'hamburger', eventFeature: 'food',
    search: search('Bereich', 'Sammelbestellungen und Mitbring-Listen', 'bestellung food pizza lieferdienst mitbringen buffet grillen salat', 68),
    navigation: Object.freeze({
      bottom: Object.freeze({
        lan: Object.freeze({ order: 3, ariaLabel: 'Essen: Sammelbestellungen koordinieren', id: 'nav-food-orders' }),
        group: Object.freeze({ order: 3, ariaLabel: 'Essen: Sammelbestellungen koordinieren', id: 'nav-food-orders' }),
      }),
      more: Object.freeze({ eventTypes: Object.freeze(['general']), order: 6 }),
      desktop: desktopNavigation('orga', 5),
    }),
    lifecycle: lifecycle('foodOrders', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.players, 'foodOrders:changed'] }),
  }),
  checklist: defineView({
    label: 'To-Do', section: 'orga', sectionOrder: 3, iconKey: 'listChecks', eventFeature: 'tasks',
    search: search('Orga', 'Aufgaben und Mitbring-Anfragen der Community', 'orga checkliste todo aufgabe anfrage mitbringen', 66),
    navigation: Object.freeze({
      bottom: Object.freeze({
        general: Object.freeze({ order: 3, ariaLabel: 'To-Do' }),
      }),
      desktop: desktopNavigation('orga', 4),
    }),
    lifecycle: lifecycle('checklist', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.players, 'checklist:changed'] }),
  }),
  checklistPacking: defineView({
    label: 'Packliste', section: 'orga', sectionOrder: 2, iconKey: 'clipboard', eventFeature: 'packing',
    search: search('Orga', 'Persönliche Packliste für die LAN', 'orga checkliste packen mitnehmen', 66),
    navigation: Object.freeze({
      bottom: Object.freeze({ general: Object.freeze({ order: 2, ariaLabel: 'Packliste' }) }),
      desktop: desktopNavigation('orga', 3, { eventTypes: ['lan', 'general'] }),
    }),
    lifecycle: lifecycle('checklistPacking', { eventScoped: true }),
  }),
  gameCatalog: defineView({
    label: 'Spiele', iconKey: 'gamepad', eventFeature: 'games',
    search: search('Bereich', 'Bock, Skill und Spielekatalog', 'games katalog bewertung skill bock', 75),
    navigation: Object.freeze({
      bottom: Object.freeze({
        lan: Object.freeze({ order: 4, ariaLabel: 'Spiele' }),
        group: Object.freeze({ order: 4, ariaLabel: 'Spiele' }),
      }),
      desktop: desktopNavigation('lan', 2, { eventTypes: ['lan', 'group'] }),
    }),
    lifecycle: lifecycle('gameCatalog', { reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.games, CORE_REALTIME_EVENTS.skills, CORE_REALTIME_EVENTS.leaderboard] }),
  }),
  arrivals: defineView({
    label: 'An- & Abreise', section: 'orga', sectionOrder: 1, iconKey: 'van', eventFeature: 'travel',
    search: search('Orga', 'Zeiten und Fahrgemeinschaften planen', 'orga anreise abreise ankunft abfahrt fahrt carpool', 65),
    navigation: Object.freeze({
      bottom: Object.freeze({ general: Object.freeze({ order: 1, label: 'An & Abreise', ariaLabel: 'An- und Abreise' }) }),
      desktop: desktopNavigation('orga', 2, { eventTypes: ['lan', 'general'] }),
    }),
    lifecycle: lifecycle('arrivals', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.players, CORE_REALTIME_EVENTS.events, 'arrivals:changed'] }),
  }),
  admin: defineView({
    label: 'Admin', iconKey: 'shield', requiresRole: 'admin',
    search: search('Bereich', 'Einladungslink, Sitzplan, Backup, Test-Spieler, Rechte und Diagnose', 'moderation verwaltung diagnose einladung invite sitzplan backup', 60),
    navigation: Object.freeze({
      more: Object.freeze({ eventTypes: Object.freeze(['lan', 'general', 'group']), order: 2 }),
      desktop: desktopNavigation('utility', 1),
    }),
    lifecycle: lifecycle('admin', { eventScoped: true, reconnect: true, invalidateOn: [CORE_REALTIME_EVENTS.events, 'groups:changed'] }),
  }),
  adminFeatureUsage: defineView({
    label: 'Nutzungsauswertung', iconKey: 'chart', requiresRole: 'admin', deniedView: 'foodOrders',
    lifecycle: lifecycle('adminFeatureUsage', { eventScoped: true }),
  }),
  adminFeedback: defineView({ label: 'Feedback', iconKey: 'messageSquare', requiresRole: 'admin', deniedView: 'foodOrders' }),
  music: defineView({
    label: 'Jam', iconKey: 'music', eventFeature: 'music',
    search: search('Bereich', 'Spotify-Titel und Playlists gemeinsam abspielen', 'spotify musik songs playlist queue warteschlange', 64),
    navigation: Object.freeze({
      more: Object.freeze({ eventTypes: Object.freeze(['lan', 'general', 'group']), order: 5 }),
      desktop: desktopNavigation('other', 2),
    }),
    lifecycle: lifecycle('music', { eventScoped: true, reconnect: true, invalidateOn: ['music:changed', 'visibility:changed'] }),
  }),
  arcade: defineView({
    area: 'arcade', label: 'Arcade', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/arcade.js', exportName: 'renderArcade',
    // Picking a game only reveals its lobby below the tile grid, which itself
    // stays put — see the Arcade section of DESIGN_SYSTEM.md.
    inPlaceLocalRoutes: true,
    search: search('Bereich', 'Minigame-Lobbies öffnen und mitspielen', 'quiz tetris scribble pong blobby snake minigame', 74),
    navigation: Object.freeze({
      more: Object.freeze({ eventTypes: Object.freeze(['lan', 'general', 'group']), order: 3 }),
      desktop: desktopNavigation('other', 1),
    }),
  }),
  arcadeWatch: defineView({ area: 'arcade', label: 'Arcade-Zuschauen', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/arcadeWatch.js', exportName: 'renderArcadeWatch' }),
  quizRoom: defineView({ area: 'arcade', label: 'Quiz', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/arcade.js', exportName: 'renderQuizRoom' }),
  tetris: defineView({ area: 'arcade', label: 'Tetris', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/tetris.js', exportName: 'renderTetris' }),
  scribbleRoom: defineView({ area: 'arcade', label: 'Scribble', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/arcadeScribble.js', exportName: 'renderScribbleRoom' }),
  blobby: defineView({ area: 'arcade', label: 'Blobby Volley', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/blobby.js', exportName: 'renderBlobby' }),
  pong: defineView({ area: 'arcade', label: 'Pong', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/pong.js', exportName: 'renderPong' }),
  snake: defineView({ area: 'arcade', label: 'Snake', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/snake.js', exportName: 'renderSnake' }),
  battleship: defineView({ area: 'arcade', label: 'Schiffe versenken', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/battleship.js', exportName: 'renderBattleship' }),
  challengeRush: defineView({ area: 'arcade', label: 'Challenge Rush', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/challengeRush.js', exportName: 'renderChallengeRush' }),
  chimp: defineView({ area: 'arcade', label: 'Chimp Test', iconKey: 'joystick', eventFeature: 'arcade', module: './arcade/views/chimp.js', exportName: 'renderChimp' }),
});

// Which navigation profile an event uses. An unknown or missing type falls
// back to the LAN profile, which is the complete one.
export const NAVIGATION_EVENT_TYPES = Object.freeze(['lan', 'general', 'group']);

export function navigationEventType(event) {
  const eventType = event?.eventType;
  return NAVIGATION_EVENT_TYPES.includes(eventType) && eventType !== 'lan' ? eventType : 'lan';
}

// LAN and permanent groups wrap their preparation routes in the Orga area
// with a tab row. A general event reaches the same routes directly, so each
// page owns its own title instead of sitting under a shared one.
export function usesStandaloneOrgaPages(eventType) {
  return eventType === 'general';
}

export function viewDefinition(view) {
  return VIEW_MANIFEST[view] ?? null;
}

export function sectionViews(sectionKey) {
  return Object.entries(VIEW_MANIFEST)
    .filter(([, definition]) => definition.section === sectionKey)
    .sort(([, a], [, b]) => a.sectionOrder - b.sectionOrder)
    .map(([view, definition]) => Object.freeze({ view, label: definition.label }));
}

export function searchableViewEntries() {
  return Object.entries(VIEW_MANIFEST)
    .filter(([, definition]) => definition.search)
    .map(([view, definition]) => Object.freeze({
      view,
      title: definition.label,
      ...definition.search,
      ...(definition.requiresRole === 'admin' ? { adminOnly: true } : {}),
    }));
}

export function bottomNavigationEntries(eventType = 'lan') {
  return Object.entries(VIEW_MANIFEST)
    .flatMap(([view, definition]) => {
      const navigation = definition.navigation?.bottom?.[eventType];
      if (!navigation) return [];
      return [{
        view,
        label: navigation.label ?? definition.label,
        ariaLabel: navigation.ariaLabel ?? navigation.label ?? definition.label,
        // Navigation carries semantic domain keys. domainIcons.js remains the
        // single resolver from those stable meanings to concrete Lucide names.
        iconKey: navigation.iconKey ?? view,
        ...navigation,
      }];
    })
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...entry }) => Object.freeze(entry));
}

export function moreNavigationEntries(eventType = 'lan') {
  const views = Object.entries(VIEW_MANIFEST).flatMap(([view, definition]) => {
    const navigation = definition.navigation?.more;
    if (!navigation?.eventTypes.includes(eventType)) return [];
    return [{ view, title: definition.label, iconKey: view, requiresRole: definition.requiresRole, order: navigation.order }];
  });
  const sections = Object.entries(SECTION_MANIFEST).flatMap(([section, definition]) => {
    const navigation = definition.navigation?.more;
    if (!navigation?.eventTypes.includes(eventType)) return [];
    return [{ section, title: definition.label, iconKey: section, order: navigation.order }];
  });
  return [...views, ...sections]
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...entry }) => Object.freeze(entry));
}

export function desktopNavigationEntries(eventType = 'lan') {
  const groupOrder = Object.freeze({ start: 0, lan: 1, orga: 2, other: 3, utility: 4 });
  return Object.entries(VIEW_MANIFEST)
    .flatMap(([view, definition]) => {
      const navigation = definition.navigation?.desktop;
      if (!navigation?.eventTypes.includes(eventType)) return [];
      return [{
        view,
        group: navigation.group,
        label: navigation.label ?? definition.label,
        iconKey: navigation.iconKey ?? view,
        order: navigation.order,
      }];
    })
    .sort((a, b) => groupOrder[a.group] - groupOrder[b.group] || a.order - b.order)
    .map(({ order: _order, ...entry }) => Object.freeze(entry));
}

export function createLazyRenderer(modulePath, exportName, importer) {
  let pending = null;
  let retry = 0;
  return async () => {
    if (!pending) {
      const separator = modulePath.includes('?') ? '&' : '?';
      const requestPath = retry === 0 ? modulePath : `${modulePath}${separator}arcade-retry=${retry}`;
      pending = importer(requestPath).then((loaded) => {
        const renderer = loaded?.[exportName];
        if (typeof renderer !== 'function') throw new Error(`Arcade-Modul ${modulePath} exportiert ${exportName} nicht.`);
        return renderer;
      });
    }
    try {
      return await pending;
    } catch (error) {
      pending = null;
      retry += 1;
      throw error;
    }
  };
}

export function createViewRegistry(coreRenderers, lifecycleHandlers = {}, importer = (modulePath) => import(modulePath)) {
  const registry = {};
  for (const [name, definition] of Object.entries(VIEW_MANIFEST)) {
    const handlers = lifecycleHandlers[name] ?? {};
    if (definition.area === 'arcade') {
      registry[name] = Object.freeze({
        ...definition,
        lifecycleHandlers: Object.freeze(handlers),
        resolveRenderer: createLazyRenderer(definition.module, definition.exportName, importer),
      });
      continue;
    }
    const render = coreRenderers[name];
    if (typeof render !== 'function') throw new Error(`Core-Renderer fehlt: ${name}`);
    registry[name] = Object.freeze({ ...definition, lifecycleHandlers: Object.freeze(handlers), render });
  }
  return Object.freeze(registry);
}

export { CORE_REALTIME_EVENTS };
