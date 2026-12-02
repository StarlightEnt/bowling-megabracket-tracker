import { query } from "../../../utils/db.js";
import { requireAdmin } from "../../../utils/adminAuth.js";

/** Remembered score-import name matches: list them, remove one, or forget them all. */
export default async function handler(req, res) {
  if (!["GET", "DELETE"].includes(req.method)) return res.status(405).json({ error: "Method not allowed" });
  if (!(await requireAdmin(req, res))) return;

  if (req.method === "GET") {
    const { rows } = await query(
      `SELECT a.alias_key, a.alias_name, a.bowler_id, b.name AS bowler_name, a.created_at
         FROM name_aliases a JOIN bowlers b ON b.id = a.bowler_id
        ORDER BY a.alias_name`
    );
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ matches: rows });
  }

  if (req.query.all === "1") {
    const { rows } = await query("DELETE FROM name_aliases RETURNING alias_key");
    return res.status(200).json({ removed: rows.length });
  }
  const key = typeof req.query.key === "string" ? req.query.key : "";
  if (!key) return res.status(400).json({ error: "key or all=1 required" });
  const { rows } = await query("DELETE FROM name_aliases WHERE alias_key = $1 RETURNING alias_key", [key]);
  return res.status(rows.length ? 200 : 404).json(rows.length ? { removed: 1 } : { error: "That match was not found." });
}
