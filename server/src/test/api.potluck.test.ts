// Integration tests for Mitbring-Listen: creating a list with default or own
// categories, entering, changing and removing what one brings, ownership,
// category edits that would orphan entries, and the parallel race between
// removing a category and adding an entry to it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createTestApp } from './testApp';
import { db } from '../db';

const app = createTestApp();

let alice: { id: string };
let bob: { id: string };
let listId: string;

function as(playerId: string) {
  return { 'x-test-player-id': playerId };
}

test('setup: two players', async () => {
  alice = (await request(app).post('/api/players').send({ name: 'Buffet Alice' })).body;
  bob = (await request(app).post('/api/players').send({ name: 'Buffet Bob' })).body;
});

test('POST /api/potluck validates title, notes, time and categories', async () => {
  const cases: Array<Record<string, unknown>> = [
    {},
    { title: '   ' },
    { title: 'x'.repeat(81) },
    { title: 'Buffet', notes: 'x'.repeat(501) },
    { title: 'Buffet', startsAt: 'morgen' },
    { title: 'Buffet', categories: [] },
    { title: 'Buffet', categories: ['Dessert', 'dessert'] },
    { title: 'Buffet', categories: ['x'.repeat(31)] },
    { title: 'Buffet', categories: Array.from({ length: 13 }, (_, i) => `K${i}`) },
  ];
  for (const body of cases) {
    const res = await request(app).post('/api/potluck').set(as(alice.id)).send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('POST /api/potluck creates a list with the default categories and lists it', async () => {
  const startsAt = Date.UTC(2026, 11, 31, 19);
  const res = await request(app)
    .post('/api/potluck')
    .set(as(alice.id))
    .send({ title: '  Silvester-Buffet ', notes: 'Bitte Servierlöffel mitbringen', startsAt });
  assert.equal(res.status, 201);
  assert.equal(res.body.title, 'Silvester-Buffet');
  assert.equal(res.body.createdByName, 'Buffet Alice');
  assert.equal(res.body.startsAt, startsAt);
  assert.deepEqual(res.body.categories, ['Hauptgericht', 'Salat & Beilage', 'Dessert', 'Snacks', 'Getränke', 'Sonstiges']);
  assert.deepEqual(res.body.entries, []);
  listId = res.body.id;

  const own = await request(app).post('/api/potluck').set(as(bob.id)).send({ title: 'Grillen', categories: [' Fleisch ', 'Salat'] });
  assert.equal(own.status, 201);
  assert.deepEqual(own.body.categories, ['Fleisch', 'Salat']);

  const list = await request(app).get('/api/potluck').set(as(bob.id));
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.lists.map((l: { title: string }) => l.title), ['Grillen', 'Silvester-Buffet']);
  assert.ok(list.body.tags.includes('vegan'));
});

test('entries: everyone enters what they bring, with servings and diet hints', async () => {
  const invalid: Array<Record<string, unknown>> = [
    { category: 'Dessert' },
    { category: 'Dessert', description: 'x'.repeat(121) },
    { description: 'Tiramisu' },
    { category: 'Dessert', description: 'Tiramisu', servings: 0 },
    { category: 'Dessert', description: 'Tiramisu', servings: 2.5 },
    { category: 'Dessert', description: 'Tiramisu', tags: ['spicy'] },
  ];
  for (const body of invalid) {
    const res = await request(app).post(`/api/potluck/${listId}/entries`).set(as(bob.id)).send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const unknownCategory = await request(app)
    .post(`/api/potluck/${listId}/entries`)
    .set(as(bob.id))
    .send({ category: 'Suppe', description: 'Kürbissuppe' });
  assert.equal(unknownCategory.status, 409);
  const missingList = await request(app)
    .post('/api/potluck/nope/entries')
    .set(as(bob.id))
    .send({ category: 'Dessert', description: 'Tiramisu' });
  assert.equal(missingList.status, 404);

  const res = await request(app)
    .post(`/api/potluck/${listId}/entries`)
    .set(as(bob.id))
    .send({ category: 'Dessert', description: ' Tiramisu ', servings: 8, tags: ['vegan', 'vegetarian', 'vegan'] });
  assert.equal(res.status, 201);
  assert.equal(res.body.entries.length, 1);
  const entry = res.body.entries[0];
  assert.equal(entry.playerName, 'Buffet Bob');
  assert.equal(entry.description, 'Tiramisu');
  assert.equal(entry.servings, 8);
  // Stored once each, in catalogue order.
  assert.deepEqual(entry.tags, ['vegetarian', 'vegan']);

});

test('entries: only the author or an admin may change or remove an entry', async () => {
  const list = await request(app).get('/api/potluck').set(as(alice.id));
  const entryId = list.body.lists.find((l: { id: string }) => l.id === listId).entries[0].id;

  const foreignEdit = await request(app)
    .patch(`/api/potluck/${listId}/entries/${entryId}`)
    .set(as(alice.id))
    .send({ description: 'Pudding' });
  assert.equal(foreignEdit.status, 403);
  const foreignDelete = await request(app).delete(`/api/potluck/${listId}/entries/${entryId}`).set(as(alice.id));
  assert.equal(foreignDelete.status, 403);

  const edit = await request(app)
    .patch(`/api/potluck/${listId}/entries/${entryId}`)
    .set(as(bob.id))
    .send({ category: 'Snacks', servings: null, tags: [] });
  assert.equal(edit.status, 200);
  const edited = edit.body.entries[0];
  assert.equal(edited.category, 'Snacks');
  assert.equal(edited.description, 'Tiramisu');
  assert.equal(edited.servings, null);
  assert.deepEqual(edited.tags, []);

  const adminDelete = await request(app).delete(`/api/potluck/${listId}/entries/${entryId}`);
  assert.equal(adminDelete.status, 200);
  assert.deepEqual(adminDelete.body.entries, []);
});

test('PATCH /api/potluck/:id keeps categories that still hold entries', async () => {
  await request(app)
    .post(`/api/potluck/${listId}/entries`)
    .set(as(bob.id))
    .send({ category: 'Getränke', description: 'Sekt' });

  const foreign = await request(app).patch(`/api/potluck/${listId}`).set(as(bob.id)).send({ title: 'Meins' });
  assert.equal(foreign.status, 403);

  const dropUsed = await request(app)
    .patch(`/api/potluck/${listId}`)
    .set(as(alice.id))
    .send({ categories: ['Hauptgericht', 'Dessert'] });
  assert.equal(dropUsed.status, 409);
  assert.match(dropUsed.body.error, /Getränke/);

  const update = await request(app)
    .patch(`/api/potluck/${listId}`)
    .set(as(alice.id))
    .send({ title: 'Silvester', notes: null, startsAt: null, categories: ['Getränke', 'Dessert'] });
  assert.equal(update.status, 200);
  assert.equal(update.body.title, 'Silvester');
  assert.equal(update.body.notes, null);
  assert.equal(update.body.startsAt, null);
  assert.deepEqual(update.body.categories, ['Getränke', 'Dessert']);
  assert.equal(update.body.entries.length, 1);
});

test('removing a category and adding an entry to it in parallel never orphans the entry', async () => {
  for (let round = 0; round < 5; round++) {
    const created = await request(app)
      .post('/api/potluck')
      .set(as(alice.id))
      .send({ title: `Race ${round}`, categories: ['Dessert', 'Salat'] });
    const id = created.body.id;
    const [patch, add] = await Promise.all([
      request(app).patch(`/api/potluck/${id}`).set(as(alice.id)).send({ categories: ['Dessert'] }),
      request(app).post(`/api/potluck/${id}/entries`).set(as(bob.id)).send({ category: 'Salat', description: 'Nudelsalat' }),
    ]);
    // Exactly one of the two requests wins; the loser gets a clean 409.
    const outcome = `${patch.status}/${add.status}`;
    assert.ok(outcome === '200/409' || outcome === '409/201', outcome);
    const row = db.prepare('SELECT categories FROM potluck_lists WHERE id = ?').get(id) as { categories: string };
    const entries = db.prepare('SELECT category FROM potluck_entries WHERE list_id = ?').all(id) as Array<{ category: string }>;
    const categories = JSON.parse(row.categories) as string[];
    for (const entry of entries) assert.ok(categories.includes(entry.category));
  }
});

test('short links lead to the event and entry they were copied for, or to the area once it is gone', async () => {
  const headers = as(alice.id);
  const list = (await request(app).post('/api/potluck').set(headers).send({ title: 'Teilen' })).body;
  const order = (await request(app).post('/api/food-orders').set(headers).send({ playerId: alice.id, title: 'Teilen' })).body;
  const created = (
    await request(app).post('/api/checklist/tasks').set(headers).send({ playerId: alice.id, title: 'Teilen' })
  ).body;
  const task = created.tasks?.[0] ?? created;
  const eventId = (db.prepare('SELECT event_id AS eventId FROM potluck_lists WHERE id = ?').get(list.id) as { eventId: string }).eventId;
  const location = async (path: string) => {
    const res = await request(app).get(path);
    assert.equal(res.status, 302, path);
    return res.headers.location;
  };

  assert.equal(await location(`/m/${list.id}`), `/?eventId=${eventId}#foodOrders/potluck/${list.id}`);
  assert.equal(await location(`/b/${order.id}`), `/?eventId=${eventId}#foodOrders/${order.id}`);
  assert.equal(await location(`/t/${task.id}`), `/?eventId=${eventId}#checklist/${task.id}`);

  // A withdrawn To-Do keeps its row, but counts as gone.
  db.prepare("UPDATE checklist_tasks SET status = 'cancelled' WHERE id = ?").run(task.id);
  assert.equal(await location(`/t/${task.id}`), '/#checklist');
  assert.equal(await location('/m/unbekannt'), '/#foodOrders');
  assert.equal(await location('/b/unbekannt'), '/#foodOrders');
});

test('DELETE /api/potluck/:id is reserved for the creator or an admin and takes the entries along', async () => {
  const foreign = await request(app).delete(`/api/potluck/${listId}`).set(as(bob.id));
  assert.equal(foreign.status, 403);
  const res = await request(app).delete(`/api/potluck/${listId}`).set(as(alice.id));
  assert.equal(res.status, 204);
  assert.equal(db.prepare('SELECT 1 FROM potluck_entries WHERE list_id = ?').get(listId), undefined);
  const gone = await request(app).patch(`/api/potluck/${listId}`).set(as(alice.id)).send({ title: 'x' });
  assert.equal(gone.status, 404);
});
