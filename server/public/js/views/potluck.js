// "Mitbringen" section of the Essen view: Mitbring-Listen for a buffet or a
// barbecue. Someone opens a list ("Silvester-Buffet"), everyone enters what
// they bring under one of its categories, with an optional number of servings
// and diet hints. The list is grouped by category with a count each, so a gap
// ("noch kein Salat") is visible at a glance.
//
// The section keeps its own cache. The Essen view renders it and forwards its
// own invalidate/refresh calls, because the server signals list changes with
// the same foodOrders:changed refresh event.

import { api } from '../api.js';
import { startButtonProgress } from '../buttonProgress.js';
import { escapeHtml, avatarHtml, formatDateTime } from '../format.js';
import { openModal, confirmDialog } from '../modal.js';
import { showToast } from '../toast.js';
import { emptyStateHtml } from '../emptyState.js';
import { icon } from '../icons.js';
import { actionMenuHtml } from '../actionMenu.js';
import { shareLinkButtonHtml } from '../shareLink.js';
import { currentPlayerHasAdminRole } from '../adminAccess.js';
import { dateTimeFieldHtml, wireDateTimeField } from '../dateTimeField.js';
import {
  POTLUCK_DEFAULT_CATEGORIES,
  POTLUCK_TAG_LABELS,
  groupPotluckEntries,
  parseCategoryLines,
} from '../potluckModel.js';

let cache = null;
let loading = false;
// Set when no list could be loaded at all; the section then offers
// "Erneut laden" instead of an endless "Lädt…".
let loadError = false;
// Bumped by every invalidation, so a response that belongs to an older event
// or workspace is dropped instead of overwriting the current one.
let generation = 0;

// Called by invalidateFoodOrders(), which the lifecycle layer owns for the
// whole Essen view, so the section never needs its own lifecycle entry.
export function clearPotluckCache() {
  cache = null;
  loading = false;
  loadError = false;
  generation += 1;
}

// At most one GET runs at a time: two overlapping requests could resolve out
// of order and let the older answer overwrite the newer one. A caller that
// arrives meanwhile asks for one more round after the running one.
let inFlight = null;
let refetchPending = false;

async function fetchOnce() {
  const requestGeneration = generation;
  const response = await api.potluck.list();
  // An answer for the event the reader already left is dropped.
  if (requestGeneration !== generation) return false;
  cache = response.lists ?? [];
  loadError = false;
  return true;
}

