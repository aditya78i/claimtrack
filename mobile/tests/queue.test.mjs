import test from 'node:test';
import assert from 'node:assert/strict';
import { drain, payload } from '../src/queue.ts';
const d = {
  draft_id: 'fixed',
  merchant: 'Cafe',
  amount: '201.10',
  spent_on: '2026-01-02',
  note: '',
  category: 'Meals',
  file: 'x',
};
test('integer paise and input checks', () => {
  assert.equal(payload(d).amount_paise, 20110);
  for (const amount of ['-0.1', '1.234', '0', 'Infinity'])
    assert.throws(() => payload({ ...d, amount }));
  assert.throws(() => payload({ ...d, spent_on: '2026-02-30' }));
});
test('network failure preserves original id and drafts are never sent', async () => {
  const items = [
    { draft: d, queued: true },
    { draft: { ...d, draft_id: 'unsent' }, queued: false },
  ];
  const attempts = [],
    removed = [];
  const send = async (draft) => {
    attempts.push(payload(draft).draft_id);
    if (attempts.length === 1) throw Error('offline');
  };
  const ack = async (draft) => {
    removed.push(draft.draft_id);
  };
  assert.deepEqual(await drain(items, send, ack), ['offline']);
  assert.deepEqual(removed, []);
  assert.deepEqual(await drain(items, send, ack), []);
  assert.deepEqual(attempts, ['fixed', 'fixed']);
  assert.deepEqual(removed, ['fixed']);
});
