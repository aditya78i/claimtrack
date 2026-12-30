export type Draft = {
  draft_id: string;
  merchant: string;
  amount: string;
  spent_on: string;
  category: string;
  note: string;
  file: string;
};
export type Entry = { draft: Draft; queued: boolean };
export function payload(d: Draft) {
  const { file, amount, ...fields } = d;
  if (!file || !fields.merchant.trim())
    throw Error('Add a receipt and merchant first.');
  if (
    !/^\d{1,7}(\.\d{1,2})?$/.test(amount) ||
    Number(amount) <= 0 ||
    Number(amount) > 1000000
  )
    throw Error('Check the amount in rupees.');
  const date = new Date(fields.spent_on + 'T00:00:00Z');
  if (
    !Number.isFinite(+date) ||
    date.toISOString().slice(0, 10) !== fields.spent_on ||
    +date > Date.now() + 86400000
  )
    throw Error('Use a valid date in YYYY-MM-DD format.');
  return { ...fields, amount_paise: Math.round(Number(amount) * 100) };
}
// Persist first. Remove a queue entry only after the API acknowledges its stable ID.
export async function drain(
  entries: Entry[],
  send: (d: Draft) => Promise<void>,
  ack: (d: Draft) => Promise<void>,
) {
  const errors: string[] = [];
  for (const { draft, queued } of entries) {
    if (!queued) continue;
    try {
      await send(draft);
      await ack(draft);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return errors;
}
