// DOM-free helpers for Mitbring-Listen (views/potluck.js). The server keeps
// the same default categories and tag keys (src/routes/potluck.ts).

export const POTLUCK_DEFAULT_CATEGORIES = Object.freeze([
  'Hauptgericht',
  'Salat & Beilage',
  'Dessert',
  'Snacks',
  'Getränke',
  'Sonstiges',
]);

export const POTLUCK_TAG_LABELS = Object.freeze({
  vegetarian: 'vegetarisch',
  vegan: 'vegan',
  gluten_free: 'glutenfrei',
  lactose_free: 'laktosefrei',
  nuts: 'enthält Nüsse',
  alcohol: 'enthält Alkohol',
});

const MAX_CATEGORIES = 12;
const MAX_CATEGORY_LENGTH = 30;

// One group per category in the list's own order, each with its entries.
// An entry whose category is no longer part of the list (should not happen,
// the server refuses that) still shows up at the end instead of vanishing.
export function groupPotluckEntries(list) {
  const groups = list.categories.map((category, index) => ({ category, index, entries: [] }));
  const byCategory = new Map(groups.map((group) => [group.category, group]));
  for (const entry of list.entries) {
    let group = byCategory.get(entry.category);
    if (!group) {
      group = { category: entry.category, index: groups.length, entries: [] };
      groups.push(group);
      byCategory.set(entry.category, group);
    }
    group.entries.push(entry);
  }
  return groups;
}

// Turns the "eine pro Zeile" textarea into the category array the server
// expects, with the same limits, so mistakes surface before the request.
export function parseCategoryLines(text) {
  const categories = [];
  const seen = new Set();
  for (const line of String(text ?? '').split('\n')) {
    const name = line.trim();
    if (!name) continue;
    if (name.length > MAX_CATEGORY_LENGTH) {
      return { error: `Eine Kategorie darf höchstens ${MAX_CATEGORY_LENGTH} Zeichen lang sein.` };
    }
    const key = name.toLocaleLowerCase('de-DE');
    if (seen.has(key)) return { error: `Die Kategorie „${name}“ steht doppelt in der Liste.` };
    seen.add(key);
    categories.push(name);
  }
  if (categories.length === 0) return { error: 'Bitte mindestens eine Kategorie angeben.' };
  if (categories.length > MAX_CATEGORIES) return { error: `Höchstens ${MAX_CATEGORIES} Kategorien.` };
  return { categories };
}

// Applies the answer of a create/update/delete to the cached lists. A request
// started in another event (or before the cache was dropped) must not leak
// its list into the current one: the caller passes the cache generation it
// saw when sending, and a mismatch leaves the cache untouched (`null`).
export function reconcilePotluckMutation(
  lists,
  { mutationGeneration, currentGeneration, updated = null, removedId = null, created = false },
) {
  if (mutationGeneration !== currentGeneration || !lists) return null;
  if (removedId) return lists.filter((list) => list.id !== removedId);
  if (!updated) return lists;
  const index = lists.findIndex((list) => list.id === updated.id);
  // Only a list this device just created is new to the cache. An answer about
  // an existing list that is gone meanwhile (someone deleted it and a live
  // refresh already removed it) must not bring it back.
  if (index === -1) return created ? [updated, ...lists] : lists;
  // The server counts every change to a list; an answer that is older than
  // what a live refresh already showed (someone else added an entry
  // meanwhile) must not take that newer state away again.
  if ((lists[index].revision ?? 0) > (updated.revision ?? 0)) return lists;
  return lists.map((list, position) => (position === index ? updated : list));
}

// Whether a foodOrders:changed notice becomes a toast. Order notices stay
// silent on Essen, where the change is already visible; a new Mitbring-Liste
// (`kind: 'potluck'`) is news there too. The author never sees their own.
export function foodNoticeVisible(notify, { myId, currentView }) {
  if (!notify || !myId || myId === notify.excludePlayerId) return false;
  return currentView !== 'foodOrders' || notify.kind === 'potluck';
}
