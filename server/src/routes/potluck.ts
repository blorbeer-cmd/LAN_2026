// Mitbring-Listen ("Silvester-Buffet — wer bringt was mit?"): someone opens a
// list for an occasion, everyone enters what they bring under one of the
// list's categories, with an optional number of servings and diet hints. The
// overview is grouped by category, so gaps ("nur ein Salat, fünf Desserts")
// are visible at a glance. There is no ordering, price or lock step here —
// that is what Sammelbestellungen (foodOrders.ts) are for.
//
// Both share the "Essen" area: this router sits behind the same `food` event
// feature and signals changes with the same foodOrders:changed refresh event,
// which already reaches exactly the clients that render that area.
//
// The check-then-write race to watch: the creator removes a category while
// somebody else is adding an entry to it. better-sqlite3 runs each handler
// synchronously, so the category check and the write of one request can never
// interleave with another request; removing a category that still holds an
// entry is refused with 409, and an entry for a category that no longer
// exists is refused with 409 as well (see api.potluck.test.ts).

import { Router, type Request, type Response } from 'express';
import { nanoid } from 'nanoid';
import { db } from '../db';
import { broadcast, Events } from '../realtime';
import { requireGroupEventAccess, resolveRequestGroupEventScope, resolveRequestGroupEventStorageId } from '../groupEventScope';
import { isIntInRange, isNonEmptyString } from '../validation';
import { requireUser } from '../sessions';

export const potluckRouter = Router();

potluckRouter.use((req, res, next) => {
  const scope = resolveRequestGroupEventScope(req, undefined);
  if (!scope.ok) return res.status(scope.status).json({ error: scope.error });
  if (!requireGroupEventAccess(req, res, scope.eventId)) return;
  res.locals.storageEventId = resolveRequestGroupEventStorageId(req);
  next();
});

const MAX_TITLE_LENGTH = 80;
const MAX_NOTES_LENGTH = 500;
const MAX_DESCRIPTION_LENGTH = 120;
const MAX_CATEGORY_LENGTH = 30;
const MAX_CATEGORIES = 12;
const MAX_SERVINGS = 99;
const MAX_ENTRIES_PER_LIST = 200;
const MIN_STARTS_AT = Date.UTC(2000, 0, 1);
const MAX_STARTS_AT = Date.UTC(2100, 0, 1);

export const DEFAULT_POTLUCK_CATEGORIES = [
  'Hauptgericht',
  'Salat & Beilage',
  'Dessert',
  'Snacks',
  'Getränke',
  'Sonstiges',
] as const;

// Stable keys for the diet hints; the frontend owns the German labels.
export const POTLUCK_TAGS = ['vegetarian', 'vegan', 'gluten_free', 'lactose_free', 'nuts', 'alcohol'] as const;
type PotluckTag = (typeof POTLUCK_TAGS)[number];

interface ListRow {
  id: string;
  event_id: string;
  group_id: string;
  title: string;
  notes: string | null;
  starts_at: number | null;
  categories: string;
  created_by: string | null;
  created_at: number;
  updated_at: number;
}

interface EntryRow {
  id: string;
  list_id: string;
  player_id: string;
  category: string;
  description: string;
  servings: number | null;
  tags: string;
}

function parseCategories(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

function parseTags(raw: string): PotluckTag[] {
  return raw
    .split(',')
    .filter((value): value is PotluckTag => (POTLUCK_TAGS as readonly string[]).includes(value));
}

// Categories arrive as an array of names. Names are trimmed, must be unique
// regardless of case and keep the order the creator gave them.
function normalizeCategories(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_CATEGORIES) return null;
  const result: string[] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    if (!isNonEmptyString(candidate, MAX_CATEGORY_LENGTH)) return null;
    const name = candidate.trim();
    const key = name.toLocaleLowerCase('de-DE');
    if (seen.has(key)) return null;
    seen.add(key);
    result.push(name);
  }
  return result;
}

function normalizeTags(value: unknown): PotluckTag[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > POTLUCK_TAGS.length) return null;
  const unique = new Set<PotluckTag>();
  for (const tag of value) {
    if (typeof tag !== 'string' || !(POTLUCK_TAGS as readonly string[]).includes(tag)) return null;
    unique.add(tag as PotluckTag);
  }
  // Store in catalogue order so the same selection always reads the same.
  return POTLUCK_TAGS.filter((tag) => unique.has(tag));
}

function isValidStartsAt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_STARTS_AT && value <= MAX_STARTS_AT;
}

function isValidNotes(value: unknown): boolean {
  return value === null || isNonEmptyString(value, MAX_NOTES_LENGTH);
}

function isValidServings(value: unknown): boolean {
  return value === null || isIntInRange(value, 1, MAX_SERVINGS);
}

