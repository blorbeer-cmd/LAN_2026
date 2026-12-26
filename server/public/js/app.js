// App bootstrap: login gate, tab switching, and wiring realtime events into
// the shared state. Kept as one small orchestrator so each view module stays
// focused on its own rendering logic.

import { api } from './api.js';
import { ensureLogin } from './authGate.js';
import { connectSocket } from './socket.js';
import { initConnectionStatus } from './connectionStatus.js';
import { createConnectionRefreshCoordinator } from './connectionRefresh.js';
import { selectableEventWorkspaces, setPreference, state } from './state.js';
import { loadAll } from './data.js';
import { showToast } from './toast.js';
import { openFeedbackModal } from './feedback.js';
import { getMyId } from './whoami.js';
import { isAdmin } from './admin.js';
import { currentPlayerHasAdminRole } from './adminAccess.js';
import { filterTestUsers } from './testFilter.js';
import { initNotificationBanner, refreshNotificationBanner } from './notificationBanner.js';
import { initNavBadges, noteNavViewOpened, renderNavBadges } from './navBadges.js';
import { setDraftState } from './views/matchmaking.js';
import { openInfoBoard } from './views/infoBoard.js';
import { openPlayerDetail } from './views/playerDetail.js';
import { clearTaskTarget, prepareTaskTarget } from './views/checklist.js';
import { clearFoodOrderTarget, prepareFoodOrderTarget, refreshFoodOrders } from './views/foodOrders.js';
import { foodNoticeVisible } from './potluckModel.js';
import { prepareEventTarget } from './views/events.js';
import { syncPointsDialogVisibility, announceBettingChange } from './views/points.js';
import { refreshPointsReports } from './pointsReports.js';
import { focusGameCatalog } from './views/gameCatalog.js';
import { clearTournamentTeamTarget, prepareTournamentTeamTarget } from './views/tournament.js';
import { eventSelectOptions, eventStatus, eventSwitcherLabel } from './eventStatus.js';
import { searchSelectHtml, wireSearchSelect } from './searchSelect.js';
import { icon, installIconReplacement } from './icons.js';
import { initNumberStepper } from './numberStepper.js';
import { initGlobalSearch } from './searchPalette.js';
import { domainIcon, installDomainIcons } from './domainIcons.js';
import { initGroupContext, refreshGroupContext } from './groupContext.js';
import { isKnownView, VIEW_REGISTRY } from './viewRegistry.js';
import { navGroupForView } from './sectionNav.js';
import { initOnboarding, maybeStartOnboarding } from './onboarding.js';
import { createAreaTours } from './areaTours.js';
import { captureViewRenderState, restoreViewRenderState } from './viewRenderState.js';
import { realtimeEventAffectsView } from './realtimeRefreshPolicy.js';
import { viewIsEnabledForEvent } from './eventFeatures.js';
import {
  bottomNavItemsForEvent,
  desktopNavItemsForEvent,
  desktopNavTargetForView,
} from './bottomNav.js';
import { deferRenderForProgress, releaseRenderHold } from './buttonProgress.js';
import { syncNavPill } from './navPill.js';
import { invalidateEventScopedViews, invalidateViewCaches, invalidateViewsAfterReconnect } from './viewLifecycle.js';
import { viewDefinition } from './viewManifest.js';
import { appHash, localRouteKey, parseAppHash } from './appRoute.js';
import { applyLayoutModeForPlayer, forgetAutomaticRailFit } from './layoutMode.js';
import { createStartupDataGate } from './startupDataGate.js';

installIconReplacement();
installDomainIcons();
initNumberStepper();

let currentView = 'home';
let currentLocalRoute = null;
// The topbar has no room for a persistent Feedback icon at the narrowest
// supported phone width (verified: even one more 44px icon overflows a
// 320px viewport), so Feedback lives in the "Mehr" hub instead and needs
// this to still capture "which view were you actually looking at" — "Mehr"
// itself carries no content of its own to report feedback about.
let lastSubstantiveView = 'home';
let appReady = false;
const viewContainer = document.getElementById('view-container');
let pendingSearchTarget = null;
// The target a search or deep link already highlighted on this view. Live
// data can re-render the view right after the first pass (a shared poll link
// opens before the event's polls have refreshed); without this the new DOM
// would silently drop the frame the reader was sent to look for.
let highlightedSearchTarget = null;
// Set while that target is kept in view, until the reader's first input.
let searchTargetInView = false;
let pendingViewHeadingFocus = false;
let renderRevision = 0;
const resolvedLazyRenderers = new Map();
let sharedRefreshPromise = null;
let sharedRefreshDirty = false;
let sharedRefreshShouldRender = false;
let pendingEventActivations = 0;

const areaTours = createAreaTours({
  container: viewContainer,
  getContext: () => ({
    view: currentView,
    route: currentLocalRoute,
    area: viewDefinition(currentView)?.area,
    accountId: getMyId(),
    event: state.activeEvent,
    admin: currentPlayerHasAdminRole(),
    enabled: viewIsEnabledForEvent(currentView, state.activeEvent)
      && (!viewRequiresAdminRole(currentView) || currentPlayerHasAdminRole()),
  }),
});

function syncArcadeStylesheet(entry) {
  const linkId = 'arcade-stylesheet';
  const existing = document.getElementById(linkId);
  if (entry?.area === 'arcade') {
    if (existing?.dataset.loaded === 'true') return Promise.resolve();
    if (existing) {
      return new Promise((resolve, reject) => {
        existing.addEventListener('load', resolve, { once: true });
        existing.addEventListener('error', reject, { once: true });
      });
    }
    const link = document.createElement('link');
    link.id = linkId;
    link.rel = 'stylesheet';
    // bump ?v= when arcade.css changes so no cached copy survives a reload
    // (keep in sync with kiosk.html's static link)
    link.href = '/css/arcade.css?v=7';
    const loaded = new Promise((resolve, reject) => {
      link.addEventListener('load', () => {
        link.dataset.loaded = 'true';
        resolve();
      }, { once: true });
      link.addEventListener('error', () => {
        link.remove();
        reject(new Error('Arcade-Stylesheet konnte nicht geladen werden.'));
      }, { once: true });
    });
    document.head.append(link);
    return loaded;
  }
  existing?.remove();
  return Promise.resolve();
}

// Tracks the last vote round we've seen, so the socket handler can tell a
// genuinely new round (round number just changed while open) apart from a
// vote being cast or the round being closed — only the former deserves a
// "hey, go vote" nudge.
let lastVoteRound = null;
let voteRealtimeRefreshVersion = 0;

// Every central load shares this gate. A committed snapshot publishes ready;
// any failure before the first commit publishes failed and releases startup,
// no matter which caller won the generation race. Later failures cannot
// retract a snapshot that is already usable.
const startupData = createStartupDataGate((state) => {
  const app = document.getElementById('app');
  if (app) app.dataset.playerData = state;
});

// Every central snapshot in this module goes through here, so a load that
// actually commits always publishes readiness and releases the startup
// barrier — no matter which caller happened to win the generation. Doing it
// per call site instead left the barrier waiting forever whenever a winner
// without that line (the event-context signal below) committed first.
async function loadAllAndPublish() {
  const committed = await startupData.loadAndPublish(loadAll);
  if (committed) { syncPointsDialogVisibility(); refreshPointsReports(); }
  return committed;
}

async function runSharedRefresh() {
  // Give the socket echo and the mutation response one task window to meet.
  // Every signal received while the requests are in flight marks the batch
  // dirty again; all network reconciliation finishes before a single render.
  await new Promise((resolve) => setTimeout(resolve, 24));
  // Read before the loop: loadAllAndPublish() publishes readiness as soon as
  // any snapshot commits, so afterwards this can no longer tell whether this
  // refresh was the first one to have data.
  const firstCommit = !startupData.ready;
  let committed = false;
  do {
    sharedRefreshDirty = false;
    committed = await loadAllAndPublish();
    // loadAll() intentionally discards its response when a newer caller
    // started another central snapshot in parallel. Do not render the old
    // state or resolve mutation callers in that case: retry until this
    // coordinator owns the snapshot that actually committed.
  } while (sharedRefreshDirty || !committed);
  // Overtaking the initial load inherits its render obligation: this is then
  // the first committed snapshot the app ever had, so the current view has
  // never been drawn from real data and must be rendered even when this
  // refresh itself was queued render-free (a realtime signal for some other
  // view). Without that the startup view keeps showing the empty pre-load
  // state until the next user action.
  renderEventContextSwitcher();
  syncFeatureNavigation();
  if (firstCommit) {
    if (appReady) renderCurrentAfterPlayerDataLoad();
  } else if (sharedRefreshShouldRender) {
    renderCurrent();
  }
}

