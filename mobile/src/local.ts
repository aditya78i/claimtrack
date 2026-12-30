import { openDatabaseSync } from 'expo-sqlite';
import * as fs from 'expo-file-system/legacy';
import type { Draft, Entry } from './queue';
const db = openDatabaseSync('claimtrack.db');
db.execSync(
  'CREATE TABLE IF NOT EXISTS drafts (owner TEXT, id TEXT, body TEXT, PRIMARY KEY(owner,id))',
);
export function list(owner: string): Entry[] {
  return db
    .getAllSync<{ body: string }>(
      'SELECT body FROM drafts WHERE owner=? ORDER BY rowid DESC',
      owner,
    )
    .map((row) => JSON.parse(row.body));
}
export function put(owner: string, draft: Draft, queued: boolean) {
  db.runSync(
    'INSERT OR REPLACE INTO drafts VALUES (?,?,?)',
    owner,
    draft.draft_id,
    JSON.stringify({ draft, queued }),
  );
}
export function remove(owner: string, d: Draft) {
  db.runSync('DELETE FROM drafts WHERE owner=? AND id=?', owner, d.draft_id);
  if (d.file) deletePhoto(d.file);
}
export function deletePhoto(file: string) {
  fs.deleteAsync(uri(file), { idempotent: true }).catch(() => {});
}
export const uri = (name: string) => fs.documentDirectory + name;
export async function persist(image: string, id: string) {
  const file = id + '.jpg';
  await fs.copyAsync({ from: image, to: uri(file) });
  return file;
}
