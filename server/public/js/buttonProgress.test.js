import assert from 'node:assert/strict';
import test from 'node:test';
import { deferRenderForProgress, releaseRenderHold, startButtonProgress } from './buttonProgress.js';

function stubElement() {
  return { dataset: {}, childNodes: [], append() {}, replaceChildren() {}, setAttribute() {}, removeAttribute() {} };
}

test('a live render waits for the confirmation, but navigation drops it for good', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.document = { createElement: stubElement };
  t.after(() => { delete globalThis.document; });
  const renders = [];
  const save = () => {
    const button = stubElement();
    startButtonProgress(button).done();
    const view = { contains: (element) => element === button };
    assert.equal(deferRenderForProgress(view, () => renders.push('live')), true);
    return view;
  };

  save();
  t.mock.timers.tick(1000);
  assert.deepEqual(renders, ['live'], 'staying in the view renders once after the confirmation');

  const view = save();
  // The tap on the navigation releases the hold before the view changes.
  releaseRenderHold();
  assert.equal(deferRenderForProgress(view, () => renders.push('target'), { immediate: true }), false);
  t.mock.timers.tick(1000);
  assert.deepEqual(renders, ['live'], 'the queued render never reaches the next view');
});

test('the end of the retry label keeps a lock the form has set meanwhile', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.document = { createElement: stubElement };
  t.after(() => { delete globalThis.document; });
  const button = stubElement();
  startButtonProgress(button).fail();
  assert.equal(button.disabled, false, 'a failed request can be retried at once');
  assert.equal(button.dataset.progress, 'fail');

  button.disabled = true;
  t.mock.timers.tick(2000);
  assert.equal(button.dataset.progress, undefined);
  assert.equal(button.disabled, true);
});