function syncFeatureNavigation() {
  const items = bottomNavItemsForEvent(state.activeEvent);
  document.querySelectorAll('.nav-btn[data-nav-slot]').forEach((button) => {
    const item = items[Number(button.dataset.navSlot)];
    if (!item) return;
    button.dataset.view = item.view;
    button.id = item.id ?? '';
    button.setAttribute('aria-label', item.ariaLabel);
    button.dataset.baseLabel = item.ariaLabel;
    const labelElement = button.querySelector('.nav-label');
    labelElement.textContent = item.label;
    if (item.labelBreakAfter) {
      labelElement.textContent = '';
      labelElement.append(
        item.label.slice(0, item.labelBreakAfter),
        document.createElement('wbr'),
        item.label.slice(item.labelBreakAfter),
      );
    }
    const iconElement = button.querySelector('.nav-icon');
    iconElement.dataset.domainIcon = item.iconKey;
    iconElement.innerHTML = icon(domainIcon(item.iconKey));

    const routeAvailable = isKnownView(item.view);
    button.disabled = !routeAvailable;
    button.title = routeAvailable ? '' : `${item.label} sind in diesem Stand noch nicht verfügbar.`;
    button.hidden = !viewIsEnabledForEvent(button.dataset.view, state.activeEvent);
  });
  renderDesktopNavigation();
  syncBottomNavigationActiveState();
}

