import { query } from "../../../../utils/db.js";
import { requireAdmin } from "../../../../utils/adminAuth.js";
import { DEFAULT_ENTRY_FEE, HOLD_MINUTES, isToken } from "../../../../utils/slots.js";

/** Everything a kiosk needs to draw its screen. Polled every few seconds. */
export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  if (!(await requireAdmin(req, res))) return;

  const holder = isToken(req.query.holder) ? req.query.holder : "";

  // A tablet that is still checking in keeps its holds
  await query(
    `UPDATE slot_holds SET expires_at = NOW() + make_interval(mins => $2)
      WHERE holder = $1 AND expires_at >= NOW()`,
    [holder, HOLD_MINUTES]
  );

  const [brackets, entries, holds, sales, fee] = await Promise.all([
    query(
      `SELECT id, name, bracket_type FROM brackets
        WHERE status = 'setup' ORDER BY bracket_type, LENGTH(name), name`
    ),
    query(
      `SELECT e.bracket_id, e.position, e.bowler_id FROM entries e
         JOIN brackets b ON b.id = e.bracket_id WHERE b.status = 'setup'`
    ),
    query(
      "SELECT bracket_id, position, bowler_id, holder FROM slot_holds WHERE expires_at >= NOW()"
    ),
    query(
      `SELECT id, bowler_name, slot_count, total, lines, created_at, voided_at
         FROM sales ORDER BY id DESC LIMIT 15`
    ),
    query("SELECT value FROM settings WHERE key = 'entry_fee'"),
  ]);

  const amount = Number(fee.rows[0]?.value);

  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    fee: fee.rows[0]?.value && amount >= 0 ? amount : DEFAULT_ENTRY_FEE,
    brackets: brackets.rows,
    entries: entries.rows,
    holds: holds.rows.map(({ holder: owner, ...hold }) => ({ ...hold, mine: owner === holder })),
    sales: sales.rows,
  });
}
