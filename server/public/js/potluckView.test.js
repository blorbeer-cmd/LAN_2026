// Loading and reloading of the Mitbring-Listen section (views/potluck.js)
// with a stubbed API and no real DOM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPotluckCache,
  potluckSectionHtml,
  refreshPotluck,
  reloadAfterPotluckChange,
} from './views/potluck.js';
import { api } from './api.js';

function list(entries) {
  return {
    id: 'buffet',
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

async function withListApi(stub, run) {
  const previous = api.potluck.list;
  api.potluck.list = stub;
  try {
    await run({ rerender() {} });
  } finally {
    api.potluck.list = previous;
  }
}

test('a GET that was already running before a change is followed by a fresh one', async () => {
  await withListApi(async () => ({ lists: [list([])] }), async (ctx) => {
    clearPotluckCache();
    await refreshPotluck(ctx);

    // The live refresh started before Alice's save; its answer is older.
    const stale = deferred();
    const responses = [stale.promise, Promise.resolve({ lists: [list(['Tiramisu'])] })];
    api.potluck.list = () => responses.shift();
    const running = refreshPotluck(ctx);
    const afterChange = reloadAfterPotluckChange(ctx);
    stale.resolve({ lists: [list([])] });
    await Promise.all([running, afterChange]);
    assert.match(potluckSectionHtml('alice'), /Tiramisu/);
    assert.equal(responses.length, 0, 'exactly one more GET after the running one');
  });
});

test('a failed GET still runs the round another caller asked for meanwhile', async () => {
  const failing = deferred();
  const responses = [failing.promise, Promise.resolve({ lists: [list(['Tiramisu'])] })];
  let calls = 0;
  const stub = () => {
    calls += 1;
    return responses.shift();
  };
  await withListApi(stub, async (ctx) => {
    clearPotluckCache();
    const leftEvent = refreshPotluck(ctx);
    clearPotluckCache(); // the reader switches events while the GET runs
    const newEvent = refreshPotluck(ctx);
    failing.resolve(Promise.reject(new Error('Netzwerkfehler')));
    await Promise.all([leftEvent, newEvent]);
    assert.equal(calls, 2, 'the queued round still sends its own request');
    assert.match(potluckSectionHtml('alice'), /Tiramisu/);
  });
});

test('a failed first load offers "Erneut laden" instead of an endless "Lädt…"', async () => {
  const stub = async () => {
    throw new Error('Netzwerkfehler');
  };
  await withListApi(stub, async (ctx) => {
    clearPotluckCache();
    assert.match(potluckSectionHtml('alice'), /Lädt…/);
    await refreshPotluck(ctx);
    const html = potluckSectionHtml('alice');
    assert.match(html, /Mitbring-Listen konnten nicht geladen werden/);
    assert.match(html, /id="potluck-retry-btn"/);
    assert.doesNotMatch(html, /Lädt…/);

    api.potluck.list = async () => ({ lists: [list(['Tiramisu'])] });
    await refreshPotluck(ctx);
    assert.match(potluckSectionHtml('alice'), /Tiramisu/);
  });
});

test('a change reports a failed last reload even after an older GET succeeded', async () => {
  await withListApi(async () => ({ lists: [list([])] }), async (ctx) => {
    clearPotluckCache();
    await refreshPotluck(ctx);

    // A live refresh is running when Alice saves; it still answers with the
    // old state, and the round the change queued fails.
    const older = deferred();
    const responses = [older.promise, Promise.reject(new Error('Netzwerkfehler'))];
    responses[1].catch(() => {});
    api.potluck.list = () => responses.shift();
    const running = refreshPotluck(ctx);
    const afterChange = reloadAfterPotluckChange(ctx);
    older.resolve({ lists: [list([])] });
    const [, shown] = await Promise.all([running, afterChange]);
    assert.equal(shown, false, 'the save path learns that its change may not be visible');
  });
});
