import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foodNoticeVisible, groupPotluckEntries, parseCategoryLines } from './potluckModel.js';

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

test('foodNoticeVisible announces a new Mitbring-Liste on Essen but keeps order notices quiet there', () => {
  const potluck = { kind: 'potluck', excludePlayerId: 'alice', message: 'Neue Mitbring-Liste' };
  const order = { excludePlayerId: 'alice', message: 'Neue Bestellung' };
  assert.equal(foodNoticeVisible(potluck, { myId: 'bob', currentView: 'foodOrders' }), true);
  assert.equal(foodNoticeVisible(order, { myId: 'bob', currentView: 'foodOrders' }), false);
  assert.equal(foodNoticeVisible(order, { myId: 'bob', currentView: 'home' }), true);
  assert.equal(foodNoticeVisible(potluck, { myId: 'alice', currentView: 'home' }), false, 'never to the author');
  assert.equal(foodNoticeVisible(undefined, { myId: 'bob', currentView: 'home' }), false);
});