function syncBottomNavigationActiveState() {
  const activeGroup = navGroupForView(currentView, state.activeEvent);
  document.querySelectorAll('.nav-btn').forEach((button) => {
    const active = !button.disabled && navGroupForView(button.dataset.view, state.activeEvent) === activeGroup;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  syncNavPill(document.querySelector('.bottom-nav-inner'));
  renderNavBadges();
}

function syncDesktopNavigationActiveState() {
  const activeTarget = desktopNavTargetForView(currentView);
  document.querySelectorAll('.desktop-nav-btn[data-view]').forEach((button) => {
    const active = button.dataset.view === activeTarget;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  document.querySelector('.desktop-nav-btn[data-view="profile"]')
    ?.classList.toggle('needs-setup', !getMyId());
}


function desktopNavKey(entry) {
  return entry.action ? `action:${entry.action}` : `view:${entry.view}`;
}

function desktopNavKeyOfButton(button) {
  return button.dataset.desktopAction
    ? `action:${button.dataset.desktopAction}`
    : `view:${button.dataset.view}`;
}

function createDesktopNavButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'desktop-nav-btn';
  const iconElement = document.createElement('span');
  iconElement.className = 'desktop-nav-icon';
  const labelElement = document.createElement('span');
  labelElement.className = 'desktop-nav-label';
  button.append(iconElement, labelElement);
  return button;
}

function syncDesktopNavButton(button, entry) {
  if (entry.action) {
    button.dataset.desktopAction = entry.action;
    delete button.dataset.view;
  } else {
    button.dataset.view = entry.view;
    delete button.dataset.desktopAction;
  }
  button.setAttribute('aria-label', entry.label);
  button.dataset.baseLabel = entry.label;
  if (button.dataset.iconKey !== entry.iconKey) {
    button.querySelector('.desktop-nav-icon').innerHTML = icon(domainIcon(entry.iconKey));
    button.dataset.iconKey = entry.iconKey;
  }
  const labelElement = button.querySelector('.desktop-nav-label');
  if (labelElement.textContent !== entry.label) labelElement.textContent = entry.label;
  return button;
}

// Places `entries` as the trailing children of `container`, reusing whichever
// button an earlier render already built for the same target. append() moves
// an existing node rather than recreating it, so a button that survives the
// change keeps its identity — see renderDesktopNavigation() for why that is
// the whole point. `keepFirst` is the group heading, which is not an entry.
function reconcileDesktopNavEntries(container, entries, pool, keepFirst) {
  const buttons = entries.map((entry) =>
    syncDesktopNavButton(pool.get(desktopNavKey(entry)) ?? createDesktopNavButton(), entry));
  for (const child of [...container.children]) {
    if (child !== keepFirst && !buttons.includes(child)) child.remove();
  }
  container.append(...buttons);
}

// One delegated listener on the rail itself. Per-button listeners had to be
// re-attached after every rebuild, which is exactly what tied them to the
// node replacement this function no longer performs.
function wireDesktopNavigation(root) {
  if (root.dataset.wired === '1') return;
  root.dataset.wired = '1';
  root.addEventListener('click', (event) => {
    const button = event.target.closest('.desktop-nav-btn');
    if (!button || !root.contains(button)) return;
    if (button.dataset.desktopAction === 'feedback') {
      openFeedbackModal(lastSubstantiveView);
      return;
    }
    if (button.dataset.view) switchView(button.dataset.view, { localRoute: null });
  });
}

// Navigation is chrome, not view content: it has to survive a re-render that
// happens while a finger is already down on one of its buttons. Replacing the
// rail's innerHTML detached that button between pointerdown and pointerup, and
// a click event needs one common target for both — so the tap was silently
// dropped. The window opens on every signature change, most reliably right
// after the initial snapshot resolves and the admin role appears, which is
// also when a user is most likely to be reaching for the nav. Reconcile in
// place instead: surviving buttons keep their identity and only move.
function renderDesktopNavigation() {
  const desktopNav = desktopNavItemsForEvent(state.activeEvent, {
    isAdmin: currentPlayerHasAdminRole(),
  });
  const root = document.querySelector('.desktop-nav');
  const main = document.getElementById('desktop-nav-main');
  const utilities = document.getElementById('desktop-nav-utilities');
  wireDesktopNavigation(root);
  const signature = JSON.stringify(desktopNav);
  if (root.dataset.signature !== signature) {
    // Collect before touching the DOM: gaining the admin role regroups the
    // rail, so the same button can move between groups and must come through
    // that move as the same node.
    const pool = new Map();
    for (const button of root.querySelectorAll('.desktop-nav-btn')) {
      pool.set(desktopNavKeyOfButton(button), button);
    }
    const groups = desktopNav.groups.map((group) => {
      let element = main.querySelector(`[data-desktop-nav-group="${group.key}"]`);
      if (!element) {
        element = document.createElement('div');
        element.className = 'desktop-nav-group';
        element.dataset.desktopNavGroup = group.key;
      }
      let heading = element.querySelector('.desktop-nav-heading');
      if (group.label) {
        if (!heading) {
          heading = document.createElement('span');
          heading.className = 'desktop-nav-heading';
          element.prepend(heading);
        }
        heading.textContent = group.label;
      } else {
        heading?.remove();
        heading = null;
      }
      reconcileDesktopNavEntries(element, group.entries, pool, heading);
      return element;
    });
    for (const child of [...main.children]) {
      if (!groups.includes(child)) child.remove();
    }
    main.append(...groups);
    reconcileDesktopNavEntries(utilities, desktopNav.utilities, pool, null);
    root.dataset.signature = signature;
    // Different entries need a different height, so Automatic decides afresh
    // whether the rail fits without scrolling.
    forgetAutomaticRailFit();
    syncLayoutMode();
  }
  syncDesktopNavigationActiveState();
}

// Re-resolves the account's shell after the window or the rail's entries
// change: Automatic follows --bp-xl and also falls back to the laptop shell
// when the desktop rail would have to scroll (see layoutMode.js).
function syncLayoutMode() {
  const previous = document.documentElement.dataset.layoutMode;
  const focused = document.activeElement;
  applyLayoutModeForPlayer(getMyId());
  if (document.documentElement.dataset.layoutMode !== previous) {
    carryNavigationFocus(focused);
    window.dispatchEvent(new Event('respawn:layout-mode-changed'));
  }
}

// Switching shells hides whichever navigation held keyboard focus, which
// would drop focus to <body>. Hand it to the visible navigation's matching
// entry instead (or its „Mehr“/current entry), so the next key press
// continues where the person was. Focus outside the navigation stays put.
function carryNavigationFocus(focused) {
  if (!(focused instanceof HTMLElement) || focused.getClientRects().length > 0) return;
  const view = focused.dataset.view;
  let target = null;
  if (focused.closest('.desktop-nav')) {
    const group = view ? navGroupForView(view, state.activeEvent) : null;
    const buttons = [...document.querySelectorAll('.nav-btn')].filter((button) => !button.hidden && !button.disabled);
    target = (group && buttons.find((button) => navGroupForView(button.dataset.view, state.activeEvent) === group))
      ?? buttons.find((button) => button.dataset.view === 'more');
  } else if (focused.closest('.bottom-nav')) {
    const railView = view ? desktopNavTargetForView(view) : null;
    target = (railView && document.querySelector(`.desktop-nav-btn[data-view="${railView}"]`))
      ?? document.querySelector('.desktop-nav-btn[aria-current="page"]')
      ?? document.querySelector('.desktop-nav-btn');
  }
  target?.focus({ preventScroll: true });
}

function queueSharedRefresh({ render = true } = {}) {
  sharedRefreshDirty = true;
  sharedRefreshShouldRender ||= render;
  if (!sharedRefreshPromise) {
    sharedRefreshPromise = runSharedRefresh().finally(() => {
      sharedRefreshPromise = null;
      sharedRefreshShouldRender = false;
    });
  }
  return sharedRefreshPromise;
}

const ctx = {
  // Reload everything from the API, then re-render the active view. Use
  // after mutations whose effects aren't already carried by a socket event.
  refresh: () => queueSharedRefresh(),
  // Re-render the active view from whatever is already in `state`, with no
  // network round trip. Use when a view already updated `state` itself
  // (e.g. a freshly drawn matchmaking result).
  rerender: () => renderCurrent(),
  localRoute: () => currentLocalRoute,
  navigateLocal: (localRoute, options = {}) =>
    switchView(currentView, { localRoute, replace: options.replace === true }),
  backLocal: (fallback = null) => {
    if (history.state?.localParent) history.back();
    else switchView(currentView, { localRoute: fallback, replace: true });
  },
  openEvent: (eventId, view = 'home') => activateEvent(eventId, { navigate: view }),
};

// The topbar workspace switcher is the same searchable dropdown as every
// other event picker (and as the game pickers in Match): title plus the state
// as an icon, visible collapsed and on every row of the open list. It is
// rebuilt rather than patched because the option set itself changes when an
// event starts, ends or is left.
// Managing events and groups sits at the same level as picking one, so the
// list that switches workspaces is also the shortest way to the page that
// creates them. It is not a workspace, though, and reading as one was the
// problem: as an option it looked like a fourth event to switch to. It is the
// picker's pinned action instead — separated from the results, unaffected by
// the search query, and never the switcher's value.
const MANAGE_WORKSPACES_ACTION = { label: 'Events & Gruppen verwalten', icon: 'calendar' };

function renderEventContextSwitcher() {
  const container = document.getElementById('event-context');
  if (!container) return;
  // renderEventContextSwitcher() is called from 30+ unrelated ctx.refresh()
  // sites and from the event-context:changed socket push, none of which know
  // whether a reader currently has this control open and mid-search. Rebuilding
  // unconditionally would close the list and discard whatever they typed, which
  // a native <select> never did. Skip the rebuild while it's open and focused —
  // the option set (and the active-event highlight) simply catches up on the
  // next render once the reader closes it again.
  const openSearch = container.querySelector('#event-context-switcher-search');
  const openList = container.querySelector('#event-context-switcher-list');
  const openWrapper = container.querySelector('[data-search-select]');
  // Focus may sit on the search field or on the pinned action inside the open
  // popup; either way the reader is mid-interaction and the rebuild waits.
  if (openList && !openList.hidden && openWrapper?.contains(document.activeElement)) {
    // A queued activation (e.g. from a deep link) still has to disable the
    // switcher even while the reader keeps it open and focused, so a pick
    // made in this window is visibly blocked instead of only silently queued.
    if (pendingEventActivations > 0) {
      const toggle = container.querySelector('.search-select-toggle');
      if (openSearch) openSearch.disabled = true;
      if (toggle) toggle.disabled = true;
    }
    return;
  }
  const events = selectableEventWorkspaces();
  container.hidden = events.length === 0;
  if (events.length === 0) {
    container.innerHTML = '';
    return;
  }

  const active = events.find((event) => event.id === state.activeEvent?.id) ?? state.activeEvent;
  const options = eventSelectOptions(events);
  const activeId = active?.id ?? '';
  // The state stays in words too: the icon carries the German label, and the
  // wrapper describes the whole control, so colour is never the only cue. The
  // base workspace is the one case where name and state are the same word
  // ("Allgemein"), so it is not repeated back as "Allgemein – Allgemein".
  const activeName = eventSwitcherLabel(active);
  const activeState = eventStatus(active).label;
  const description = active
    ? `Aktives Event: ${activeName}${activeState === activeName ? '' : ` – ${activeState}`}`
    : 'Aktives Event';
  container.innerHTML = searchSelectHtml('event-context-switcher', options, activeId, {
    placeholder: 'Event suchen',
    ariaLabel: description,
    label: 'Auswählbare Events',
    action: MANAGE_WORKSPACES_ACTION,
  });
  container.title = description;

  wireSearchSelect(container, 'event-context-switcher', options, {
    emptyText: 'Kein passendes Event gefunden.',
    // The action leaves the switcher untouched, so the rebuild only restores
    // the collapsed control on the still-active event before navigating.
    onAction: () => {
      renderEventContextSwitcher();
      switchView('events');
    },
    onChange: async (eventId) => {
      // Mirrors the disabled state the previous native <select> got for free
      // while its change handler awaited the switch: without it, a second
      // pick before the first request resolves fired a second overlapping
      // activateEvent() with no guarantee the visibly-last choice also wins
      // the race, plus an avoidable duplicate round trip. Both elements are
      // re-created by the renderEventContextSwitcher() call at the end of
      // activateEvent() (success or error), so nothing needs to re-enable
      // these exact nodes explicitly.
      const search = container.querySelector('#event-context-switcher-search');
      const toggle = container.querySelector('.search-select-toggle');
      if (search) search.disabled = true;
      if (toggle) toggle.disabled = true;
      try {
        await activateEvent(eventId);
      } catch (error) {
        renderEventContextSwitcher();
        showToast(error.message, { error: true });
      } finally {
        if (search) search.disabled = false;
        if (toggle) toggle.disabled = false;
      }
    },
  });
  if (pendingEventActivations > 0) {
    const search = container.querySelector('#event-context-switcher-search');
    const toggle = container.querySelector('.search-select-toggle');
    if (search) search.disabled = true;
    if (toggle) toggle.disabled = true;
  }
}

// Every caller (the switcher above and followEventDeepLink) funnels through
// this single queue, so two switches — however they were triggered — always
// finish in the order they were requested instead of racing on network
// timing. Without it, whichever request happened to complete last won,
// independent of which one the reader actually picked last.
let activateEventQueue = Promise.resolve();

async function activateEvent(eventId, { navigate, searchTarget = null } = {}) {
  const run = async () => {
    try {
      // A missing eventId is not an error: a notification stored before this
      // release carries no event, and its destination is still the thing the
      // reader tapped. Skip the switch, keep the navigation.
      if (eventId && state.activeEvent?.id !== eventId) {
        await api.events.activate(eventId);
        invalidateEventScopedViews(VIEW_REGISTRY);
        // A socket echo can start a newer central snapshot while this request
        // is in flight. loadAll() deliberately declines to commit the older
        // response in that case, so keep reconciling until this switch owns a
        // committed snapshot instead of rendering whichever workspace was in
        // state before the collision.
        let committed = false;
        while (!committed) committed = await loadAllAndPublish();
        syncFeatureNavigation();
        await refreshNotificationBanner();
        renderCurrent();
      }
      if (navigate && isKnownView(navigate)) switchView(navigate, { searchTarget });
    } finally {
      pendingEventActivations = Math.max(0, pendingEventActivations - 1);
      // A realtime refresh may rebuild the switcher while activation is
      // pending. Rebuild it one final time only after the queued switch has
      // reconciled every event-scoped surface, so no intermediate enabled
      // control can be mistaken for completion.
      renderEventContextSwitcher();
    }
  };
  pendingEventActivations += 1;
  renderEventContextSwitcher();
  const queued = activateEventQueue.then(run, run);
  // A failure must not wedge every switch queued after it — only the caller
  // that triggered it should see the rejection.
  activateEventQueue = queued.catch(() => {});
  return queued;
}

// The one entry point for "a notification or a shared link wants me somewhere". Its event may
// be gone by the time it is tapped — ended, cancelled, or the participation
// withdrawn — and PUT /api/me/active-event answers 404 for all three. That is
// an expected outcome of a stale link, not a startup failure: say so once and
// still take the reader to the promised view in whatever workspace is active.
// The answer never tells which of these cases applies, so the message names
// what the reader can do. Resolves to whether the event is now active.
async function followEventDeepLink(eventId, view, searchTarget = null) {
  try {
    await activateEvent(eventId, { navigate: view, searchTarget });
    return true;
  } catch (error) {
    // Defensive on purpose: this catch runs during startup, so throwing a
    // second time here would reintroduce exactly the aborted-startup bug it
    // exists to prevent.
    if (error?.status === 404) {
      showToast('Das verlinkte Event ist beendet oder du bist dort nicht dabei. Offene Einladungen findest du unter „Mein Profil“.', { error: true, duration: 8000 });
    } else {
      showToast(error?.message ?? 'Der Eventwechsel ist fehlgeschlagen.', { error: true });
    }
    if (view && isKnownView(view)) switchView(view, { searchTarget });
    return false;
  }
}

// Selecting a workspace is wired in renderEventContextSwitcher, because that
// function owns the switcher's DOM and replaces it on every refresh. Only the
// deep-link listener belongs here: it outlives any single render.
function wireEventContextSwitcher() {
  window.addEventListener('respawn:event-navigate', (event) => {
    const { eventId, view, target } = event.detail ?? {};
    void followEventDeepLink(eventId, view, target);
  });
}

function renderCurrent({ preserveState = true } = {}) {
  areaTours.sync();
  if (startupData.ready && !viewIsEnabledForEvent(currentView, state.activeEvent)) {
    switchView('home', { replace: true });
    showToast('Dieser Bereich ist für das aktive Event nicht aktiviert.');
    return;
  }
  // Navigation (preserveState: false) always renders at once.
  if (deferRenderForProgress(viewContainer, () => renderCurrent(), { immediate: !preserveState })) return;
  const revision = ++renderRevision;
  const view = currentView;
  const entry = VIEW_REGISTRY[view];
  if (!entry) return;
  const renderState = preserveState && entry.lifecycle.preserveState
    ? captureViewRenderState(viewContainer)
    : null;
  const stylesheetReady = syncArcadeStylesheet(entry);
  const renderer = entry.render ?? resolvedLazyRenderers.get(view);
  if (renderer) {
    renderer(viewContainer, ctx);
    finishRenderedViewFocus(renderState);
    // The "Mehr" hub rebuilds its cards, and with them their counters.
    if (view === 'more') renderNavBadges();
    return;
  }

  viewContainer.innerHTML = '<section class="card grouped-page-section"><p class="muted">Arcade wird geladen…</p></section>';
  Promise.all([entry.resolveRenderer(), stylesheetReady])
    .then(([renderFn]) => {
      resolvedLazyRenderers.set(view, renderFn);
      if (revision !== renderRevision || view !== currentView) return;
      renderFn(viewContainer, ctx);
      finishRenderedViewFocus(renderState);
    })
    .catch((error) => {
      if (revision !== renderRevision || view !== currentView) return;
      // A failed Arcade chunk never poisons the Core registry. The explicit retry also resets the
      // registry's rejected promise, while navigating Home works immediately.
      console.error(error);
      viewContainer.innerHTML = '<section class="card grouped-page-section"><p class="muted">Arcade konnte nicht geladen werden.</p><button class="btn" data-retry-arcade>Erneut versuchen</button></section>';
      showToast('Arcade konnte nicht geladen werden.', { error: true });
    });
}

function focusPendingViewHeading() {
  if (!pendingViewHeadingFocus) return;
  const heading = viewContainer.querySelector('h1, h2');
  if (!(heading instanceof HTMLElement)) return;
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  pendingViewHeadingFocus = false;
}

function finishRenderedViewFocus(renderState) {
  // Tour help controls are attached after the view markup. Reattach them
  // before restoring focus so a refresh cannot lose the just-focused trigger.
  areaTours.sync();
  restoreViewRenderState(viewContainer, renderState);
  reapplySearchTargetHighlight();
  if (!focusPendingSearchTarget()) focusPendingViewHeading();
}

// Returns whether a pending search target was found and focused on this
// render pass, so the caller does not also steal that focus back to the
// view heading. A target that isn't found yet (e.g. it hasn't rendered into
// the DOM on this pass) stays pending and is retried on the next render.
function focusPendingSearchTarget() {
  if (!pendingSearchTarget || pendingSearchTarget.view !== currentView) return false;
  const { type, id } = pendingSearchTarget.target;
  const element = findSearchTargetElement(type, id);
  if (!element) return false;
  let enclosingDetails = element.closest('details');
  while (enclosingDetails) {
    enclosingDetails.open = true;
    enclosingDetails = enclosingDetails.parentElement?.closest('details') ?? null;
  }
  element.classList.add('search-target-highlight');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  scrollToSearchTarget(element, reducedMotion ? 'auto' : 'smooth');
  searchTargetInView = true;
  const focused = element.matches('button, a, input, [tabindex]');
  if (focused) element.focus({ preventScroll: true });
  highlightedSearchTarget = { view: currentView, type, id };
  pendingSearchTarget = null;
  return focused;
}

// A card taller than the screen starts at its title instead of its middle.
function scrollToSearchTarget(element, behavior) {
  const block = element.offsetHeight > viewContainer.clientHeight ? 'start' : 'center';
  element.scrollIntoView({ block, behavior });
}

// Later re-renders of the same view keep the frame and never move focus
// again. The rest of a view may still load right after a link opened, which
// interrupts the scroll and pushes the target away, so the target stays in
// view until the reader touches the page and may have moved on.
function reapplySearchTargetHighlight() {
  if (!highlightedSearchTarget || highlightedSearchTarget.view !== currentView) return;
  const element = findSearchTargetElement(highlightedSearchTarget.type, highlightedSearchTarget.id);
  element?.classList.add('search-target-highlight');
  if (element && searchTargetInView) scrollToSearchTarget(element, 'auto');
}

function findSearchTargetElement(type, id) {
  // No `player`/`info` entry: both open as a dialog instead of navigating to a
  // view that would then have to highlight a row (see initGlobalSearch below).
  const candidates = {
    game: [...viewContainer.querySelectorAll('[data-search-game]')].filter((el) => el.dataset.searchGame === id),
    order: [
      ...viewContainer.querySelectorAll('[data-order-card], [data-closed-order]'),
    ].filter((el) => el.dataset.orderCard === id || el.dataset.closedOrder === id),
    event: [
      ...viewContainer.querySelectorAll('[data-event-card], [data-pending-invitation], [data-invited-event], [data-declined-event]'),
    ].filter((el) => [el.dataset.eventCard, el.dataset.pendingInvitation, el.dataset.invitedEvent, el.dataset.declinedEvent].includes(id)),
    broadcast: [...viewContainer.querySelectorAll('[data-broadcast]')].filter((el) => el.dataset.broadcast === id),
    carpool: [...viewContainer.querySelectorAll('[data-carpool]')].filter((el) => el.dataset.carpool === id),
    potluck: [...viewContainer.querySelectorAll('[data-potluck-card]')].filter((el) => el.dataset.potluckCard === id),
    task: [...viewContainer.querySelectorAll('[data-checklist-task]')].filter((el) => el.dataset.checklistTask === id),
    poll: [...viewContainer.querySelectorAll('[data-poll-card]')].filter((el) => el.dataset.pollCard === id),
    'tournament-team': [...viewContainer.querySelectorAll('[data-own-tournament-team]')]
      .filter((el) => el.dataset.ownTournamentTeam === id),
  }[type] ?? [];
  return candidates[0] ?? null;
}

function viewRequiresAdminRole(view) {
  const definition = viewDefinition(view);
  return definition?.requiresRole === 'admin' && Boolean(definition.deniedView);
}

function renderCurrentAfterPlayerDataLoad() {
  if (startupData.ready && viewRequiresAdminRole(currentView) && !currentPlayerHasAdminRole()) {
    switchView(currentView, { fromHistory: true, replace: true });
    return;
  }
  renderCurrent();
}

// Every deliberate tab switch pushes a browser history entry (see main()'s
// initial replaceState + the popstate listener below) — without this, the
// device's back button has no in-app navigation to undo and just leaves the
// tool entirely instead of jumping to whatever view was open before.
// `fromHistory` is set only when popstate itself calls this, so we render
// the view popstate already navigated the browser to instead of pushing
// another (identical) entry on top of it, which would trap back/forward in
// a loop between the same two states.
// `replace` swaps the current history entry for the target view instead of
// pushing a new one — for redirects away from an entry that must not stay
// reachable via the back button (e.g. a watch view whose match has ended;
// re-pushing would trap back/forward between the stale entry and its
// redirect target).
function switchView(
  view,
  { fromHistory = false, replace = false, searchTarget = null, localRoute = undefined } = {},
) {
  if (view === 'points' && searchTarget?.type === 'betting-round') {
    localRoute = { kind: 'round', id: searchTarget.id };
    searchTarget = null;
  }
  if (view === 'tournaments' && (searchTarget?.type === 'tournament' || searchTarget?.type === 'tournament-team')) {
    localRoute = { kind: 'detail', id: searchTarget.id };
    // "tournament-team" (the start push's #tournaments/<id>/teams) keeps a
    // pending target so the detail scrolls to the own team; the view itself
    // keeps the card open and highlighted across live re-renders.
    if (searchTarget.type === 'tournament-team') prepareTournamentTeamTarget(searchTarget.id);
    else searchTarget = null;
  }
  if (view === 'tournaments' && localRoute?.kind !== 'detail'
    && !(localRoute === undefined && currentView === 'tournaments' && currentLocalRoute?.kind === 'detail')) {
    view = 'matchmaking';
    localRoute = null;
    replace = true;
  }
  // Admin-only areas stay reachable through Admin links and deep links alike,
  // but never render for an account whose role no longer permits them.
  if (viewRequiresAdminRole(view) && startupData.ready && !currentPlayerHasAdminRole()) {
    view = viewDefinition(view).deniedView;
  }
  if (startupData.ready && !viewIsEnabledForEvent(view, state.activeEvent)) {
    view = 'home';
    replace = true;
  }
  const nextLocalRoute = localRoute === undefined ? (view === currentView ? currentLocalRoute : null) : localRoute;
  const changed = view !== currentView || localRouteKey(nextLocalRoute) !== localRouteKey(currentLocalRoute);
  // A route that only refines the view already on screen (Arcade's tile grid
  // revealing another game's lobby underneath itself) is not a screen change:
  // it keeps scroll position, focus and the enter animation exactly as a
  // background re-render does. Without this, picking a game on a phone looked
  // like a reload and threw the reader back to the top of the launcher.
  const refinesCurrentView = changed
    && view === currentView
    && !searchTarget
    && viewDefinition(view)?.inPlaceLocalRoutes === true;
  const localParent = !fromHistory && changed && Boolean(nextLocalRoute);
  const navigationOrigin = document.activeElement;
  pendingViewHeadingFocus = changed && !refinesCurrentView && (
    fromHistory
    || navigationOrigin === document.body
    || navigationOrigin === viewContainer
    || (navigationOrigin instanceof HTMLElement && viewContainer.contains(navigationOrigin))
  );
  if (view !== 'foodOrders') clearFoodOrderTarget();
  if (view !== 'tournaments') clearTournamentTeamTarget();
  if (view !== 'checklist') clearTaskTarget();
  pendingSearchTarget = searchTarget ? { view, target: searchTarget } : null;
  if (changed || searchTarget) highlightedSearchTarget = null;
  if (view === 'foodOrders' && searchTarget?.type === 'order') prepareFoodOrderTarget(searchTarget.id);
  if (view === 'events' && searchTarget?.type === 'event') prepareEventTarget(searchTarget.id);
  if (view === 'checklist' && searchTarget?.type === 'task') prepareTaskTarget(searchTarget.id);
  currentView = view;
  currentLocalRoute = nextLocalRoute;
  noteNavViewOpened(view, nextLocalRoute);
  document.title = `${viewDefinition(view)?.label ?? 'Respawn'} · Respawn`;
  if (view !== 'more') lastSubstantiveView = view;
  // Realtime game modules use this marker to ignore updates while another
  // view is active. Without it, a running game can rebuild the current DOM
  // during navigation and make a tap appear to be lost.
  viewContainer.dataset.view = view;
  // A detail route borrows its parent nav highlight — see sectionNav.js.
  syncBottomNavigationActiveState();
  syncDesktopNavigationActiveState();
  // Restart the view-enter animation (see .view-enter in style.css). Only on
  // deliberate navigation — realtime-triggered re-renders of the same view
  // and in-place local routes must never flash, so renderCurrent() alone
  // doesn't do this.
  if (!refinesCurrentView) {
    viewContainer.classList.remove('view-enter');
    void viewContainer.offsetWidth; // force reflow so removing+adding re-triggers
    viewContainer.classList.add('view-enter');
  }
  // A little indicator points new/unset devices at self-onboarding (name,
  // avatar, skills, agent key). Phones use "Mehr"; wide desktops expose the
  // direct profile utility at the bottom of the side rail.
  document.querySelector('.nav-btn[data-view="more"]').classList.toggle('needs-setup', !getMyId());
  document.querySelector('.desktop-nav-btn[data-view="profile"]')
    ?.classList.toggle('needs-setup', !getMyId());
  renderCurrent({ preserveState: refinesCurrentView || (!changed && !searchTarget) });
  if (!searchTarget && !refinesCurrentView) viewContainer.scrollTop = 0;
  if (replace) {
    history.replaceState(
      { view, localRoute: currentLocalRoute, localParent: history.state?.localParent === true },
      '',
      appHash(view, currentLocalRoute, searchTarget),
    );
  } else if (!fromHistory && changed) {
    history.pushState(
      { view, localRoute: currentLocalRoute, localParent },
      '',
      appHash(view, currentLocalRoute, searchTarget),
    );
  }
}

// Persistent "you are in admin mode" indicator: a small shield on the topbar
// logo (switched in Mein Profil) plus a body class as a styling hook. Admin
// mode also changes which players are visible (test users, see
// testFilter.js), so every toggle refetches.
function updateAdminIndicator() {
  const active = isAdmin();
  document.getElementById('admin-indicator').hidden = !active;
  document.getElementById('admin-indicator-label').hidden = !active;
  document.querySelector('.topbar-title').setAttribute('aria-label', active ? 'Zur Landingpage, Admin-Modus an' : 'Zur Landingpage');
  document.body.classList.toggle('admin-mode', active);
}

function wireAdminMode() {
  updateAdminIndicator();
  // Views declare whether their cache depends on test-player visibility.
  const invalidateVisibilityCaches = () => invalidateViewCaches(VIEW_REGISTRY, 'visibility:changed');
  window.addEventListener('respawn:admin-changed', () => {
    updateAdminIndicator();
    invalidateVisibilityCaches();
    ctx.refresh();
  });
  // A redeemed test-session identity also needs its test-player peers visible
  // (see testFilter.js) — same "refetch so already-loaded data gets
  // re-filtered" reason as admin-changed above.
  window.addEventListener('respawn:test-identity-changed', () => {
    invalidateVisibilityCaches();
    ctx.refresh();
  });
}

function wireNav() {
  // Topbar and admin-indicator icons come from icons.js like everywhere else
  // (index.html stays free of hand-copied SVG paths); the app shell is
  // hidden until this boot code runs, so nothing renders icon-less.
  document.getElementById('notifications-btn').insertAdjacentHTML('afterbegin', icon('bell'));
  document.getElementById('info-btn').innerHTML = icon(domainIcon('infoBoard'));
  document.getElementById('feedback-btn').innerHTML = icon(domainIcon('feedback'));
  document.getElementById('admin-indicator').innerHTML = icon('shield');
  renderDesktopNavigation();

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView(btn.dataset.view, { localRoute: null });
    });
  });
  // Feedback is reachable from every view via this topbar icon; the view it
  // was opened from is captured automatically (see lastSubstantiveView).
  document.getElementById('feedback-btn').addEventListener('click', () => openFeedbackModal(lastSubstantiveView));
  window.matchMedia('(min-width: 1280px)').addEventListener('change', syncLayoutMode);
  // Rail rows are 32px for a hovering fine pointer and 44px otherwise, so a
  // change of input type changes the height the rail needs: measure afresh.
  window.matchMedia('(hover: hover) and (pointer: fine)').addEventListener('change', () => {
    forgetAutomaticRailFit();
    syncLayoutMode();
  });
  // Height changes (window resize, browser zoom) can make the rail fit or
  // overflow without crossing the width breakpoint. Once per frame is enough.
  let layoutSyncFrame = 0;
  window.addEventListener('resize', () => {
    if (layoutSyncFrame) return;
    layoutSyncFrame = requestAnimationFrame(() => {
      layoutSyncFrame = 0;
      syncLayoutMode();
    });
  });
  // Info is reference material people look up mid-conversation, so it opens
  // over whatever they were doing instead of costing them their current view.
  document.getElementById('info-btn').addEventListener('click', () => openInfoBoard());

  // Views can request navigation to a non-bottom-nav view (settings,
  // analytics) by rendering a control with data-navigate="<view>", without
  // needing to import app.js themselves (would risk circular imports).
  viewContainer.addEventListener('click', (e) => {
    if (e.target.closest('[data-retry-arcade]')) {
      renderCurrent();
      return;
    }
    // An area's own tab row (see sectionNav.js).
    const tab = e.target.closest('[data-section-tab]');
    if (tab) {
      switchView(tab.dataset.sectionTab, { localRoute: null });
      return;
    }
    const detail = e.target.closest('[data-open-player-detail]');
    if (detail) {
      openPlayerDetail(detail.dataset.openPlayerDetail);
      return;
    }
    const btn = e.target.closest('[data-navigate]');
    if (btn) {
      if (btn instanceof HTMLAnchorElement) e.preventDefault();
      const target = btn.dataset.navigateTargetId
        ? { type: btn.dataset.navigateTargetType || 'order', id: btn.dataset.navigateTargetId }
        : null;
      switchView(btn.dataset.navigate, { searchTarget: target });
    }
  });

  // Programmatic hooks for view modules that must drive navigation/redraws
  // from outside a click (e.g. the Tetris module jumping to the board view
  // when a realtime match starts, or refreshing its inline lobby on a socket
  // update). Kept as plain CustomEvents so modules stay decoupled from app.js.
  // detail is either the view name or { view, replace } (see switchView).
  window.addEventListener('respawn:navigate', (e) => {
    const detail = typeof e.detail === 'string' ? { view: e.detail } : e.detail ?? {};
    if (isKnownView(detail.view)) {
      switchView(detail.view, {
        replace: detail.replace === true,
        localRoute: detail.localRoute,
      });
    }
  });
  window.addEventListener('respawn:rerender', () => renderCurrent());
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    document.addEventListener(type, () => { searchTargetInView = false; }, { capture: true, passive: true });
  }
  document.addEventListener('pointerdown', releaseRenderHold, true);
  document.addEventListener('keydown', releaseRenderHold, true);
  window.addEventListener('respawn:group-changed', () => ctx.refresh());

  // Back/forward: jump to whichever view is recorded on the popped entry
  // instead of re-pushing it (see switchView's fromHistory param). No
  // recorded state (extremely old entry, or a browser that fired this
  // without one) falls back to today's usual landing view.
  window.addEventListener('popstate', (e) => {
    const hashRoute = parseAppHash(location.hash);
    const view = e.state?.view || hashRoute.view || (getMyId() ? 'home' : 'profile');
    const localRoute = e.state?.localRoute ?? hashRoute.localRoute;
    // A typed or linked "#tournaments/<id>/teams" or "#checklist/<id>" is a
    // one-shot target: store the plain hash so a later reload does not replay
    // the highlight or dialog.
    switchView(view, {
      fromHistory: true,
      replace: ['tournament-team', 'task'].includes(hashRoute.searchTarget?.type),
      localRoute,
      searchTarget: hashRoute.searchTarget,
    });
  });

  // Tapping a push notification while the app is already open: the service
  // worker focuses this window and posts the target view (see sw.js) instead
  // of reloading the whole SPA just to change tabs.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'navigate' && isKnownView(e.data.view)) {
        void followEventDeepLink(e.data.eventId, e.data.view, e.data.target ?? null);
      }
    });
  }
}

