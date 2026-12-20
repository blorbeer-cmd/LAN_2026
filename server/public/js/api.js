// Fetch wrapper: attaches the dedicated kiosk credential when needed and
// normalizes errors so callers get parsed JSON or a thrown Error with the
// server's German error message.

import { filterTestUsers } from './testFilter.js';

const KIOSK_TOKEN_KEY = 'respawn_kiosk_token';
const KIOSK_EVENT_KEY = 'respawn_kiosk_event';
const LEGACY_KIOSK_TOKEN_KEY = 'respawn_access_token';
let kioskMode = false;
// One instance, one group: this is no longer sent as a request header (the
// server always resolves the single start group on its own) but stays as the
// client-side key for the group id used to build /api/groups/:groupId/...
// URLs (see groupContext.js, socket.js, checklist.js).
export const GROUP_KEY = 'respawn_group_id';

export function setKioskMode(enabled) {
  kioskMode = Boolean(enabled);
}

export function getKioskToken() {
  const account = new URLSearchParams(globalThis.location?.search || '').get('account');
  const token = sessionStorage.getItem(KIOSK_TOKEN_KEY);
  if (token) {
    if (account && account !== `kiosk-${sessionStorage.getItem(KIOSK_EVENT_KEY)}`) return '';
    return token;
  }

  // An explicit event link must never borrow a credential from another tab.
  if (account) return '';

  const previousToken = localStorage.getItem(KIOSK_TOKEN_KEY);
  if (previousToken) {
    sessionStorage.setItem(KIOSK_TOKEN_KEY, previousToken);
    localStorage.removeItem(LEGACY_KIOSK_TOKEN_KEY);
    return previousToken;
  }

  // Before the auth cutover the dedicated kiosk credential shared the
  // browser key used by the removed legacy login. Keep a shared copy for
  // unattended screens that have not reloaded yet.
  const legacyToken = localStorage.getItem(LEGACY_KIOSK_TOKEN_KEY);
  if (!legacyToken) return '';
  sessionStorage.setItem(KIOSK_TOKEN_KEY, legacyToken);
  localStorage.setItem(KIOSK_TOKEN_KEY, legacyToken);
  localStorage.removeItem(LEGACY_KIOSK_TOKEN_KEY);
  return legacyToken;
}

export function setKioskToken(token, eventId = '') {
  if (token) sessionStorage.setItem(KIOSK_TOKEN_KEY, token);
  else sessionStorage.removeItem(KIOSK_TOKEN_KEY);
  if (eventId) sessionStorage.setItem(KIOSK_EVENT_KEY, eventId);
  else sessionStorage.removeItem(KIOSK_EVENT_KEY);
  // Existing unattended screens may still need the old shared key on reload.
  // New event links never read it because their URL names the account.
}

export function clearKioskToken() {
  setKioskToken('');
  localStorage.removeItem(KIOSK_TOKEN_KEY);
  localStorage.removeItem(LEGACY_KIOSK_TOKEN_KEY);
}

export async function apiFetch(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (kioskMode) {
    const token = getKioskToken();
    if (token) headers['x-access-token'] = token;
    headers['x-kiosk-mode'] = '1';
  }
  // Tells the server this device currently sees test players (admin mode).
  // Needed for replace-style writes like the seating layout: a non-admin
  // client's state has test users filtered out, so its saves must not be
  // allowed to silently unseat them (see seating.ts).
  if (localStorage.getItem('respawn_admin') === '1') headers['x-admin-mode'] = '1';

  const res = await fetch(path, { ...options, headers });

  if (res.status === 204) return null;

  let body = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!res.ok) {
    const message = (body && body.error) || `Fehler ${res.status}`;
    const err = new Error(message);
    err.status = res.status;
    err.code = body?.code;
    throw err;
  }
  // Test players are visible in admin mode only — strip them out of every
  // response centrally instead of in each view (see testFilter.js).
  return filterTestUsers(body);
}

// Sends a file as the raw request body with upload progress, which fetch()
// cannot report. Resolves and rejects like apiFetch (error.status/code).
function uploadFile(path, file, { contentType, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', path);
    request.setRequestHeader('Content-Type', contentType || file.type || 'application/octet-stream');
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    });
    request.addEventListener('load', () => {
      let body = null;
      try {
        body = request.responseText ? JSON.parse(request.responseText) : null;
      } catch {
        body = null;
      }
      if (request.status >= 200 && request.status < 300) {
        resolve(body);
        return;
      }
      const error = new Error(body?.error || `Fehler ${request.status}`);
      error.status = request.status;
      error.code = body?.code;
      reject(error);
    });
    const failed = (message) => () => reject(Object.assign(new Error(message), { status: 0 }));
    request.addEventListener('error', failed('Der Upload ist fehlgeschlagen. Prüfe die Verbindung.'));
    request.addEventListener('abort', failed('Der Upload wurde abgebrochen.'));
    request.send(file);
  });
}