// Counts one change to a list or its entries. Runs in the same transaction
// as the change itself, so the answer's revision always matches its content.
function bumpRevision(listId: string): void {
  db.prepare('UPDATE potluck_lists SET revision = revision + 1, updated_at = ? WHERE id = ?').run(Date.now(), listId);
}

function serializeList(row: ListRow) {
  const revision =
    (db.prepare('SELECT revision FROM potluck_lists WHERE id = ?').get(row.id) as { revision: number } | undefined)?.revision ?? 1;
  const entries = (
    db
      .prepare(
        `SELECT e.id, e.player_id AS playerId, p.name AS playerName, p.color AS playerColor, p.avatar AS playerAvatar,
                e.category, e.description, e.servings, e.tags, e.created_at AS createdAt
         FROM potluck_entries e
         JOIN players p ON p.id = e.player_id
         WHERE e.list_id = ? ORDER BY e.created_at, e.id`,
      )
      .all(row.id) as Array<{ tags: string } & Record<string, unknown>>
  ).map((entry) => ({ ...entry, tags: parseTags(entry.tags) }));
  const creator = row.created_by
    ? (db.prepare('SELECT name FROM players WHERE id = ?').get(row.created_by) as { name: string } | undefined)
    : undefined;
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    startsAt: row.starts_at,
    categories: parseCategories(row.categories),
    createdBy: row.created_by,
    createdByName: creator?.name ?? null,
    createdAt: row.created_at,
    revision,
    entries,
  };
}

function getList(id: string, groupId: string, eventId: string | null): ListRow | undefined {
  if (!eventId) return undefined;
  return db
    .prepare(
      `SELECT pl.*, e.group_id
       FROM potluck_lists pl JOIN events e ON e.id = pl.event_id
       WHERE pl.id = ? AND e.group_id = ? AND pl.event_id = ?`,
    )
    .get(id, groupId, eventId) as ListRow | undefined;
}

function loadList(req: Request, res: Response): ListRow | null {
  const list = getList(req.params.id, req.group!.id, res.locals.storageEventId as string | null);
  if (!list) {
    res.status(404).json({ error: 'Mitbring-Liste nicht gefunden.' });
    return null;
  }
  return list;
}

function canManageList(req: Request, list: ListRow): boolean {
  return Boolean(req.player && (list.created_by === req.player.id || req.player.is_admin));
}

// `kind: 'potluck'` lets the client show this toast in Essen as well: unlike
// an order update, a new list is news even for someone already on that page.
function broadcastListChange(list: Pick<ListRow, 'group_id' | 'event_id'>, notify?: { message: string; excludePlayerId: string }): void {
  const payload = notify ? { notify: { ...notify, kind: 'potluck' } } : null;
  broadcast(Events.foodOrdersChanged, payload, { groupId: list.group_id, eventId: list.event_id });
}

// GET /api/potluck - the current event's lists, newest first.
potluckRouter.get('/', (req, res) => {
  const eventId = res.locals.storageEventId as string | null;
  if (!eventId) return res.json({ lists: [], categories: DEFAULT_POTLUCK_CATEGORIES, tags: POTLUCK_TAGS });
  const rows = db
    .prepare(
      `SELECT pl.*, e.group_id
       FROM potluck_lists pl JOIN events e ON e.id = pl.event_id
       WHERE pl.event_id = ? AND e.group_id = ?
       ORDER BY pl.created_at DESC, pl.id`,
    )
    .all(eventId, req.group!.id) as ListRow[];
  res.json({ lists: rows.map(serializeList), categories: DEFAULT_POTLUCK_CATEGORIES, tags: POTLUCK_TAGS });
});

