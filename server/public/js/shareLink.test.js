import test from 'node:test';
import assert from 'node:assert/strict';

import { shareLink } from './shareLink.js';

function setup({ coarse = true, share } = {}) {
  const copied = [];
  const notices = [];
  return {
    copied,
    notices,
    options: {
      origin: 'https://respawn.test',
      env: { navigatorRef: { share }, matchMediaRef: () => ({ matches: coarse }) },
      copy: async (value) => { copied.push(value); },
      notify: (message) => { notices.push(message); },
    },
  };
}

test('phones hand the short link to the share sheet and closing it stays silent', async () => {
  const shared = [];
  const phone = setup({ share: async (data) => { shared.push(data); } });
  await shareLink('potluck', 'liste-1', 'Buffet', phone.options);
  assert.deepEqual(shared, [{ title: 'Buffet', url: 'https://respawn.test/m/liste-1' }]);
  assert.deepEqual(phone.copied, []);

  const dismissed = setup({ share: async () => { throw Object.assign(new Error('closed'), { name: 'AbortError' }); } });
  await shareLink('task', 'todo-1', 'Kabel', dismissed.options);
  assert.deepEqual([dismissed.copied, dismissed.notices], [[], []]);
});

test('without a usable share sheet the link is copied', async () => {
  const broken = setup({ share: async () => { throw new Error('unsupported'); } });
  const laptop = setup({ coarse: false, share: async () => assert.fail('laptops copy') });
  const plainHttpPhone = setup({ share: undefined });
  for (const device of [broken, laptop, plainHttpPhone]) {
    await shareLink('task', 'todo-1', 'Kabel', device.options);
    assert.deepEqual(device.copied, ['https://respawn.test/t/todo-1']);
    assert.deepEqual(device.notices, ['Link kopiert.']);
  }
});
