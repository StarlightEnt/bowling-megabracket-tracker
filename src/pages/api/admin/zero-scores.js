import { query } from "../../../utils/db.js";
import { requireAdmin } from "../../../utils/adminAuth.js";
import { computeBracketResults } from "../../../utils/bracketResults.js";

/**
 * Records a zero for bowlers who did not bowl a game, then recalculates that round.
 * A score that already exists is never overwritten.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!(await requireAdmin(req, res))) return;

  const gameNumber = Number(req.body?.game_number);
  const ids = req.body?.bowler_ids;

  if (!Number.isInteger(gameNumber) || gameNumber < 1 || gameNumber > 6) {
    return res.status(400).json({ error: "game_number must be 1–6" });
  }
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => Number.isInteger(id) && id > 0)) {
    return res.status(400).json({ error: "bowler_ids required" });
  }

  // Recalculating an earlier round would leave later rounds out of step
  const { rows: later } = await query(
    "SELECT 1 FROM matchup_results WHERE game_number > $1 LIMIT 1",
    [gameNumber]
  );
  if (later.length > 0) {
    return res.status(400).json({
      error: `A later game has already been imported, so Game ${gameNumber} cannot be changed here.`,
    });
  }

  const { rows: added } = await query(
    `INSERT INTO game_scores (bowler_id, game_number, raw_score, imported_by)
     SELECT id, $1, 0, 'zero entered by admin' FROM bowlers WHERE id = ANY($2::int[])
     ON CONFLICT (bowler_id, game_number) DO NOTHING
     RETURNING bowler_id`,
    [gameNumber, ids]
  );

  const missing = await computeBracketResults(gameNumber);
  return res.status(200).json({ saved: added.length, missing, gameNumber });
}
