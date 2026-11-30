import { query } from "./db.js";

/** All tournament settings as { key: value }. Server only. */
export async function getSettings() {
  const { rows } = await query("SELECT key, value FROM settings ORDER BY key");
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}
