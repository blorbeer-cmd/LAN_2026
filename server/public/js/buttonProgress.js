// Visible feedback for a button that waits for the server: a spinner while the
// request runs, a short confirmation, or an invitation to try again. The toast
// stays the announced result (live region); this only shows the state where the
// user is already looking. The button is disabled while it waits and confirms.
import { icon } from './icons.js';

// A LAN answer usually arrives faster than this; showing the spinner at once
// would only flicker.
const PENDING_DELAY_MS = 150;
const DONE_MS = 900;
const FAIL_MS = 2000;
// Upper bound for keeping live re-renders away from a waiting button, so a
// hanging request never freezes the view behind it.
const HOLD_PENDING_MS = 1000;

const active = new WeakMap();
let hold = null;
let queuedRender = null;
let queueTimer = null;

export function startButtonProgress(button, { pending = 'Sendet', done = 'Gespeichert' } = {}) {
  active.get(button)?.reset();
  const original = [...button.childNodes];
  let timer = null;

  const show = (state, label, mark) => {
    // The original label keeps its place invisibly, so the button never gets
    // narrower than it was.
    const box = document.createElement('span');
    box.className = 'btn-progress';
    const sizer = document.createElement('span');
    sizer.className = 'btn-progress-sizer';
    sizer.setAttribute('aria-hidden', 'true');
    sizer.append(...original.map((node) => node.cloneNode(true)));
    const text = document.createElement('span');
    text.className = 'btn-progress-label';
    text.innerHTML = mark;
    text.append(label);
    box.append(sizer, text);
    button.replaceChildren(box);
    button.dataset.progress = state;
  };
  const restoreLabel = () => {
    clearTimeout(timer);
    active.delete(button);
    if (hold?.button === button) hold = null;
    button.replaceChildren(...original);
    delete button.dataset.progress;
    button.removeAttribute('aria-busy');
  };
  const reset = () => {
    restoreLabel();
    button.disabled = false;
  };

  active.set(button, { reset });
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  hold = { button, until: performance.now() + HOLD_PENDING_MS };
  timer = setTimeout(() => show('pending', pending, '<span class="btn-progress-ring" aria-hidden="true"></span>'), PENDING_DELAY_MS);

  return {
    done() {
      clearTimeout(timer);
      button.removeAttribute('aria-busy');
      show('done', done, icon('check'));
      hold = { button, until: performance.now() + DONE_MS };
      timer = setTimeout(reset, DONE_MS);
    },
    fail() {
      reset();
      // The button is usable again from here on, so the form may lock it itself
      // (e.g. invalid input); the end of the retry label must not undo that.
      active.set(button, { reset: restoreLabel });
      show('fail', 'Nochmal', '');
      hold = { button, until: performance.now() + FAIL_MS };
      timer = setTimeout(restoreLabel, FAIL_MS);
    },
    reset,
  };
}

// A view re-render replaces the button. While one inside `container` waits or
// confirms, the newest render is postponed briefly instead of cutting the
// feedback off; any further input releases it (releaseRenderHold). Returns true when `render` was postponed.
// An `immediate` render (navigation) is never postponed and drops a queued one,
// which would otherwise rebuild the next view and lose fresh input there.
export function deferRenderForProgress(container, render, { immediate = false } = {}) {
  if (immediate || !hold || performance.now() >= hold.until || !container.contains(hold.button)) {
    clearTimeout(queueTimer);
    queueTimer = null;
    queuedRender = null;
    return false;
  }
  queuedRender = render;
  queueTimer ??= setTimeout(() => {
    const next = queuedRender;
    queueTimer = null;
    queuedRender = null;
    next?.();
  }, Math.max(0, hold.until - performance.now()));
  return true;
}

// Someone who already goes on working must not wait for the confirmation.
export function releaseRenderHold() {
  hold = null;
}