function wireSocket() {
  let reconnectFailureNotified = false;
  const refreshCoordinator = createConnectionRefreshCoordinator({
    refresh: async () => {
      // Socket.IO does not replay arbitrary application events. Invalidate
      // every secondary cache and reload the central REST state after the
      // transport reconnects.
      invalidateViewsAfterReconnect(VIEW_REGISTRY);
      await refreshGroupContext({ throwOnError: true });
      await Promise.all([loadAllAndPublish(), refreshNotificationBanner({ throwOnError: true })]);
      if (appReady) renderCurrentAfterPlayerDataLoad();
    },
    onRecovered: () => {
      reconnectFailureNotified = false;
    },
    onFailure: () => {
      // refreshGroupContext() and the notification refresh can fail outside
      // loadAllAndPublish(), so the coordinator settles the same gate too.
      startupData.markFailed();
      if (reconnectFailureNotified) return;
      showToast('Aktualisierung fehlgeschlagen – neuer Versuch läuft.', { error: true });
      reconnectFailureNotified = true;
    },
    onUnauthorized: () => location.reload(),
  });
  window.addEventListener('respawn:connection-restored', (event) => {
    refreshCoordinator.enqueue(event.detail);
  });
  window.addEventListener('respawn:connection-recovery-required', () => location.reload());

  // Only the long-lived application socket owns the global connection banner.
  // Arcade views open and intentionally close auxiliary sockets; those must
  // never make the whole app appear offline.
  const socket = connectSocket({ reportConnectionState: true });
  socket.on('pointsReports:changed', refreshPointsReports);

  // These payload-less events still need a fresh central snapshot, but only
  // screens that consume the changed entity are redrawn. Secondary caches
  // are marked stale without throwing their last-known content away.
  const sharedStateEvents = [
    'players:changed',
    'games:changed',
    'skills:changed',
    'leaderboard:changed',
    'events:changed',
  ];
  sharedStateEvents.forEach((event) =>
    socket.on(event, () => {
      const refreshesOpenFoodOrders = event === 'players:changed' && currentView === 'foodOrders';
      invalidateViewCaches(VIEW_REGISTRY, event, {
        excludeViews: refreshesOpenFoodOrders ? ['foodOrders'] : [],
      });
      if (refreshesOpenFoodOrders) void refreshFoodOrders(ctx);
      // Settlements and deadline closures arrive as leaderboard changes.
      if (event === 'leaderboard:changed') announceBettingChange(null);
      void queueSharedRefresh({ render: realtimeEventAffectsView(event, currentView) });
    })
  );
  // A tip, closing or reopening changes only the points snapshot: views that
  // show betting redraw from a fresh /api/points, and an open tip dialog
  // updates itself without the shared snapshot round trip.
  socket.on('betting:changed', (payload) => {
    invalidateViewCaches(VIEW_REGISTRY, 'betting:changed');
    announceBettingChange(payload?.roundId ?? null);
    if (realtimeEventAffectsView('betting:changed', currentView)) renderCurrent();
  });

  // These events carry the fresh payload directly, so we can update state
  // and re-render without an extra round trip — important since live-status
  // updates can arrive frequently (every agent report + periodic sweep).
  socket.on('live:changed', (payload) => {
    // Socket payloads bypass apiFetch, so the test-user filter must run here.
    state.live = filterTestUsers(payload);
    invalidateViewCaches(VIEW_REGISTRY, 'live:changed');
    if (currentView === 'home' || currentView === 'seating') renderCurrent();
  });
  socket.on('votes:changed', async (change) => {
    const refreshVersion = ++voteRealtimeRefreshVersion;
    let payload;
    try {
      // Vote aggregates cannot be filtered safely after the server has
      // grouped away player ids. Refetch through apiFetch so this device's
      // Admin-mode header decides whether fixture contributions are present.
      payload = await api.votes.get();
    } catch {
      return;
    }
    if (refreshVersion !== voteRealtimeRefreshVersion) return;
    const isNewRound = payload.open && payload.round > (lastVoteRound ?? 0);
    if (change?.open === false) invalidateViewCaches(VIEW_REGISTRY, 'votes:closed');
    invalidateViewCaches(VIEW_REGISTRY, 'votes:changed');
    lastVoteRound = Math.max(lastVoteRound ?? 0, payload.round);

    state.votes = payload;
    // Home shows an "Abstimmung läuft" status card driven by state.votes.
    if (currentView === 'votes' || currentView === 'home') renderCurrent();

    // Anyone with an identity gets nudged that a new vote opened, even if
    // they're not currently looking at the Votes tab — otherwise the only
    // way to notice is to happen to switch there. Skip it if they're already
    // on Votes: the view itself just updated in place, a toast on top would
    // just be noise.
    if (isNewRound && getMyId() && currentView !== 'votes') {
      showToast('Neue Abstimmung gestartet – tippen zum Mitmachen', {
        duration: 4500,
        onClick: () => switchView('votes'),
      });
    }
  });
  // Carries the changed row directly (see routes/preferences.ts) so it can be
  // patched into state.preferences without a round trip. Preferences drive
  // the voting view's sort order/display (see votes.js) and the Spiele
  // view's "Bock" numbers (see gameCatalog.js), but aren't part of the votes
  // payload, so that one tally is refetched too — cheap compared to a full
  // reload, and makes a slider change on one device show up everywhere else
  // immediately instead of only after some other event happens to reload.
  // A Vote ballot saved with „Bock übernehmen“ sends all its changed ratings
  // at once as `ratings: [{ gameId, rating }]`.
  socket.on('preferences:changed', async (payload) => {
    if (payload) {
      const { playerId } = payload;
      const changes = Array.isArray(payload.ratings) ? payload.ratings : [payload];
      for (const { gameId, rating } of changes) setPreference(playerId, gameId, rating);
    }
    try {
      state.votes = await api.votes.get();
    } catch {
      // transient failure - keep the last known votes state, not worth surfacing
    }
    if (currentView === 'votes' || currentView === 'gameCatalog') renderCurrent();
  });
  socket.on('matchmaking:generated', (payload) => {
    state.lastMatchmaking = payload;
    invalidateViewCaches(VIEW_REGISTRY, 'matchmaking:generated');
    if (currentView === 'matchmaking') renderCurrent();
  });
  // A draw's teams were fine-tuned (player moved) or a result was just
  // entered for it — refetch so everyone's history view stays in sync.
  socket.on('matchmaking:draws-changed', (payload) => {
    invalidateViewCaches(VIEW_REGISTRY, 'matchmaking:draws-changed');
    // A result was just recorded for this draw elsewhere — the "gerade
    // ausgelost" panel (if still showing that same draw) disappears too,
    // not just the history entry.
    if ((payload?.matchId || payload?.deleted) && state.lastMatchmaking?.id === payload.id) {
      state.lastMatchmaking = null;
    } else if (payload?.id && state.lastMatchmaking?.id === payload.id && !payload.tournamentId) {
      // Still open (moved player, server details): keep the fresh draw in sync.
      state.lastMatchmaking = { ...state.lastMatchmaking, ...payload };
    }
    if (currentView === 'matchmaking') renderCurrent();
  });
  socket.on('tournaments:changed', (payload) => {
    invalidateViewCaches(VIEW_REGISTRY, 'tournaments:changed');
    if (['tournaments', 'home', 'matchmaking', 'points', 'pointsAdmin'].includes(currentView)) renderCurrent();

    // Same pattern as the vote nudge: only the players actually named in
    // this notification see it, and not if they're already looking at the
    // tournament detail (it just updated in place). A renamed team is the
    // exception: its new name should be announced even on the detail page,
    // just not to the player who typed it.
    const myId = getMyId();
    const announceOnDetail = payload?.type === 'team_renamed';
    if (
      payload?.notify && myId && payload.notify.playerIds.includes(myId)
      && myId !== payload.notify.excludePlayerId
      && (currentView !== 'tournaments' || announceOnDetail)
    ) {
      showToast(payload.notify.message, {
        duration: 5000,
        onClick: () => {
          switchView('tournaments', {
            localRoute: { kind: 'detail', id: payload.tournamentId },
          });
        },
      });
    }
  });
  // Every notifyPlayers() call on the server also lands here — refresh the
  // header notification center so new entries appear without a reload.
  socket.on('push:sent', () => {
    refreshNotificationBanner();
    invalidateViewCaches(VIEW_REGISTRY, 'push:sent');
  });
  // A short-lived push topic was closed, completed or reached its deadline.
  // Refresh the center so its server-backed state remains current.
  socket.on('push:changed', refreshNotificationBanner);
  // Dismissals are personal: only refresh devices currently acting as the
  // player who marked this entry as seen.
  socket.on('push:seen', (payload) => {
    if (payload?.playerId === getMyId()) refreshNotificationBanner();
  });

  // Arcade lobbies opening/closing update the Home "Aktuell" card. The
  // Arcade views consume these payloads themselves; Home just refetches the
  // cross-game summary (GET /api/arcade/lobbies) instead of tracking four
  // different payload shapes.
  ['arcade:lobbies', 'tetris:lobbies', 'scribble:lobbies', 'pong:lobbies', 'blobby:lobbies', 'snake:lobbies', 'battleship:lobbies', 'challenge-rush:lobbies', 'chimp:lobbies'].forEach((event) =>
    socket.on(event, () => {
      invalidateViewCaches(VIEW_REGISTRY, 'arcade:lobbies-changed');
      if (currentView === 'home') renderCurrent();
    })
  );

  // Captain draft: the payload carries the full fresh state, so the Teams
  // view can re-render without a round trip. A newly started draft nudges
  // everyone who isn't already watching; a finished draft's teams land in
  // Historie (see draft.ts), so just point people there instead of
  // pinning the result to the top of the page.
  socket.on('draft:changed', (payload) => {
    setDraftState(payload);
    invalidateViewCaches(VIEW_REGISTRY, 'draft:changed');
    if (currentView === 'matchmaking') renderCurrent();
    if (payload?.started && getMyId() && currentView !== 'matchmaking') {
      showToast('Captain-Draft gestartet – tippen zum Zusehen', {
        duration: 5000,
        onClick: () => switchView('matchmaking'),
      });
    }
    if (payload?.completed) {
      showToast('Draft abgeschlossen – Teams stehen in der Historie', {
        duration: 5000,
        onClick: () => switchView('matchmaking'),
      });
    }
  });

  // Durchsagen land as a toast on every device — except the sender's, who
  // already got a "gesendet" confirmation from the form itself.
  socket.on('broadcast:new', (payload) => {
    invalidateViewCaches(VIEW_REGISTRY, 'broadcast:new');
    if (currentView === 'broadcast') renderCurrent();
    if (payload && payload.playerId !== getMyId()) {
      showToast(`${payload.playerName}: ${payload.message}`, { duration: 8000 });
    }
  });
  socket.on('broadcasts:changed', () => {
    invalidateViewCaches(VIEW_REGISTRY, 'broadcasts:changed');
    if (currentView === 'broadcast') renderCurrent();
  });

  // The Info dialog refreshes itself while it is open; nothing else on screen
  // depends on those entries.
  socket.on('info:changed', () => invalidateViewCaches(VIEW_REGISTRY, 'info:changed'));

  socket.on('foodOrders:changed', (payload) => {
    invalidateViewCaches(VIEW_REGISTRY, 'foodOrders:changed', {
      excludeViews: currentView === 'foodOrders' ? ['foodOrders'] : [],
    });
    if (currentView === 'foodOrders') {
      // Silent background refetch (see refreshFoodOrders) instead of the
      // hard invalidate+"Lädt…" reload every other live update uses - that
      // would flash and jump the view back to the top on every payment
      // toggle, including the echo of this device's own change.
      refreshFoodOrders(ctx);
    } else if (currentView === 'home') renderCurrent();
    const myId = getMyId();
    if (foodNoticeVisible(payload?.notify, { myId, currentView })) {
      showToast(payload.notify.message, {
        duration: 5000,
        onClick: () => switchView('foodOrders', { searchTarget: payload.notify.target ?? null }),
      });
    }
  });

  socket.on('arrivals:changed', () => {
    invalidateViewCaches(VIEW_REGISTRY, 'arrivals:changed');
    if (currentView === 'arrivals') renderCurrent();
  });
  socket.on('checklist:changed', (payload) => {
    // The payload says whether tasks or someone's items changed; passing it on
    // keeps an unrelated half of the cache (and the Packliste draft it feeds)
    // from being thrown away.
    invalidateViewCaches(VIEW_REGISTRY, 'checklist:changed', { payload });
    // Only the two checklist views show this data; the other Orga tabs keep
    // their drafts untouched.
    if (['checklist', 'checklistPacking', 'points', 'pointsAdmin'].includes(currentView)) renderCurrent();
    // Home's "Meine To-Dos" counts the shared pool's free To-Dos from this
    // data (see renderMyTodos() in home.js), so a stale cache on an
    // already-open Home view has to trigger a re-render too.
    // scope: 'items' is someone's private Packliste, which invalidateChecklist
    // deliberately leaves the tasks cache untouched for, so it can't change
    // what the tile shows and doesn't need a Home rebuild either.
    else if (currentView === 'home' && payload?.scope !== 'items') renderCurrent();
  });

  socket.on('music:changed', () => {
    invalidateViewCaches(VIEW_REGISTRY, 'music:changed');
    if (currentView === 'music') renderCurrent();
  });
  socket.on('event-context:changed', async () => {
    invalidateEventScopedViews(VIEW_REGISTRY);
    await loadAllAndPublish();
    renderEventContextSwitcher();
    await refreshNotificationBanner();
    renderCurrent();
  });
  socket.on('groups:changed', async () => {
    await refreshGroupContext();
    invalidateViewCaches(VIEW_REGISTRY, 'groups:changed');
    if (['admin', 'adminFeatureUsage', 'adminFeedback'].includes(currentView)) renderCurrent();
  });
}

