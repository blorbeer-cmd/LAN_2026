// Top-level areas of the app. Several formerly standalone views now share one
// area with a tab row (Rangliste+Statistiken+Hall of Fame,
// Packliste+To-Dos+An-/Abreise) so the bottom nav stays short and related work
// sits next to each other instead of in separate corners of the "Mehr" hub.
//
// Every tab keeps its own route on purpose. Deep links, the browser back
// button and already persisted push urls ("/#matchmaking", "/#checklist")
// therefore keep working exactly as before — only where a route is *presented*
// changed, not what it is called.

import { viewIsEnabledForEvent } from './eventFeatures.js';
import { SECTION_MANIFEST, sectionViews, usesStandaloneOrgaPages, viewDefinition } from './viewManifest.js';

// Tabs and labels come from the route registry. The section manifest only
// supplies the shared area label/icon and optional navigation metadata.
export const SECTIONS = Object.freeze(Object.fromEntries(
  Object.entries(SECTION_MANIFEST).map(([key, section]) => [key, Object.freeze({
    title: section.label,
    tabs: Object.freeze(sectionViews(key)),
  })])
));

// view -> section key, for every route that belongs to one.
const SECTION_BY_VIEW = Object.freeze(
  Object.fromEntries(
    Object.entries(SECTIONS).flatMap(([key, section]) => section.tabs.map((tab) => [tab.view, key]))
  )
);

export function sectionKeyForView(view) {
  return SECTION_BY_VIEW[view] ?? null;
}

export function sectionForView(view) {
  const key = sectionKeyForView(view);
  return key ? SECTIONS[key] : null;
}

export function sectionTabsForEvent(key, event) {
  return (SECTIONS[key]?.tabs ?? []).filter((tab) => viewIsEnabledForEvent(tab.view, event));
}

// The route a section opens on when it is entered from the bottom nav or the
// "Mehr" hub: the first tab available for the active event.
export function sectionEntryView(key, event) {
  return sectionTabsForEvent(key, event)[0]?.view ?? null;
}

// Which primary-nav entry should light up for the currently rendered route.
// Direct event navigation wins, routes presented through "Mehr" keep that
// parent highlighted, and a remaining route inside a tabbed area highlights
// the shared area button.
// Sub-pages without their own navigation entry borrow their parent's
// highlight, so the bar still shows where the page lives ("Meine Statistiken"
// is opened from "Mein Profil"). The desktop rail keeps its own map in
// bottomNav.js (DESKTOP_PARENT_BY_VIEW).
const NAV_PARENT_BY_VIEW = Object.freeze({ myStats: 'profile', tournaments: 'matchmaking' });

export function navGroupForView(view, event) {
  const parent = NAV_PARENT_BY_VIEW[view];
  if (parent) return navGroupForView(parent, event);
  const eventType = event?.eventType;
  const definition = viewDefinition(view);
  const sectionKey = sectionKeyForView(view);
  if (eventType && definition?.navigation?.bottom?.[eventType]) {
    return usesStandaloneOrgaPages(eventType) && sectionKey === 'orga' ? view : sectionKey ?? view;
  }
  if (eventType && definition?.navigation?.more?.eventTypes?.includes(eventType)) return 'more';
  if (eventType && SECTION_MANIFEST[sectionKey]?.navigation?.more?.eventTypes?.includes(eventType)) return 'more';
  if (usesStandaloneOrgaPages(eventType) && sectionKey === 'orga') return view;
  return sectionKey ?? view;
}

// Layout position inside the tab row; null while the row is not displayed.
function tabBox(tab) {
  return tab?.offsetWidth ? { left: tab.offsetLeft, top: tab.offsetTop, width: tab.offsetWidth } : null;
}

// Each tab is its own route, so the whole row is rebuilt on a tab change. The
// highlight still glides: the new active tab starts its marker where the old
// one was. `is-continued` keeps the row itself out of the view's fade-in.
function glideActiveTab(nav, from) {
  const tab = nav?.querySelector('[aria-current]');
  const to = tabBox(tab);
  if (!to) return;
  nav.style.setProperty('--glide-x', `${from.left - to.left}px`);
  nav.style.setProperty('--glide-y', `${from.top - to.top}px`);
  nav.style.setProperty('--glide-width', `${from.width}px`);
  nav.classList.add('is-continued', 'is-gliding');
  nav.addEventListener('animationend', () => nav.classList.remove('is-gliding'), { once: true });
}

// Renders an area's title and tab row into `container` and returns the element
// the active tab's own renderer should draw into. Sub-views keep rendering
// exactly as before — they just no longer own the page heading.
//
// Re-rendering the same route keeps the existing shell and hands back the very
// same `.section-view` element instead of a fresh empty one. Several renderers
// read their own previous DOM before overwriting it — the Packliste carries the
// half-typed add-item field and its focus that way — and replacing the node
// first would silently hand them an empty container on every background
// refresh.
export function renderSectionShell(container, view, { event } = {}) {
  const section = sectionForView(view);
  if (!section) throw new Error(`Kein Bereich für Ansicht ${view}`);
  const sectionKey = sectionKeyForView(view);
  const visibleTabs = sectionTabsForEvent(sectionKey, event);
  const standalone = usesStandaloneOrgaPages(event?.eventType) && sectionKey === 'orga';
  const visibleTabSignature = standalone
    ? `standalone:${view}`
    : visibleTabs.map((tab) => tab.view).join(',');

  const existing = container.querySelector(':scope > .section-view');
  if (
    existing &&
    container.dataset.sectionView === view &&
    container.dataset.sectionTabs === visibleTabSignature
  ) {
    return existing;
  }

  const tabs = visibleTabs
    .map((tab) => {
      const active = tab.view === view;
      return `<button type="button" class="btn btn-sm section-tab${active ? ' btn-primary' : ''}"
        data-section-tab="${tab.view}"${active ? ' aria-current="page"' : ''}>${tab.label}</button>`;
    })
    .join('');

  const activeTab = visibleTabs.find((tab) => tab.view === view);
  const pageTitle = activeTab?.label ?? section.title;
  const title = standalone ? pageTitle : section.title;
  const tabNavigation = standalone
    ? ''
    : `<nav class="section-tabs" aria-label="Bereiche in ${section.title}">${tabs}</nav>`;
  const heading = sectionKey === 'orga' && !standalone
    ? `<div class="more-subpage-header more-subpage-header--tabs">
         <div class="more-subpage-title-row">
           <h1 class="view-title"><span class="orga-area-title">${title}</span><span class="orga-page-title">${pageTitle}</span></h1>
         </div>
         ${tabNavigation}
       </div>`
    : standalone
      ? `<h1 class="view-title">${title}</h1>`
      : `<div class="section-page-header"><h1 class="view-title">${title}</h1>${tabNavigation}</div>`;
  const previousTab = container.dataset.sectionTabs === visibleTabSignature
    ? tabBox(container.querySelector('.section-tabs [aria-current]')) : null;
  container.innerHTML = `
    ${heading}
    <div class="section-view"></div>
  `;
  container.dataset.sectionView = view;
  container.dataset.sectionTabs = visibleTabSignature;
  if (previousTab) glideActiveTab(container.querySelector('.section-tabs'), previousTab);
  return container.querySelector(':scope > .section-view');
}