// For endpoints that don't return JSON (e.g. the QR code SVG) — apiFetch
// always tries to JSON.parse the body, which would silently swallow a
// non-JSON response.
export async function fetchText(path) {
  const headers = {};
  if (localStorage.getItem('respawn_admin') === '1') headers['x-admin-mode'] = '1';
  const res = await fetch(path, { headers });
  const text = await res.text();
  if (!res.ok) {
    let message = `Fehler ${res.status}`;
    try {
      message = JSON.parse(text).error || message;
    } catch {
      // body wasn't JSON either; keep the generic message
    }
    throw new Error(message);
  }
  return text;
}

// For binary downloads (the personalized agent ZIP): hands back a Blob (with its
// filename) instead of trying to JSON.parse it, and read the server's error
// JSON on failure the same way fetchText does.
export async function fetchBlob(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers['Content-Type'] = 'application/json';
  if (localStorage.getItem('respawn_admin') === '1') headers['x-admin-mode'] = '1';
  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let message = `Fehler ${res.status}`;
    let code;
    try {
      const body = await res.json();
      message = body.error || message;
      code = body.code;
    } catch {
      // body wasn't JSON either; keep the generic message
    }
    const error = new Error(message);
    error.status = res.status;
    error.code = code;
    throw error;
  }
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  return { blob: await res.blob(), filename: match ? match[1] : 'download' };
}

