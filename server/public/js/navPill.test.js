import assert from 'node:assert/strict';
import test from 'node:test';
import { syncNavPill } from './navPill.js';

function stubNav(entries) {
  const attributes = new Set();
  const properties = {};
  return {
    attributes,
    properties,
    querySelectorAll: () => entries.map(({ hidden = false, active = false }) => ({ hidden, classList: { contains: () => active } })),
    toggleAttribute: (name, on) => (on ? attributes.add(name) : attributes.delete(name)),
    style: { setProperty: (name, value) => { properties[name] = value; } },
  };
}

test('nav pill counts only visible entries and fades out without an active one', () => {
  const nav = stubNav([{}, { hidden: true }, { active: true }, {}]);
  syncNavPill(nav);
  assert.deepEqual(nav.properties, { '--nav-slot-count': '3', '--nav-slot-active': '1' });
  assert.ok(nav.attributes.has('data-has-active'));

  const idle = stubNav([{}, {}]);
  syncNavPill(idle);
  assert.deepEqual(idle.properties, {});
  assert.ok(!idle.attributes.has('data-has-active'));
});
