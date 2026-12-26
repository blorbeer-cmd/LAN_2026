const TARGET_VIEWS = new Set(['foodOrders', 'eventPolls', 'events', 'checklist']);

const TARGET_TYPES = { foodOrders: 'order', eventPolls: 'poll', events: 'event', checklist: 'task' };

function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

// Hashes are intentionally limited to browser-visible UI state. API routes and
// stored ids remain unchanged; a reload can still reconstruct the exact local
// screen without coupling the server to the SPA's presentation hierarchy.
export function parseAppHash(hash) {
  const parts = String(hash || '').replace(/^#/, '').split('/');
  const view = parts[0] || null;
  const segment = parts[1] ? decodeSegment(parts[1]) : null;

  if (view === 'tournaments') {
    // Tournaments are created from a Match draw now; an old "new" link simply
    // lands on the list instead of being mistaken for a tournament id.
    if (segment === 'new') return { view, localRoute: null, searchTarget: null };
    // "#tournaments/<id>/teams" (the start push) additionally asks the detail
    // to open its Teams card on the reader's own team.
    if (segment) {
      return {
        view,
        localRoute: { kind: 'detail', id: segment },
        searchTarget: parts[2] === 'teams' ? { type: 'tournament-team', id: segment } : null,
      };
    }
    return { view, localRoute: null, searchTarget: null };
  }
  if (view === 'arcade') {
    return {
      view,
      localRoute: segment ? { kind: 'game', id: segment } : null,
      searchTarget: null,
    };
  }
  if (view === 'points') {
    const id = parts[2] ? decodeSegment(parts[2]) : null;
    return { view, localRoute: segment === 'round' && id ? { kind: 'round', id } : null, searchTarget: null };
  }
  // Essen holds two kinds of entries: "#foodOrders/<id>" is a Sammelbestellung,
  // "#foodOrders/potluck/<id>" a Mitbring-Liste.
  if (view === 'foodOrders' && segment === 'potluck') {
    const id = parts[2] ? decodeSegment(parts[2]) : null;
    return { view, localRoute: null, searchTarget: id ? { type: 'potluck', id } : null };
  }
  if (TARGET_VIEWS.has(view)) {
    return {
      view,
      localRoute: null,
      searchTarget: segment
        ? { type: TARGET_TYPES[view], id: segment }
        : null,
    };
  }
  return { view, localRoute: null, searchTarget: null };
}

export function appHash(view, localRoute = null, searchTarget = null) {
  if (view === 'points' && localRoute?.kind === 'round' && localRoute.id) {
    return `#points/round/${encodeURIComponent(localRoute.id)}`;
  }
  if (view === 'tournaments') {
    if (localRoute?.kind === 'detail' && localRoute.id) {
      return `#tournaments/${encodeURIComponent(localRoute.id)}`;
    }
  }
  if (view === 'arcade' && localRoute?.kind === 'game' && localRoute.id) {
    return `#arcade/${encodeURIComponent(localRoute.id)}`;
  }
  if (view === 'foodOrders' && searchTarget?.type === 'potluck' && searchTarget.id) {
    return `#foodOrders/potluck/${encodeURIComponent(searchTarget.id)}`;
  }
  // A To-Do link opens a dialog once; the stored hash drops the id so a
  // reload does not open it again.
  if (view === 'checklist') return '#checklist';
  if (
    TARGET_VIEWS.has(view) &&
    searchTarget?.id &&
    searchTarget.type === TARGET_TYPES[view]
  ) {
    return `#${encodeURIComponent(view)}/${encodeURIComponent(searchTarget.id)}`;
  }
  return `#${encodeURIComponent(view)}`;
}

export function localRouteKey(route) {
  if (!route?.kind) return '';
  return `${route.kind}:${route.id ?? ''}`;
}