export const api = {
  meta: () => apiFetch('/api/meta'),

  kiosk: {
    login: (data) => apiFetch('/api/kiosk/login', { method: 'POST', body: JSON.stringify(data) }),
    exchangeHandoff: (code) => apiFetch('/api/kiosk/handoff', { method: 'POST', body: JSON.stringify({ code }) }),
    newsticker: () => apiFetch('/api/newsticker'),
    results: () => apiFetch('/api/results/feed'),
    points: () => apiFetch('/api/results/points'),
  },
  me: () => apiFetch('/api/me'),

  onboarding: {
    get: () => apiFetch('/api/me/onboarding'),
    update: (data) => apiFetch('/api/me/onboarding', { method: 'PUT', body: JSON.stringify(data) }),
    complete: () => apiFetch('/api/me/onboarding/complete', { method: 'POST' }),
    trailer: {
      get: () => apiFetch('/api/me/onboarding/trailer'),
      seen: () => apiFetch('/api/me/onboarding/trailer/seen', { method: 'POST' }),
    },
    rating: {
      start: (options = {}) => apiFetch('/api/me/onboarding/rating/start', { method: 'POST', body: JSON.stringify(options) }),
      complete: () => apiFetch('/api/me/onboarding/rating/complete', { method: 'POST' }),
      defer: () => apiFetch('/api/me/onboarding/rating/defer', { method: 'POST' }),
    },
  },

  groups: {
    list: () => apiFetch('/api/groups'),
    members: (groupId) => apiFetch(`/api/groups/${encodeURIComponent(groupId)}/members`),
    updateMember: (groupId, playerId, role) =>
      apiFetch(`/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(playerId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    createTestUsers: (groupId, count) =>
      apiFetch(`/api/groups/${encodeURIComponent(groupId)}/test-users`, {
        method: 'POST',
        body: JSON.stringify({ count }),
      }),
    cleanupTestUsers: (groupId) =>
      apiFetch(`/api/groups/${encodeURIComponent(groupId)}/test-users`, { method: 'DELETE' }),
    setTrackingConsent: (groupId, granted, textVersion) =>
      apiFetch(`/api/groups/${encodeURIComponent(groupId)}/tracking-consent`, {
        method: 'POST',
        body: JSON.stringify({ granted, ...(textVersion ? { textVersion } : {}) }),
      }),
  },

  // Real per-user login (see docs/KONZEPT-USER-MANAGEMENT.md).
  auth: {
    register: (data) => apiFetch('/api/auth/register', { method: 'POST', body: JSON.stringify(data) }),
    claim: (data) => apiFetch('/api/auth/claim', { method: 'POST', body: JSON.stringify(data) }),
    reset: (data) => apiFetch('/api/auth/reset', { method: 'POST', body: JSON.stringify(data) }),
    login: (data) => apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify(data) }),
    logout: () => apiFetch('/api/auth/logout', { method: 'POST' }),
    changePassword: (data) => apiFetch('/api/auth/password', { method: 'POST', body: JSON.stringify(data) }),
    reauth: (password) => apiFetch('/api/auth/reauth', { method: 'POST', body: JSON.stringify({ password }) }),
    bootstrapAccounts: (code) => apiFetch(`/api/auth/bootstrap-accounts?code=${encodeURIComponent(code)}`),
    invites: () => apiFetch('/api/auth/invites'),
    createInvite: (data) => apiFetch('/api/auth/invites', { method: 'POST', body: JSON.stringify(data) }),
    revokeInvite: (code) => apiFetch(`/api/auth/invites/${encodeURIComponent(code)}`, { method: 'DELETE' }),
    testSession: (code) => apiFetch('/api/auth/test-session', { method: 'POST', body: JSON.stringify({ code }) }),
  },

  players: {
    list: () => apiFetch('/api/players'),
    get: (id) => apiFetch(`/api/players/${id}`),
    create: (data) => apiFetch('/api/players', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => apiFetch(`/api/players/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    remove: (id) => apiFetch(`/api/players/${id}`, { method: 'DELETE' }),
    deactivate: (id) => apiFetch(`/api/players/${id}/deactivate`, { method: 'POST' }),
    reactivate: (id) => apiFetch(`/api/players/${id}/reactivate`, { method: 'POST' }),
    rotateApiKey: (id) => apiFetch(`/api/players/${id}/api-key/rotate`, { method: 'POST' }),
    stats: (id, params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/players/${id}/stats${qs ? `?${qs}` : ''}`);
    },
    neighbors: (id) => apiFetch(`/api/players/${id}/neighbors`),
    setNeighbors: (id, neighborIds) =>
      apiFetch(`/api/players/${id}/neighbors`, { method: 'PUT', body: JSON.stringify({ neighborIds }) }),
  },

  games: {
    list: () => apiFetch('/api/games'),
    create: (data) => apiFetch('/api/games', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => apiFetch(`/api/games/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    remove: (id) => apiFetch(`/api/games/${id}`, { method: 'DELETE' }),
    promote: (id) => apiFetch(`/api/games/${id}/promote`, { method: 'POST' }),
    demote: (id) => apiFetch(`/api/games/${id}/demote`, { method: 'POST' }),
    addProcess: (id, processName) =>
      apiFetch(`/api/games/${id}/processes`, { method: 'POST', body: JSON.stringify({ processName }) }),
    removeProcess: (id, processName) =>
      apiFetch(`/api/games/${id}/processes/${encodeURIComponent(processName)}`, { method: 'DELETE' }),
  },

  skills: {
    list: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/skills${qs ? `?${qs}` : ''}`);
    },
    set: (playerId, gameId, rating) =>
      apiFetch('/api/skills', { method: 'PUT', body: JSON.stringify({ playerId, gameId, rating }) }),
    suggestions: () => apiFetch('/api/skills/suggestions'),
  },

  preferences: {
    list: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/preferences${qs ? `?${qs}` : ''}`);
    },
    set: (playerId, gameId, rating) =>
      apiFetch('/api/preferences', { method: 'PUT', body: JSON.stringify({ playerId, gameId, rating }) }),
  },

  live: {
    board: () => apiFetch('/api/live'),
    setNote: (playerId, note) =>
      apiFetch(`/api/live/${playerId}/note`, { method: 'POST', body: JSON.stringify({ note }) }),
  },

  matchmaking: {
    generate: (data) => apiFetch('/api/matchmaking', { method: 'POST', body: JSON.stringify(data) }),
    rematch: (data) => apiFetch('/api/matchmaking/rematch', { method: 'POST', body: JSON.stringify(data) }),
    history: (gameId, { kind = 'all', mine = false, cursor = null, limit = null } = {}) => {
      const query = new URLSearchParams({ kind });
      if (mine) query.set('mine', '1');
      if (gameId) query.set('gameId', gameId);
      if (limit != null) query.set('limit', String(limit));
      if (cursor) {
        query.set('before', String(cursor.before));
        query.set('beforeId', cursor.beforeId);
      }
      return apiFetch(`/api/matchmaking/history?${query}`);
    },
    moveDrawPlayer: (drawId, playerId, toTeamIndex) =>
      apiFetch(`/api/matchmaking/draws/${drawId}/move`, {
        method: 'PATCH',
        body: JSON.stringify({ playerId, toTeamIndex }),
      }),
    updateDrawServer: (drawId, { serverAddress, serverPassword }) =>
      apiFetch(`/api/matchmaking/draws/${drawId}/server`, {
        method: 'PATCH',
        body: JSON.stringify({ serverAddress, serverPassword }),
      }),
    addDrawPlayer: (drawId, { playerId, teamIndex, drawLineup }) =>
      apiFetch(`/api/matchmaking/draws/${drawId}/players`, {
        method: 'POST',
        body: JSON.stringify({ playerId, teamIndex, drawLineup }),
      }),
    shuffleDraw: (drawId) => apiFetch(`/api/matchmaking/draws/${drawId}/shuffle`, { method: 'POST' }),
    removeDrawPlayer: (drawId, playerId) =>
      apiFetch(`/api/matchmaking/draws/${drawId}/players/${encodeURIComponent(playerId)}`, { method: 'DELETE' }),
    getDraw: (drawId) => apiFetch(`/api/matchmaking/draws/${drawId}`),
    removeDraw: (drawId) => apiFetch(`/api/matchmaking/draws/${drawId}`, { method: 'DELETE' }),
  },

  votes: {
    get: () => apiFetch('/api/votes'),
    kiosk: () => apiFetch('/api/votes/kiosk'),
    mine: (playerId, round) => apiFetch(`/api/votes/mine?playerId=${encodeURIComponent(playerId)}&round=${round}`),
    history: () => apiFetch('/api/votes/history'),
    historyRound: (round) => apiFetch(`/api/votes/history/${round}`),
    start: (options = {}) => apiFetch('/api/votes/start', { method: 'POST', body: JSON.stringify(options) }),
    cast: (playerId, gameId, round) => apiFetch('/api/votes', { method: 'POST', body: JSON.stringify({ playerId, gameId, round }) }),
    castPoints: (playerId, entries, round, { adoptPreferences = false } = {}) =>
      apiFetch('/api/votes/points', { method: 'POST', body: JSON.stringify({ playerId, entries, round, adoptPreferences }) }),
    close: (round) => apiFetch('/api/votes/close', { method: 'POST', body: JSON.stringify({ round }) }),
    deleteRound: (round) => apiFetch(`/api/votes/history/${round}`, { method: 'DELETE' }),
    cancel: (round) => apiFetch('/api/votes/cancel', { method: 'POST', body: JSON.stringify({ round }) }),
  },

  matches: {
    list: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/matches${qs ? `?${qs}` : ''}`);
    },
    create: (data) => apiFetch('/api/matches', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => apiFetch(`/api/matches/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    remove: (id) => apiFetch(`/api/matches/${id}`, { method: 'DELETE' }),
  },

  leaderboard: {
    get: (gameId) => apiFetch(`/api/leaderboard${gameId ? `?gameId=${gameId}` : ''}`),
  },

  stats: {
    playtime: (gameId, params = {}) => {
      const qs = new URLSearchParams({ ...(gameId ? { gameId } : {}), ...params }).toString();
      return apiFetch(`/api/stats/playtime${qs ? `?${qs}` : ''}`);
    },
  },

  analytics: {
    overview: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/analytics/overview${qs ? `?${qs}` : ''}`);
    },
    sessions: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/analytics/sessions${qs ? `?${qs}` : ''}`);
    },
    concurrency: (params) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/analytics/concurrency?${qs}`);
    },
    awards: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/analytics/awards${qs ? `?${qs}` : ''}`);
    },
    games: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/analytics/games${qs ? `?${qs}` : ''}`);
    },
    gamesTournaments: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/analytics/games-tournaments${qs ? `?${qs}` : ''}`);
    },
    arcade: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return apiFetch(`/api/analytics/arcade${qs ? `?${qs}` : ''}`);
    },
  },

  events: {
    list: () => apiFetch('/api/events'),
    get: (id) => apiFetch(`/api/events/${id}`),
    active: () => apiFetch('/api/events/active'),
    activate: (eventId) =>
      apiFetch('/api/me/active-event', { method: 'PUT', body: JSON.stringify({ eventId }) }),
    // data: { name, startsAt?, endsAt?, location?, description?, costCents?, accommodationCostCents?, paypalLink?, paymentDueAt? }
    create: (data) => apiFetch('/api/events', { method: 'POST', body: JSON.stringify(data) }),
    // fields: any subset of { name?, startsAt?, endsAt?, location?, description?, costCents?, accommodationCostCents?, paypalLink?, paymentDueAt? }
    update: (id, fields) => apiFetch(`/api/events/${id}`, { method: 'PATCH', body: JSON.stringify(fields) }),
    startTracking: (id) => apiFetch(`/api/events/${id}/tracking/start`, { method: 'POST' }),
    restart: (id) => apiFetch(`/api/events/${id}/restart`, { method: 'POST' }),
    stopTracking: (id) => apiFetch(`/api/events/${id}/tracking/stop`, { method: 'POST' }),
    end: (id) => apiFetch(`/api/events/${id}/end`, { method: 'POST' }),
    cancel: (id) => apiFetch(`/api/events/${id}`, { method: 'DELETE' }),
    setParticipants: (id, playerIds) =>
      apiFetch(`/api/events/${id}/participants`, { method: 'PUT', body: JSON.stringify({ playerIds }) }),
    inviteParticipant: (id, playerId) =>
      apiFetch(`/api/events/${id}/invitations`, { method: 'POST', body: JSON.stringify({ playerId }) }),
    removeParticipant: (id, playerId) =>
      apiFetch(`/api/events/${id}/participants/${playerId}`, { method: 'DELETE' }),
    setParticipantPaid: (id, playerId, paid) =>
      apiFetch(`/api/events/${id}/participants/${playerId}/payment`, {
        method: 'PATCH',
        body: JSON.stringify({ paid }),
      }),
    acceptInvitation: (id) => apiFetch(`/api/events/${id}/invitation/accept`, { method: 'POST' }),
    declineInvitation: (id, excuse = null) =>
      apiFetch(`/api/events/${id}/invitation/decline`, {
        method: 'POST',
        ...(excuse ? { body: JSON.stringify({ excuse }) } : {}),
      }),
    setTrackingConsent: (id, granted, textVersion) =>
      apiFetch(`/api/events/${id}/tracking-consent`, {
        method: 'POST',
        body: JSON.stringify({ granted, ...(textVersion ? { textVersion } : {}) }),
      }),
    // `schedule` ({ startsAt, endsAt }) is the period the caller exported;
    // the server rejects it with 409 once the event has moved since.
    confirmCalendar: (id, schedule = null) =>
      apiFetch(`/api/events/${id}/calendar-confirmation`, {
        method: 'POST',
        ...(schedule ? { body: JSON.stringify({ startsAt: schedule.startsAt, endsAt: schedule.endsAt }) } : {}),
      }),
  },

  eventPolls: {
    list: (eventId) => apiFetch(`/api/events/${eventId}/polls`),
    get: (eventId, pollId) => apiFetch(`/api/events/${eventId}/polls/${pollId}`),
    create: (eventId, data) => apiFetch(`/api/events/${eventId}/polls`, { method: 'POST', body: JSON.stringify(data) }),
    update: (eventId, pollId, data) =>
      apiFetch(`/api/events/${eventId}/polls/${pollId}`, { method: 'PATCH', body: JSON.stringify(data) }),
    submitMyResponses: (eventId, pollId, responses) =>
      apiFetch(`/api/events/${eventId}/polls/${pollId}/my-responses`, { method: 'PUT', body: JSON.stringify({ responses }) }),
    sendReminders: (eventId, pollId) => apiFetch(`/api/events/${eventId}/polls/${pollId}/reminders`, { method: 'POST' }),
    close: (eventId, pollId) => apiFetch(`/api/events/${eventId}/polls/${pollId}/close`, { method: 'POST' }),
    reopen: (eventId, pollId, responseDueOn) =>
      apiFetch(`/api/events/${eventId}/polls/${pollId}/reopen`, {
        method: 'POST',
        body: JSON.stringify({ responseDueOn }),
      }),
    remove: (eventId, pollId) => apiFetch(`/api/events/${eventId}/polls/${pollId}`, { method: 'DELETE' }),
  },

  tournaments: {
    list: () => apiFetch('/api/tournaments'),
    get: (id) => apiFetch(`/api/tournaments/${id}`),
    create: (data) => apiFetch('/api/tournaments', { method: 'POST', body: JSON.stringify(data) }),
    renameTeam: (tournamentId, teamId, name) =>
      apiFetch(`/api/tournaments/${tournamentId}/teams/${teamId}`, {
        method: 'PUT',
        body: JSON.stringify({ name }),
      }),
    // payload is either { winnerTeamId } (win/loss-only tournaments) or
    // { scoreA, scoreB } (score-tracking tournaments) — the server derives
    // the winner itself in the latter case.
    recordResult: (tournamentId, matchId, payload) =>
      apiFetch(`/api/tournaments/${tournamentId}/matches/${matchId}/result`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateResult: (tournamentId, matchId, payload) =>
      apiFetch(`/api/tournaments/${tournamentId}/matches/${matchId}/result`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    // Ends a tournament that will not be played out: no champion, no further results.
    finish: (id) => apiFetch(`/api/tournaments/${id}/finish`, { method: 'POST' }),
    remove: (id) => apiFetch(`/api/tournaments/${id}`, { method: 'DELETE' }),
  },

  qrcode: {
    svg: (text) => fetchText(`/api/qrcode?text=${encodeURIComponent(text)}`),
  },

  quiz: {
    questions: () => apiFetch('/api/quiz/questions'),
    createQuestion: (data) => apiFetch('/api/quiz/questions', { method: 'POST', body: JSON.stringify(data) }),
    updateQuestion: (id, data) =>
      apiFetch(`/api/quiz/questions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    removeQuestion: (id) => apiFetch(`/api/quiz/questions/${id}`, { method: 'DELETE' }),
  },

  arcade: {
    stats: () => apiFetch('/api/arcade/stats'),
    lobbies: () => apiFetch('/api/arcade/lobbies'),
    scribbleGallery: () => apiFetch('/api/arcade/scribble/gallery'),
  },

  export: {
    snapshot: (eventId) => apiFetch(`/api/export${eventId ? `?eventId=${eventId}` : ''}`),
  },

  privacy: {
    get: () => apiFetch('/api/privacy'),
    export: () => fetchBlob('/api/privacy/export'),
    deleteAccount: () => apiFetch('/api/privacy/account', { method: 'DELETE' }),
    retentionPreview: () => apiFetch('/api/privacy/retention-preview'),
    setTrackingDefault: (enabled, textVersion) =>
      apiFetch('/api/privacy/tracking-default', {
        method: 'POST',
        body: JSON.stringify({ enabled, ...(textVersion ? { textVersion } : {}) }),
      }),
    deleteTrackingData: (eventId) =>
      apiFetch(`/api/privacy/tracking-data/${encodeURIComponent(eventId)}`, { method: 'DELETE' }),
  },

  backup: {
    download: () => fetchBlob('/api/backup'),
  },

  hallOfFame: {
    get: () => apiFetch('/api/hall-of-fame'),
  },

  seating: {
    get: () => apiFetch('/api/seating'),
    layout: () => apiFetch('/api/seating/layout'),
    saveLayout: (layout) => apiFetch('/api/seating/layout', { method: 'PUT', body: JSON.stringify(layout) }),
  },

  digest: {
    get: (playerId) => apiFetch(`/api/digest?playerId=${encodeURIComponent(playerId)}`),
  },

  // Home's "Meine To-Dos" across all open events (see myTodos.js).
  myTodos: {
    get: () => apiFetch('/api/me/todos'),
  },

  push: {
    vapidPublicKey: () => apiFetch('/api/push/vapid-public-key'),
    subscribe: (playerId, subscription) =>
      apiFetch('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ playerId, subscription }) }),
    unsubscribe: (endpoint) =>
      apiFetch('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) }),
    last: () => apiFetch('/api/push/last'),
    current: (playerId) => apiFetch(`/api/push/current?playerId=${encodeURIComponent(playerId)}`),
    log: (playerId) => apiFetch(`/api/push/log?playerId=${encodeURIComponent(playerId)}`),
    seen: (id, playerId) =>
      apiFetch(`/api/push/${id}/seen`, { method: 'POST', body: JSON.stringify({ playerId }) }),
    seenAll: (playerId) =>
      apiFetch('/api/push/seen-all', { method: 'POST', body: JSON.stringify({ playerId }) }),
    hide: (id, playerId) =>
      apiFetch(`/api/push/${id}`, { method: 'DELETE', body: JSON.stringify({ playerId }) }),
    hideAll: (playerId) =>
      apiFetch('/api/push', { method: 'DELETE', body: JSON.stringify({ playerId }) }),
    hideResolved: (playerId) =>
      apiFetch('/api/push/resolved', { method: 'DELETE', body: JSON.stringify({ playerId }) }),
  },

  agent: {
    download: (playerId, trackActivity) =>
      fetchBlob(
        `/api/agent-download?playerId=${encodeURIComponent(playerId)}${trackActivity ? '&trackActivity=1' : ''}`,
      ),
  },

  draft: {
    get: () => apiFetch('/api/draft'),
    start: (data) => apiFetch('/api/draft/start', { method: 'POST', body: JSON.stringify(data) }),
    pick: (playerId, pickPlayerId) =>
      apiFetch('/api/draft/pick', { method: 'POST', body: JSON.stringify({ playerId, pickPlayerId }) }),
    cancel: (draftId) => apiFetch('/api/draft/cancel', { method: 'POST', body: JSON.stringify({ draftId }) }),
  },

  broadcasts: {
    list: () => apiFetch('/api/broadcasts'),
    send: (playerId, message, endsAt) =>
      apiFetch('/api/broadcasts', { method: 'POST', body: JSON.stringify({ playerId, message, endsAt }) }),
    end: (id, playerId) =>
      apiFetch(`/api/broadcasts/${id}/end`, { method: 'POST', body: JSON.stringify({ playerId }) }),
  },

  info: {
    list: () => apiFetch('/api/info'),
    create: (data) => apiFetch('/api/info', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => apiFetch(`/api/info/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    remove: (id) => apiFetch(`/api/info/${id}`, { method: 'DELETE' }),
  },

  admin: {
    readiness: () => apiFetch('/api/admin/readiness'),
    kioskPassword: () => apiFetch('/api/admin/kiosk-password'),
    players: () => apiFetch('/api/admin/players'),
    audit: (limit = 100) => apiFetch(`/api/admin/audit?limit=${limit}`),
    agentDiagnostics: () => apiFetch('/api/admin/agent-diagnostics'),
    createTestUsers: (count) => {
      const groupId = sessionStorage.getItem(GROUP_KEY);
      return groupId
        ? api.groups.createTestUsers(groupId, count)
        : apiFetch('/api/admin/test-users', { method: 'POST', body: JSON.stringify({ count }) });
    },
    seedHallOfFame: () => apiFetch('/api/admin/test-data/hall-of-fame', { method: 'POST' }),
    // The Admin panel promises to remove all marked test data, including the
    // historical Test-LAN fixtures. The group endpoint only removes players.
    cleanupTestUsers: () => apiFetch('/api/admin/test-users', { method: 'DELETE' }),
    featureUsage: (eventId) =>
      apiFetch(`/api/admin/feature-usage${eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''}`),
    welcomeTrailer: {
      status: () => apiFetch('/api/admin/welcome-trailer'),
      uploadCheck: () => apiFetch('/api/admin/welcome-trailer/upload-check', { method: 'POST' }),
      upload: (asset, file, onProgress) => uploadFile(`/api/admin/welcome-trailer/${asset}`, file, {
        contentType: asset === 'video' ? 'video/mp4' : 'image/jpeg',
        onProgress,
      }),
      setEnabled: (enabled) =>
        apiFetch('/api/admin/welcome-trailer/settings', { method: 'PUT', body: JSON.stringify({ enabled }) }),
      resetSeen: () => apiFetch('/api/admin/welcome-trailer/seen/reset', { method: 'POST' }),
      remove: () => apiFetch('/api/admin/welcome-trailer', { method: 'DELETE' }),
    },
  },

  feedback: {
    create: (data) => apiFetch('/api/feedback', { method: 'POST', body: JSON.stringify(data) }),
    list: (limit = 50) => apiFetch(`/api/feedback?limit=${limit}`),
    setResolved: (id, resolved) =>
      apiFetch(`/api/feedback/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ resolved }),
      }),
  },

  foodOrders: {
    list: (orderId = null) => apiFetch(`/api/food-orders${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ''}`),
    create: (playerId, title, { sendAt, notes, link, paypalLink, tipPercent } = {}) =>
      apiFetch('/api/food-orders', {
        method: 'POST',
        body: JSON.stringify({ playerId, title, sendAt, notes, link, paypalLink, tipPercent }),
      }),
    updateDetails: (orderId, { sendAt, notes, link, paypalLink, tipPercent }) =>
      apiFetch(`/api/food-orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ sendAt, notes, link, paypalLink, tipPercent }),
      }),
    remove: (orderId) => apiFetch(`/api/food-orders/${orderId}`, { method: 'DELETE' }),
    addItem: (orderId, data) =>
      apiFetch(`/api/food-orders/${orderId}/items`, { method: 'POST', body: JSON.stringify(data) }),
    removeItem: (orderId, itemId, playerId) =>
      apiFetch(`/api/food-orders/${orderId}/items/${itemId}`, {
        method: 'DELETE',
        body: JSON.stringify({ playerId }),
      }),
    setItemPaid: (orderId, itemId, paid) =>
      apiFetch(`/api/food-orders/${orderId}/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify({ paid }),
      }),
    setGroupPaid: (orderId, itemIds, paid) =>
      apiFetch(`/api/food-orders/${orderId}/items/bulk-paid`, {
        method: 'PATCH',
        body: JSON.stringify({ itemIds, paid }),
      }),
    close: (orderId) => apiFetch(`/api/food-orders/${orderId}/close`, { method: 'POST' }),
    reopen: (orderId) => apiFetch(`/api/food-orders/${orderId}/reopen`, { method: 'POST' }),
    finalize: (orderId) => apiFetch(`/api/food-orders/${orderId}/finalize`, { method: 'POST' }),
  },

  potluck: {
    list: () => apiFetch('/api/potluck'),
    create: (data) => apiFetch('/api/potluck', { method: 'POST', body: JSON.stringify(data) }),
    update: (listId, data) =>
      apiFetch(`/api/potluck/${encodeURIComponent(listId)}`, { method: 'PATCH', body: JSON.stringify(data) }),
    remove: (listId) => apiFetch(`/api/potluck/${encodeURIComponent(listId)}`, { method: 'DELETE' }),
    addEntry: (listId, data) =>
      apiFetch(`/api/potluck/${encodeURIComponent(listId)}/entries`, { method: 'POST', body: JSON.stringify(data) }),
    updateEntry: (listId, entryId, data) =>
      apiFetch(`/api/potluck/${encodeURIComponent(listId)}/entries/${encodeURIComponent(entryId)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    removeEntry: (listId, entryId) =>
      apiFetch(`/api/potluck/${encodeURIComponent(listId)}/entries/${encodeURIComponent(entryId)}`, { method: 'DELETE' }),
  },

  checklist: {
    items: (playerId) => apiFetch(`/api/checklist/items?playerId=${encodeURIComponent(playerId)}`),
    addItem: (playerId, label) =>
      apiFetch('/api/checklist/items', { method: 'POST', body: JSON.stringify({ playerId, label }) }),
    setItemChecked: (itemId, playerId, checked) =>
      apiFetch(`/api/checklist/items/${itemId}`, { method: 'PATCH', body: JSON.stringify({ playerId, checked }) }),
    removeItem: (itemId, playerId) =>
      apiFetch(`/api/checklist/items/${itemId}`, { method: 'DELETE', body: JSON.stringify({ playerId }) }),
    tasks: () => apiFetch('/api/checklist/tasks'),
    createRequest: (playerId, title, description, assigneePlayerIds, dueAt) =>
      apiFetch('/api/checklist/tasks', {
        method: 'POST',
        body: JSON.stringify({ playerId, title, description, assigneePlayerIds, dueAt }),
      }),
    createTodo: (playerId, title, description, assigneePlayerIds, dueAt) =>
      apiFetch('/api/checklist/tasks/todo', {
        method: 'POST',
        body: JSON.stringify({ playerId, title, description, assigneePlayerIds, dueAt }),
      }),
    claim: (taskId, playerId, comment) =>
      apiFetch(`/api/checklist/tasks/${taskId}/claim`, { method: 'POST', body: JSON.stringify({ playerId, comment }) }),
    release: (taskId, playerId) =>
      apiFetch(`/api/checklist/tasks/${taskId}/release`, { method: 'POST', body: JSON.stringify({ playerId }) }),
    setDone: (taskId, playerId) =>
      apiFetch(`/api/checklist/tasks/${taskId}/done`, { method: 'PATCH', body: JSON.stringify({ playerId }) }),
    reopen: (taskId, playerId) =>
      apiFetch(`/api/checklist/tasks/${taskId}/reopen`, { method: 'PATCH', body: JSON.stringify({ playerId }) }),
    cancel: (taskId, playerId) =>
      apiFetch(`/api/checklist/tasks/${taskId}`, { method: 'DELETE', body: JSON.stringify({ playerId }) }),
    archive: (taskId, playerId) =>
      apiFetch(`/api/checklist/tasks/${taskId}/archive`, { method: 'POST', body: JSON.stringify({ playerId }) }),
    updateTask: (taskId, playerId, fields) =>
      apiFetch(`/api/checklist/tasks/${taskId}`, { method: 'PATCH', body: JSON.stringify({ playerId, ...fields }) }),
  },

  arrivals: {
    list: () => apiFetch('/api/arrivals'),
    saveMine: (data) => apiFetch('/api/arrivals/mine', { method: 'PUT', body: JSON.stringify(data) }),
    createCarpool: (data) => apiFetch('/api/arrivals/carpools', { method: 'POST', body: JSON.stringify(data) }),
    editCarpool: (id, data) =>
      apiFetch(`/api/arrivals/carpools/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    joinCarpool: (id, playerId) =>
      apiFetch(`/api/arrivals/carpools/${id}/join`, { method: 'POST', body: JSON.stringify({ playerId }) }),
    leaveCarpool: (id, playerId) =>
      apiFetch(`/api/arrivals/carpools/${id}/leave`, { method: 'POST', body: JSON.stringify({ playerId }) }),
    removeCarpool: (id, playerId) =>
      apiFetch(`/api/arrivals/carpools/${id}`, { method: 'DELETE', body: JSON.stringify({ playerId }) }),
  },

  music: {
    status: () => apiFetch('/api/music/status'),
    controllerPackage: (playerId, pairingCode) =>
      fetchBlob('/api/music/controller-package', {
        method: 'POST',
        body: JSON.stringify({ playerId, pairingCode }),
      }),
    createPairing: (playerId) =>
      apiFetch('/api/music/pairing', { method: 'POST', body: JSON.stringify({ playerId }) }),
    disconnectController: (playerId) =>
      apiFetch('/api/music/controller', { method: 'DELETE', body: JSON.stringify({ playerId }) }),
    devices: () => apiFetch('/api/music/devices'),
    start: (playerId, deviceId) =>
      apiFetch('/api/music/sessions', { method: 'POST', body: JSON.stringify({ playerId, deviceId }) }),
    recoverDevice: (deviceId) =>
      apiFetch('/api/music/sessions/device', { method: 'PATCH', body: JSON.stringify({ deviceId }) }),
    search: (query) => apiFetch(`/api/music/search?q=${encodeURIComponent(query)}`),
    playPlaylist: (playerId, playlistId) =>
      apiFetch(`/api/music/playlists/${encodeURIComponent(playlistId)}/play`, {
        method: 'POST', body: JSON.stringify({ playerId }),
      }),
    request: (playerId, trackId) =>
      apiFetch('/api/music/requests', { method: 'POST', body: JSON.stringify({ playerId, trackId }) }),
    removeRequest: (playerId, requestId) =>
      apiFetch(`/api/music/requests/${requestId}`, { method: 'DELETE', body: JSON.stringify({ playerId }) }),
    removePlaylist: (playerId) =>
      apiFetch('/api/music/playlist', { method: 'DELETE', body: JSON.stringify({ playerId }) }),
    reorder: (playerId, requestIds) =>
      apiFetch('/api/music/requests/order', { method: 'PUT', body: JSON.stringify({ playerId, requestIds }) }),
    skip: (playerId) => apiFetch('/api/music/skip', { method: 'POST', body: JSON.stringify({ playerId }) }),
    setPlaying: (playerId, playing) =>
      apiFetch('/api/music/playback', { method: 'POST', body: JSON.stringify({ playerId, playing }) }),
    end: (playerId) => apiFetch('/api/music/end', { method: 'POST', body: JSON.stringify({ playerId }) }),
    kiosk: () => apiFetch('/api/music/kiosk'),
  },
};