// POST /api/potluck - body: { title, notes?, startsAt?, categories? }.
// Without categories the list starts with the default set.
potluckRouter.post('/', requireUser, (req, res) => {
  const { title, notes, startsAt, categories } = req.body ?? {};
  if (!isNonEmptyString(title, MAX_TITLE_LENGTH)) {
    return res.status(400).json({ error: `Titel ist erforderlich (1-${MAX_TITLE_LENGTH} Zeichen).` });
  }
  if (notes !== undefined && !isValidNotes(notes)) {
    return res.status(400).json({ error: `Infos dürfen höchstens ${MAX_NOTES_LENGTH} Zeichen lang sein.` });
  }
  if (startsAt !== undefined && startsAt !== null && !isValidStartsAt(startsAt)) {
    return res.status(400).json({ error: 'Der Zeitpunkt ist ungültig.' });
  }
  const normalizedCategories = categories === undefined ? [...DEFAULT_POTLUCK_CATEGORIES] : normalizeCategories(categories);
  if (!normalizedCategories) {
    return res.status(400).json({
      error: `Bitte 1 bis ${MAX_CATEGORIES} verschiedene Kategorien mit je höchstens ${MAX_CATEGORY_LENGTH} Zeichen angeben.`,
    });
  }
  const eventId = res.locals.storageEventId as string | null;
  if (!eventId) return res.status(409).json({ error: 'Für diese Community läuft derzeit kein Event.' });

  const now = Date.now();
  const row: ListRow = {
    id: nanoid(),
    event_id: eventId,
    group_id: req.group!.id,
    title: title.trim(),
    notes: typeof notes === 'string' ? notes.trim() : null,
    starts_at: startsAt ?? null,
    categories: JSON.stringify(normalizedCategories),
    created_by: req.player!.id,
    created_at: now,
    updated_at: now,
  };
  db.prepare(
    `INSERT INTO potluck_lists (id, event_id, title, notes, starts_at, categories, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(row.id, row.event_id, row.title, row.notes, row.starts_at, row.categories, row.created_by, row.created_at, row.updated_at);

  broadcastListChange(row, {
    message: `Neue Mitbring-Liste: ${row.title} – trag ein, was du mitbringst!`,
    excludePlayerId: req.player!.id,
  });
  res.status(201).json(serializeList(row));
});

// PATCH /api/potluck/:id - body: { title?, notes?, startsAt?, categories? }.
// Creator or admin only. Omitted fields stay, null clears notes/startsAt. A
// category that still holds entries cannot be removed or renamed away.
potluckRouter.patch('/:id', requireUser, (req, res) => {
  const list = loadList(req, res);
  if (!list) return;
  if (!canManageList(req, list)) {
    return res.status(403).json({ error: 'Nur wer die Liste angelegt hat oder ein Admin kann sie bearbeiten.' });
  }
  const { title, notes, startsAt, categories } = req.body ?? {};
  if (title !== undefined && !isNonEmptyString(title, MAX_TITLE_LENGTH)) {
    return res.status(400).json({ error: `Titel ist erforderlich (1-${MAX_TITLE_LENGTH} Zeichen).` });
  }
  if (notes !== undefined && !isValidNotes(notes)) {
    return res.status(400).json({ error: `Infos dürfen höchstens ${MAX_NOTES_LENGTH} Zeichen lang sein.` });
  }
  if (startsAt !== undefined && startsAt !== null && !isValidStartsAt(startsAt)) {
    return res.status(400).json({ error: 'Der Zeitpunkt ist ungültig.' });
  }
  const nextCategories = categories === undefined ? parseCategories(list.categories) : normalizeCategories(categories);
  if (!nextCategories) {
    return res.status(400).json({
      error: `Bitte 1 bis ${MAX_CATEGORIES} verschiedene Kategorien mit je höchstens ${MAX_CATEGORY_LENGTH} Zeichen angeben.`,
    });
  }

  const result = db.transaction(() => {
    const used = (
      db.prepare('SELECT DISTINCT category FROM potluck_entries WHERE list_id = ?').all(list.id) as Array<{ category: string }>
    ).map((row) => row.category);
    const missing = used.filter((category) => !nextCategories.includes(category));
    if (missing.length > 0) return { missing };
    db.prepare(
      `UPDATE potluck_lists SET title = ?, notes = ?, starts_at = ?, categories = ?, updated_at = ?, revision = revision + 1
       WHERE id = ?`,
    ).run(
      title !== undefined ? title.trim() : list.title,
      notes !== undefined ? (notes === null ? null : notes.trim()) : list.notes,
      startsAt !== undefined ? startsAt : list.starts_at,
      JSON.stringify(nextCategories),
      Date.now(),
      list.id,
    );
    return { missing: [] as string[] };
  })();
  if (result.missing.length > 0) {
    return res.status(409).json({
      error: `Die Kategorie „${result.missing[0]}“ enthält noch Einträge und kann nicht entfernt werden.`,
    });
  }

  const updated = getList(list.id, list.group_id, list.event_id)!;
  broadcastListChange(updated);
  res.json(serializeList(updated));
});

// DELETE /api/potluck/:id - creator or admin; takes every entry along.
potluckRouter.delete('/:id', requireUser, (req, res) => {
  const list = loadList(req, res);
  if (!list) return;
  if (!canManageList(req, list)) {
    return res.status(403).json({ error: 'Nur wer die Liste angelegt hat oder ein Admin kann sie löschen.' });
  }
  db.prepare('DELETE FROM potluck_lists WHERE id = ?').run(list.id);
  broadcastListChange(list);
  res.status(204).end();
});

interface EntryInput {
  category?: unknown;
  description?: unknown;
  servings?: unknown;
  tags?: unknown;
}

// Validates an entry body. On create every field is checked; on update only
// the fields that were sent.
function validateEntryInput(
  body: EntryInput,
  categories: string[],
  partial: boolean,
): { ok: true; tags: PotluckTag[] | undefined } | { ok: false; status: number; error: string } {
  if ((!partial || body.description !== undefined) && !isNonEmptyString(body.description, MAX_DESCRIPTION_LENGTH)) {
    return { ok: false, status: 400, error: `Was bringst du mit? (1-${MAX_DESCRIPTION_LENGTH} Zeichen)` };
  }
  if ((!partial || body.category !== undefined) && typeof body.category !== 'string') {
    return { ok: false, status: 400, error: 'Bitte eine Kategorie wählen.' };
  }
  // A category that is not (or no longer) part of the list is a conflict
  // with the list's current state rather than a malformed request: the
  // creator may just have changed the categories.
  if (typeof body.category === 'string' && !categories.includes(body.category)) {
    return { ok: false, status: 409, error: 'Diese Kategorie gibt es in der Liste nicht mehr.' };
  }
  if (body.servings !== undefined && !isValidServings(body.servings)) {
    return { ok: false, status: 400, error: `Personen bitte als Zahl von 1 bis ${MAX_SERVINGS} angeben.` };
  }
  const tags = body.tags === undefined ? undefined : normalizeTags(body.tags);
  if (tags === null) return { ok: false, status: 400, error: 'Unbekannter Hinweis.' };
  return { ok: true, tags };
}

// POST /api/potluck/:id/entries - body: { category, description, servings?, tags? }.
potluckRouter.post('/:id/entries', requireUser, (req, res) => {
  const list = loadList(req, res);
  if (!list) return;
  const body = (req.body ?? {}) as EntryInput;
  const validation = validateEntryInput(body, parseCategories(list.categories), false);
  if (!validation.ok) return res.status(validation.status).json({ error: validation.error });
  const inserted = db.transaction(() => {
    const count = (db.prepare('SELECT COUNT(*) AS count FROM potluck_entries WHERE list_id = ?').get(list.id) as { count: number }).count;
    if (count >= MAX_ENTRIES_PER_LIST) return false;
    const now = Date.now();
    db.prepare(
      `INSERT INTO potluck_entries (id, list_id, player_id, category, description, servings, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      nanoid(),
      list.id,
      req.player!.id,
      body.category as string,
      (body.description as string).trim(),
      (body.servings as number | null | undefined) ?? null,
      (validation.tags ?? []).join(','),
      now,
      now,
    );
    bumpRevision(list.id);
    return true;
  })();
  if (!inserted) return res.status(409).json({ error: 'Diese Liste ist voll.' });
  broadcastListChange(list);
  res.status(201).json(serializeList(list));
});

