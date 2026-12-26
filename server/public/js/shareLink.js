// "Link teilen"/"Link kopieren" for one entry. The short paths are resolved by
// the server when the link is opened (src/routes/shareLinks.ts), so they stay
// short and always lead to the right event.
//
// The installed web app has no address bar, so phones get the system share
// sheet (WhatsApp, Nachrichten, ...). Everything else, including a phone on a
// plain HTTP address where browsers offer no share sheet, copies the link.

import { copyText } from './clipboard.js';
import { escapeHtml } from './format.js';
import { showToast } from './toast.js';

const SHARE_PATHS = { poll: '/u/', task: '/t/', potluck: '/m/', order: '/b/' };

export function usesShareSheet({ navigatorRef = globalThis.navigator, matchMediaRef = globalThis.matchMedia } = {}) {
  return typeof navigatorRef?.share === 'function' && Boolean(matchMediaRef?.('(pointer: coarse)').matches);
}

export function shareLinkButtonHtml(type, id, title) {
  return `<button type="button" class="btn btn-sm" data-share-link="${escapeHtml(id)}" data-share-type="${escapeHtml(type)}" data-share-title="${escapeHtml(title)}">${usesShareSheet() ? 'Link teilen' : 'Link kopieren'}</button>`;
}

export async function shareLink(type, id, title, { env = {}, copy = copyText, notify = showToast, origin = globalThis.location?.origin } = {}) {
  const url = `${origin}${SHARE_PATHS[type]}${encodeURIComponent(id)}`;
  if (usesShareSheet(env)) {
    try {
      await (env.navigatorRef ?? globalThis.navigator).share({ title, url });
      return;
    } catch (error) {
      // Closing the share sheet is a decision, not a failure.
      if (error?.name === 'AbortError') return;
    }
  }
  try {
    await copy(url);
    notify('Link kopiert.');
  } catch {
    notify(`Kopieren hat nicht geklappt. Link: ${url}`, { error: true, duration: 8000 });
  }
}

export function wireShareLinks(container) {
  container.querySelectorAll('[data-share-link]').forEach((button) => button.addEventListener('click', () => {
    const { shareType, shareLink: id, shareTitle } = button.dataset;
    void shareLink(shareType, id, shareTitle);
  }));
}
