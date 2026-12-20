// Cache reconciliation of the Mitbring-Listen section (views/potluck.js) with
// a stubbed API and no real DOM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPotluckMutation,
  clearPotluckCache,
  potluckMutationGeneration,
  potluckSectionHtml,
  refreshPotluck,
} from './views/potluck.js';
import { api } from './api.js';

function list(entries, revision = entries.length + 1) {
  return {
    id: 'buffet',
    revision,
    title: 'Silvester-Buffet',
    notes: null,
    startsAt: null,
    categories: ['Dessert'],
    createdBy: 'alice',
    createdByName: 'Alice',
    entries: entries.map((description, index) => ({
      id: `e${index}`,
      playerId: 'p',
      playerName: 'P',
      category: 'Dessert',
      description,
      servings: null,
      tags: [],
    })),
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test('a late mutation answer never hides newer entries from other people', async () => {
  const previous = api.potluck.list;
  const ctx = { rerender() {} };
  try {
    clearPotluckCache();
    api.potluck.list = async () => ({ lists: [list(['Tiramisu', 'Muffins'])] });
    await refreshPotluck(ctx);
    assert.match(potluckSectionHtml('alice'), /Muffins/);

    // Alice's save answer is older than the live refresh that already brought
    // Bob's muffins; the follow-up GET restores the server state.
    await applyPotluckMutation(ctx, potluckMutationGeneration(), { updated: list(['Tiramisu']) });
    assert.match(potluckSectionHtml('alice'), /Muffins/);
  } finally {
    api.potluck.list = previous;
  }
});

test('a GET that was already running cannot undo a newer mutation answer', async () => {
  const previous = api.potluck.list;
  const ctx = { rerender() {} };
  try {
    clearPotluckCache();
    api.potluck.list = async () => ({ lists: [list([])] });
    await refreshPotluck(ctx);

    const stale = deferred();
    const responses = [stale.promise, Promise.resolve({ lists: [list(['Tiramisu'])] })];
    api.potluck.list = () => responses.shift();
    const running = refreshPotluck(ctx);
    const mutation = applyPotluckMutation(ctx, potluckMutationGeneration(), { updated: list(['Tiramisu']) });
    stale.resolve({ lists: [list([])] });
    await Promise.all([running, mutation]);
    assert.match(potluckSectionHtml('alice'), /Tiramisu/);
    assert.equal(responses.length, 0, 'the dropped snapshot is followed by one fresh GET');
  } finally {
    api.potluck.list = previous;
  }
});

test('an answer from before an event switch leaves the new event alone', async () => {
  const previous = api.potluck.list;
  const ctx = { rerender() {} };
  try {
    clearPotluckCache();
    const sentUnder = potluckMutationGeneration();
    clearPotluckCache();
    api.potluck.list = async () => ({ lists: [] });
    await refreshPotluck(ctx);
    await applyPotluckMutation(ctx, sentUnder, { updated: list(['Tiramisu']) });
    assert.doesNotMatch(potluckSectionHtml('alice'), /Tiramisu/);
  } finally {
    api.potluck.list = previous;
  }
});

test('a failed GET still runs the round another caller asked for meanwhile', async () => {
  const previous = api.potluck.list;
  const ctx = { rerender() {} };
  try {
    clearPotluckCache();
    const failing = deferred();
    const responses = [failing.promise, Promise.resolve({ lists: [list(['Tiramisu'])] })];
    let calls = 0;
    api.potluck.list = () => {
      calls += 1;
      return responses.shift();
    };
    const leftEvent = refreshPotluck(ctx);
    clearPotluckCache(); // the reader switches events while the GET runs
    const newEvent = refreshPotluck(ctx);
    failing.resolve(Promise.reject(new Error('Netzwerkfehler')));
    await Promise.all([leftEvent, newEvent]);
    assert.equal(calls, 2, 'the queued round still sends its own request');
    assert.match(potluckSectionHtml('alice'), /Tiramisu/);
  } finally {
    api.potluck.list = previous;
  }
});

test('a late save answer keeps a newer entry even when the follow-up GET fails', async () => {
  const previous = api.potluck.list;
  const ctx = { rerender() {} };
  try {
    clearPotluckCache();
    api.potluck.list = async () => ({ lists: [list(['Tiramisu', 'Muffins'])] });
    await refreshPotluck(ctx);
    api.potluck.list = async () => {
      throw new Error('Netzwerkfehler');
    };
    await applyPotluckMutation(ctx, potluckMutationGeneration(), { updated: list(['Tiramisu']) });
    assert.match(potluckSectionHtml('alice'), /Muffins/);
  } finally {
    api.potluck.list = previous;
  }
});

test('a late save answer does not bring back a list someone deleted meanwhile', async () => {
  const previous = api.potluck.list;
  const ctx = { rerender() {} };
  try {
    clearPotluckCache();
    // A live refresh already shows the list gone; the follow-up GET fails.
    api.potluck.list = async () => ({ lists: [] });
    await refreshPotluck(ctx);
    api.potluck.list = async () => {
      throw new Error('Netzwerkfehler');
    };
    await applyPotluckMutation(ctx, potluckMutationGeneration(), { updated: list(['Tiramisu']) });
    assert.doesNotMatch(potluckSectionHtml('alice'), /Silvester-Buffet/);
    // A list this device just created still appears at once.
    await applyPotluckMutation(ctx, potluckMutationGeneration(), { updated: list([]), created: true });
    assert.match(potluckSectionHtml('alice'), /Silvester-Buffet/);
  } finally {
    api.potluck.list = previous;
  }
});