function fetchLists() {
  if (inFlight) {
    refetchPending = true;
    return inFlight;
  }
  inFlight = (async () => {
    let applied = false;
    let lastError = null;
    try {
      do {
        refetchPending = false;
        // Caught per round, not around the loop: a failed GET (for an event
        // the reader already left) must not swallow the round another caller
        // asked for meanwhile, or the new event would stay at "Lädt…".
        try {
          applied = (await fetchOnce()) || applied;
          lastError = null;
        } catch (err) {
          lastError = err;
        }
      } while (refetchPending);
      // The last round decides: an earlier success may be older than the
      // change that asked for the last round, so its failure still counts.
      if (lastError) throw Object.assign(lastError, { applied });
      return applied;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

async function load(ctx) {
  loading = true;
  try {
    if (await fetchLists()) ctx.rerender();
  } catch (err) {
    if (err.applied) ctx.rerender();
    showLoadError(ctx);
  } finally {
    loading = false;
  }
}

function showLoadError(ctx) {
  if (cache !== null || loadError) return;
  loadError = true;
  ctx.rerender();
}

// Silent background refetch while Essen is on screen: keeps the current
// cards until the fresh data is there instead of flashing "Lädt…".
export async function refreshPotluck(ctx) {
  try {
    if (await fetchLists()) ctx.rerender();
  } catch (err) {
    if (err.applied) ctx.rerender();
    // With cards on screen the next live update retries; a toast per
    // background refresh would only repeat a connection problem the shell
    // already shows. Without any cards the section offers "Erneut laden".
    showLoadError(ctx);
  }
}

// After a change the section reloads from the server instead of patching
// its cache with the answer: the server state is the only truth, so a late
// answer can never undo someone else's newer change or bring back a deleted
// list. A GET still running from before the change is followed by one more.
// Resolves false when the last round failed: the cards may then still show
// the state from before the change.
export async function reloadAfterPotluckChange(ctx) {
  try {
    if (await fetchLists()) ctx.rerender();
    return true;
  } catch (err) {
    if (err.applied) ctx.rerender();
    return false;
  }
}

// Saving worked, but the user must know when the cards may not show it yet,
// or a second attempt would enter the same thing twice.
async function reloadAndWarn(ctx) {
  if (!(await reloadAfterPotluckChange(ctx))) {
    showToast('Die Änderung ist gespeichert, die Ansicht ließ sich aber nicht aktualisieren.', { error: true });
  }
}

function canManage(list, myId) {
  return Boolean(myId) && (list.createdBy === myId || currentPlayerHasAdminRole());
}

function canEditEntry(entry, myId) {
  return Boolean(myId) && (entry.playerId === myId || currentPlayerHasAdminRole());
}

function listMetaHtml(list) {
  const parts = [];
  if (list.startsAt) parts.push(escapeHtml(formatDateTime(list.startsAt)));
  if (list.createdByName) parts.push(`von ${escapeHtml(list.createdByName)}`);
  const count = list.entries.length;
  if (count > 0) parts.push(count === 1 ? '1 Eintrag' : `${count} Einträge`);
  return parts.length ? `<div class="muted food-order-meta">${parts.join(' · ')}</div>` : '';
}

function entryRowHtml(list, entry, myId) {
  const player = { name: entry.playerName, color: entry.playerColor, avatar: entry.playerAvatar };
  const details = [];
  if (entry.servings) details.push(`für ${entry.servings}`);
  details.push(escapeHtml(entry.playerName));
  const tagsHtml = entry.tags.length
    ? `<span class="potluck-entry-tags">${entry.tags
        .map((tag) => `<span class="chip">${escapeHtml(POTLUCK_TAG_LABELS[tag] ?? tag)}</span>`)
        .join('')}</span>`
    : '';
  const actions = canEditEntry(entry, myId)
    ? `<span class="potluck-entry-actions">
         <button type="button" class="icon-btn" data-potluck-edit-entry="${escapeHtml(entry.id)}" data-potluck-list="${escapeHtml(list.id)}" title="Eintrag bearbeiten" aria-label="${escapeHtml(entry.description)} bearbeiten">${icon('pencil')}</button>
         <button type="button" class="icon-btn" data-potluck-remove-entry="${escapeHtml(entry.id)}" data-potluck-list="${escapeHtml(list.id)}" title="Eintrag entfernen" aria-label="${escapeHtml(entry.description)} entfernen">${icon('trash')}</button>
       </span>`
    : '';
  return `<div class="potluck-entry${entry.playerId === myId ? ' is-own' : ''}">
      ${avatarHtml(player, 24)}
      <span class="potluck-entry-main">
        <span class="potluck-entry-description">${escapeHtml(entry.description)}</span>
        <span class="muted potluck-entry-details">${details.join(' · ')}</span>
        ${tagsHtml}
      </span>
      ${actions}
    </div>`;
}

function categoryHtml(list, group, myId) {
  const headingId = `potluck-${list.id}-category-${group.index}`;
  const body = group.entries.length
    ? group.entries.map((entry) => entryRowHtml(list, entry, myId)).join('')
    : '<div class="muted potluck-category-empty">Noch nichts</div>';
  return `<section class="potluck-category" aria-labelledby="${headingId}">
      <div class="potluck-category-head">
        <h3 id="${headingId}">${escapeHtml(group.category)}</h3>
        ${group.entries.length ? `<span class="badge badge-offline" aria-label="${group.entries.length} Einträge">${group.entries.length}</span>` : ''}
      </div>
      ${body}
    </section>`;
}

function listCardHtml(list, myId) {
  const manageable = canManage(list, myId);
  // Everyone may share the list; without management rights that single entry
  // is a direct button instead of a menu.
  const menu = actionMenuHtml(
    [
      manageable && `<button type="button" class="btn btn-sm" data-potluck-edit-list="${escapeHtml(list.id)}">Bearbeiten</button>`,
      shareLinkButtonHtml('potluck', list.id, list.title),
      manageable && `<button type="button" class="btn btn-sm btn-danger" data-potluck-delete-list="${escapeHtml(list.id)}">Löschen</button>`,
    ],
    `Aktionen für ${list.title}`,
    { key: `potluck-${list.id}` },
  );
  const addButton = myId
    ? `<button type="button" class="btn btn-primary btn-sm" data-potluck-add-entry="${escapeHtml(list.id)}">Eintragen</button>`
    : '';
  const notesHtml = list.notes ? `<div class="food-order-details-note">${escapeHtml(list.notes)}</div>` : '';
  return `<article class="card stack food-order-card potluck-card" data-potluck-card="${escapeHtml(list.id)}">
      <div class="food-order-card-header">
        <strong class="food-order-card-title">${escapeHtml(list.title)}</strong>
        <span class="food-order-card-header-end">${addButton}${menu}</span>
      </div>
      ${listMetaHtml(list) || notesHtml ? `<div class="food-order-card-lead">${listMetaHtml(list)}${notesHtml}</div>` : ''}
      <div class="potluck-categories">
        ${groupPotluckEntries(list).map((group) => categoryHtml(list, group, myId)).join('')}
      </div>
    </article>`;
}

export function potluckSectionHtml(myId) {
  const body =
    cache === null
      ? loadError
        ? emptyStateHtml({
            text: 'Mitbring-Listen konnten nicht geladen werden.',
            action: { label: 'Erneut laden', id: 'potluck-retry-btn', className: 'btn btn-sm' },
          })
        : emptyStateHtml('Lädt…')
      : cache.length === 0
        ? emptyStateHtml('Noch keine Mitbring-Listen.')
        : `<div class="two-column-card-grid food-order-grid">${cache.map((list) => listCardHtml(list, myId)).join('')}</div>`;
  return `<section class="card stack grouped-page-section primary-collection-section potluck-section" aria-labelledby="potluck-title" data-potluck-section>
      <div class="grouped-page-section-title">
        <h2 id="potluck-title">Mitbringen</h2>
        <button type="button" class="btn btn-primary btn-sm" id="potluck-new-btn" ${myId ? '' : 'disabled'}>Liste anlegen</button>
      </div>
      ${body}
    </section>`;
}

function findList(listId) {
  return cache?.find((list) => list.id === listId) ?? null;
}

function openListForm(ctx, list = null) {
  const categories = list ? list.categories : POTLUCK_DEFAULT_CATEGORIES;
  let modalEl;
  const { close } = openModal(
    list ? 'Mitbring-Liste bearbeiten' : 'Neue Mitbring-Liste',
    `
      <form id="potluck-list-form" class="stack">
        <div>
          <label for="potluck-title-input" class="field-label is-required">Titel</label>
          <input type="text" id="potluck-title-input" maxlength="80" required autofocus placeholder="Silvester-Buffet" value="${escapeHtml(list?.title ?? '')}" />
        </div>
        <div>
          <label for="potluck-starts-date" class="field-label">Wann</label>
          ${dateTimeFieldHtml('potluck-starts', list?.startsAt ?? null, { clearable: true, label: 'Wann' })}
        </div>
        <div>
          <label for="potluck-notes" class="field-label">Info</label>
          <textarea id="potluck-notes" rows="2" maxlength="500" placeholder="Buffet ab 20 Uhr, Servierlöffel mitbringen">${escapeHtml(list?.notes ?? '')}</textarea>
        </div>
        <div>
          <label for="potluck-categories" class="field-label is-required">Kategorien, eine pro Zeile</label>
          <textarea id="potluck-categories" rows="6" required>${escapeHtml(categories.join('\n'))}</textarea>
        </div>
        <div class="food-order-form-footer"><button type="submit" class="btn btn-primary btn-sm">${list ? 'Speichern' : 'Liste anlegen'}</button></div>
      </form>
    `,
    {
      confirmClose: () => {
        if (!modalEl || list) return null;
        const typed = ['#potluck-title-input', '#potluck-notes'].some((sel) => modalEl.querySelector(sel).value.trim());
        return typed ? 'Die neue Mitbring-Liste mit allen eingegebenen Angaben geht verloren.' : null;
      },
      onMount: (el) => {
        modalEl = el;
        wireDateTimeField(el, 'potluck-starts');
        el.querySelector('#potluck-list-form').addEventListener('submit', async (event) => {
          event.preventDefault();
          const title = el.querySelector('#potluck-title-input').value.trim();
          if (!title) return;
          const startsRaw = el.querySelector('#potluck-starts').value;
          const startsAt = startsRaw ? new Date(startsRaw).getTime() : null;
          const notes = el.querySelector('#potluck-notes').value.trim() || null;
          const parsed = parseCategoryLines(el.querySelector('#potluck-categories').value);
          if (parsed.error) return showToast(parsed.error, { error: true });
          const progress = startButtonProgress(event.submitter ?? el.querySelector('button[type="submit"]'), { pending: 'Speichert' });
          try {
            const payload = { title, notes, startsAt, categories: parsed.categories };
            if (list) await api.potluck.update(list.id, payload);
            else await api.potluck.create(payload);
            close();
            showToast(list ? 'Liste gespeichert.' : 'Liste angelegt, alle wurden benachrichtigt.');
            void reloadAndWarn(ctx);
          } catch (err) {
            progress.fail();
            showToast(err.message, { error: true });
          }
        });
      },
    },
  );
}

function openEntryForm(ctx, list, entry = null) {
  const tagOptions = Object.entries(POTLUCK_TAG_LABELS)
    .map(
      ([key, label]) =>
        `<label class="check-row"><input type="checkbox" data-potluck-tag="${key}" ${entry?.tags.includes(key) ? 'checked' : ''} /><span>${escapeHtml(label)}</span></label>`,
    )
    .join('');
  const categoryOptions = list.categories
    .map(
      (category) =>
        `<option value="${escapeHtml(category)}" ${entry?.category === category ? 'selected' : ''}>${escapeHtml(category)}</option>`,
    )
    .join('');
  const { close } = openModal(
    entry ? 'Eintrag bearbeiten' : `Was bringst du mit?`,
    `
      <form id="potluck-entry-form" class="stack">
        <div>
          <label for="potluck-entry-description" class="field-label is-required">Was</label>
          <input type="text" id="potluck-entry-description" maxlength="120" required autofocus placeholder="Nudelsalat" value="${escapeHtml(entry?.description ?? '')}" />
        </div>
        <div>
          <label for="potluck-entry-category" class="field-label is-required">Kategorie</label>
          <select id="potluck-entry-category" required>${categoryOptions}</select>
        </div>
        <div>
          <label for="potluck-entry-servings" class="field-label">Für wie viele Personen</label>
          <input type="number" id="potluck-entry-servings" min="1" max="99" inputmode="numeric" placeholder="8" value="${entry?.servings ?? ''}" />
        </div>
        <fieldset class="potluck-tag-fieldset">
          <legend class="field-label">Hinweise</legend>
          ${tagOptions}
        </fieldset>
        <div class="food-order-form-footer"><button type="submit" class="btn btn-primary btn-sm">${entry ? 'Speichern' : 'Eintragen'}</button></div>
      </form>
    `,
    {
      onMount: (el) => {
        el.querySelector('#potluck-entry-form').addEventListener('submit', async (event) => {
          event.preventDefault();
          const description = el.querySelector('#potluck-entry-description').value.trim();
          if (!description) return;
          const category = el.querySelector('#potluck-entry-category').value;
          const servingsRaw = el.querySelector('#potluck-entry-servings').value.trim();
          const servings = servingsRaw ? Number(servingsRaw) : null;
          if (servings !== null && (!Number.isInteger(servings) || servings < 1 || servings > 99)) {
            return showToast('Personen bitte als Zahl von 1 bis 99 angeben.', { error: true });
          }
          const tags = [...el.querySelectorAll('[data-potluck-tag]:checked')].map((input) => input.dataset.potluckTag);
          const progress = startButtonProgress(event.submitter ?? el.querySelector('button[type="submit"]'), { pending: 'Speichert' });
          try {
            const payload = { category, description, servings, tags };
            if (entry) await api.potluck.updateEntry(list.id, entry.id, payload);
            else await api.potluck.addEntry(list.id, payload);
            close();
            void reloadAndWarn(ctx);
          } catch (err) {
            progress.fail();
            showToast(err.message, { error: true });
            void refreshPotluck(ctx);
          }
        });
      },
    },
  );
}

export function wirePotluckSection(container, ctx, myId) {
  if (cache === null && !loading && !loadError) void load(ctx);

  container.querySelector('#potluck-retry-btn')?.addEventListener('click', () => {
    loadError = false;
    ctx.rerender();
  });

  container.querySelector('#potluck-new-btn')?.addEventListener('click', () => {
    if (!myId) return showToast('Bitte zuerst auswählen, wer du bist.', { error: true });
    openListForm(ctx);
  });

  container.querySelectorAll('[data-potluck-add-entry]').forEach((button) => {
    button.addEventListener('click', () => {
      const list = findList(button.dataset.potluckAddEntry);
      if (list) openEntryForm(ctx, list);
    });
  });

  container.querySelectorAll('[data-potluck-edit-entry]').forEach((button) => {
    button.addEventListener('click', () => {
      const list = findList(button.dataset.potluckList);
      const entry = list?.entries.find((candidate) => candidate.id === button.dataset.potluckEditEntry);
      if (list && entry) openEntryForm(ctx, list, entry);
    });
  });

  container.querySelectorAll('[data-potluck-remove-entry]').forEach((button) => {
    button.addEventListener('click', async () => {
      const list = findList(button.dataset.potluckList);
      const entry = list?.entries.find((candidate) => candidate.id === button.dataset.potluckRemoveEntry);
      if (!list || !entry) return;
      const confirmed = await confirmDialog('Lässt sich nicht rückgängig machen.', {
        title: `${entry.description} entfernen?`,
        confirmText: 'Entfernen',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await api.potluck.removeEntry(list.id, entry.id);
        void reloadAndWarn(ctx);
      } catch (err) {
        showToast(err.message, { error: true });
        void refreshPotluck(ctx);
      }
    });
  });

  container.querySelectorAll('[data-potluck-edit-list]').forEach((button) => {
    button.addEventListener('click', () => {
      const list = findList(button.dataset.potluckEditList);
      if (list) openListForm(ctx, list);
    });
  });

  container.querySelectorAll('[data-potluck-delete-list]').forEach((button) => {
    button.addEventListener('click', async () => {
      const list = findList(button.dataset.potluckDeleteList);
      if (!list) return;
      const confirmed = await confirmDialog('Alle Einträge der Liste gehen dabei verloren.', {
        title: `${list.title} löschen?`,
        confirmText: 'Löschen',
        danger: true,
      });
      if (!confirmed) return;
      try {
        await api.potluck.remove(list.id);
        showToast('Liste gelöscht.');
        void reloadAndWarn(ctx);
      } catch (err) {
        showToast(err.message, { error: true });
        void refreshPotluck(ctx);
      }
    });
  });
}