async function main() {
  await ensureLogin();
  const app = document.getElementById('app');
  app.hidden = false;
  // The shell is deliberately interactive before the first central snapshot
  // arrives (see initialDataLoad below). Publish which of the two states it is
  // in, so anything that genuinely depends on the roster - the onboarding tour,
  // and the browser tests - can wait for a state instead of guessing a delay.
  app.dataset.playerData = 'loading';
  await initGroupContext();
  wireNav();
  initGlobalSearch((entry) => {
    // Info entries and foreign profiles have no own area any more — they open
    // as a dialog over the current view instead of navigating away from it.
    if (entry.target?.type === 'info' || entry.action === 'info') {
      openInfoBoard({ focusEntryId: entry.target?.id ?? null });
      return;
    }
    if (entry.target?.type === 'player') {
      if (entry.target.id === getMyId()) switchView('profile');
      else openPlayerDetail(entry.target.id);
      return;
    }
    if (entry.target?.type === 'game') focusGameCatalog(entry.target.id);
    switchView(entry.view, {
      searchTarget: entry.target?.type === 'tournament' ? null : entry.target,
      localRoute:
        entry.target?.type === 'tournament'
          ? { kind: 'detail', id: entry.target.id }
          : null,
    });
  });
  wireAdminMode();
  initConnectionStatus();
  initNotificationBanner();
  initNavBadges();
  wireEventContextSwitcher();
  // Socket connection and REST cache recovery are background concerns. The
  // app shell and onboarding must still become usable when a single refresh
  // request fails temporarily (or keeps retrying in the background).
  const initialDataLoad = loadAllAndPublish()
    .then((committed) => {
      // loadAll() resolves false when a newer central snapshot took over the
      // generation — during startup that is the refresh the first socket
      // connection triggers. Publishing readiness anyway would release
      // waitForPlayerData() while the roster is still the pre-load one, which
      // is the very race these changes remove. That refresh runs through
      // runSharedRefresh() and marks readiness itself once it commits. Everything
      // downstream that needs loaded data waits for that commit through the
      // startup barrier, so resolving early here cannot hand them stale state.
      if (!committed) return startupData.settled;
      renderEventContextSwitcher();
      syncFeatureNavigation();
      if (appReady) renderCurrentAfterPlayerDataLoad();
    })
    .catch((error) => {
      // loadAllAndPublish() already settled and published the shared gate.
      if (error?.status !== 401) showToast('Daten konnten noch nicht geladen werden – neuer Versuch läuft.', { error: true });
    });
  // Start the initial snapshot before opening the socket. This gives it the
  // oldest generation, so any reconnect refresh that starts afterwards wins
  // the state commit even when the initial requests resolve late.
  wireSocket();
  appReady = true;
  await initOnboarding({ navigate: (view) => switchView(view, { replace: true }), rerender: renderCurrent, getCurrentView: () => currentView });
  lastVoteRound = state.votes ? state.votes.round : null;
  let linkedEventActive = true;
  const pushedEventId = new URL(location.href).searchParams.get('eventId');
  if (pushedEventId) {
    await initialDataLoad;
    // Never let a stale link abort the remaining startup: the base history
    // entry, the initial switchView() and onboarding all still have to run.
    // The parameter is dropped either way, or a failing link would replay its
    // failure on every reload of this tab.
    linkedEventActive = await followEventDeepLink(pushedEventId);
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('eventId');
    history.replaceState(history.state, '', `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
  }
  // A push notification's deep link (e.g. /#votes, opened by sw.js when no
  // app window existed yet) overrides that default so the tap actually lands
  // where the notification promised.
  const hashRoute = parseAppHash(location.hash);
  // The linked entry cannot exist in another event; its area still opens.
  if (!linkedEventActive) hashRoute.searchTarget = null;
  const hashView = hashRoute.view;
  // A reload keeps the view the browser was on (stored on the history entry
  // by switchView) instead of bouncing back to Home mid-workflow.
  const restoredView = history.state?.view;
  const restoredLocalRoute = history.state?.localRoute ?? null;
  const restoredLocalParent = history.state?.localParent === true;
  const initialView = isKnownView(hashView)
    ? hashView
    : isKnownView(restoredView)
      ? restoredView
      : 'home';
  // Establishes the base history entry the very first popstate can land on
  // (replace, not push — this page load shouldn't cost an extra back-step)
  // before any tab switch starts pushing entries on top of it.
  const initialLocalRoute = isKnownView(hashView) ? hashRoute.localRoute : restoredLocalRoute;
  history.replaceState(
    { view: initialView, localRoute: initialLocalRoute, localParent: restoredLocalParent },
    '',
    appHash(initialView, initialLocalRoute, hashRoute.searchTarget),
  );
  switchView(initialView, {
    fromHistory: true,
    localRoute: initialLocalRoute,
    searchTarget: hashRoute.searchTarget,
  });
  // The core tour's step list depends on the admin role, which only exists
  // on state.players once initialDataLoad resolves (see loadAll() above).
  // The app itself stays interactive regardless - only starting the tour
  // waits, so an admin's first login never silently loses the Admin step to
  // this still-loading player list. initialDataLoad never rejects (see its
  // own .catch() above), so this can't turn a failed refresh into a stuck
  // startup.
  await initialDataLoad;
  maybeStartOnboarding();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  showToast(`Fehler beim Start: ${err.message}`, { error: true });
});
