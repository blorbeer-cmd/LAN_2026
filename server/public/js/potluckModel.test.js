import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupPotluckEntries, parseCategoryLines, reconcilePotluckMutation } from './potluckModel.js';

test('groupPotluckEntries keeps the list order and shows empty categories as gaps', () => {
  const groups = groupPotluckEntries({
    categories: ['Salat', 'Dessert', 'Getränke'],
    entries: [
      { id: 'a', category: 'Dessert' },
      { id: 'b', category: 'Dessert' },
      { id: 'c', category: 'Salat' },
      { id: 'd', category: 'Alt' },
    ],
  });
  assert.deepEqual(
    groups.map((group) => [group.category, group.entries.map((entry) => entry.id)]),
    [['Salat', ['c']], ['Dessert', ['a', 'b']], ['Getränke', []], ['Alt', ['d']]],
  );
});

test('parseCategoryLines trims, skips blank lines and rejects duplicates and limits', () => {
  assert.deepEqual(parseCategoryLines(' Salat \n\nDessert\n'), { categories: ['Salat', 'Dessert'] });
  assert.match(parseCategoryLines('Salat\nsalat').error, /doppelt/);
  assert.match(parseCategoryLines('  \n').error, /mindestens eine/);
  assert.match(parseCategoryLines('x'.repeat(31)).error, /30 Zeichen/);
  assert.match(parseCategoryLines(Array.from({ length: 13 }, (_, i) => `K${i}`).join('\n')).error, /Höchstens 12/);
});

test('reconcilePotluckMutation drops an answer from an older event and applies current ones', () => {
  const lists = [{ id: 'a', title: 'Buffet' }];
  const fromOtherEvent = { id: 'x', title: 'Grillen (anderes Event)' };
  assert.equal(
    reconcilePotluckMutation(lists, { mutationGeneration: 1, currentGeneration: 2, updated: fromOtherEvent }),
    null,
    'a stale answer leaves the current cache untouched',
  );
  assert.equal(reconcilePotluckMutation(lists, { mutationGeneration: 1, currentGeneration: 2, removedId: 'a' }), null);
  assert.deepEqual(
    reconcilePotluckMutation(lists, { mutationGeneration: 2, currentGeneration: 2, updated: { id: 'b', title: 'Neu' } }),
    [{ id: 'b', title: 'Neu' }, { id: 'a', title: 'Buffet' }],
  );
  assert.deepEqual(
    reconcilePotluckMutation(lists, { mutationGeneration: 2, currentGeneration: 2, updated: { id: 'a', title: 'Geändert' } }),
    [{ id: 'a', title: 'Geändert' }],
  );
  assert.deepEqual(reconcilePotluckMutation(lists, { mutationGeneration: 2, currentGeneration: 2, removedId: 'a' }), []);
});