function loadOwnEntry(req: Request, res: Response, list: ListRow): EntryRow | null {
  const entry = db
    .prepare('SELECT * FROM potluck_entries WHERE id = ? AND list_id = ?')
    .get(req.params.entryId, list.id) as EntryRow | undefined;
  if (!entry) {
    res.status(404).json({ error: 'Eintrag nicht gefunden.' });
    return null;
  }
  if (entry.player_id !== req.player!.id && !req.player!.is_admin) {
    res.status(403).json({ error: 'Du kannst nur deine eigenen Einträge ändern.' });
    return null;
  }
  return entry;
}

// PATCH /api/potluck/:id/entries/:entryId - own entry (or admin).
potluckRouter.patch('/:id/entries/:entryId', requireUser, (req, res) => {
  const list = loadList(req, res);
  if (!list) return;
  const entry = loadOwnEntry(req, res, list);
  if (!entry) return;
  const body = (req.body ?? {}) as EntryInput;
  const validation = validateEntryInput(body, parseCategories(list.categories), true);
  if (!validation.ok) return res.status(validation.status).json({ error: validation.error });
  db.transaction(() => {
    db.prepare(
      `UPDATE potluck_entries SET category = ?, description = ?, servings = ?, tags = ?, updated_at = ? WHERE id = ?`,
    ).run(
      typeof body.category === 'string' ? body.category : entry.category,
      typeof body.description === 'string' ? body.description.trim() : entry.description,
      body.servings !== undefined ? (body.servings as number | null) : entry.servings,
      validation.tags !== undefined ? validation.tags.join(',') : entry.tags,
      Date.now(),
      entry.id,
    );
    bumpRevision(list.id);
  })();
  broadcastListChange(list);
  res.json(serializeList(list));
});

// DELETE /api/potluck/:id/entries/:entryId - own entry (or admin).
potluckRouter.delete('/:id/entries/:entryId', requireUser, (req, res) => {
  const list = loadList(req, res);
  if (!list) return;
  const entry = loadOwnEntry(req, res, list);
  if (!entry) return;
  db.transaction(() => {
    db.prepare('DELETE FROM potluck_entries WHERE id = ?').run(entry.id);
    bumpRevision(list.id);
  })();
  broadcastListChange(list);
  res.json(serializeList(list));
});
