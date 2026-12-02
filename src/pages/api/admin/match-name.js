import { query } from "../../../utils/db.js";
import { requireAdmin } from "../../../utils/adminAuth.js";
import { computeBracketResults } from "../../../utils/bracketResults.js";
import { nameKey } from "../../../utils/nameMatch.js";

/**
 * An admin confirms that a name in the score file is a roster bowler. The score
 * is saved for that bowler, the spelling is remembered for later imports, and
 * the round is recalculated.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const { game_number, name, score, bowler_id } = req.body || {};
  const gameNumber = Number(game_number);
  const rawScore = Number(score);
  const key = typeof name === "string" ? nameKey(name) : "";

  if (!Number.isInteger(gameNumber) || gameNumber < 1 || gameNumber > 6) {
    return res.status(400).json({ error: "game_number must be 1–6" });
  }
  if (!key || name.length > 200) return res.status(400).json({ error: "name required" });
  if (!Number.isInteger(rawScore) || rawScore < 0 || rawScore > 300) {
    return res.status(400).json({ error: "score must be 0–300" });
  }
  if (!Number.isInteger(bowler_id) || bowler_id < 1) {
    return res.status(400).json({ error: "bowler_id required" });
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

  const { rows: bowlers } = await query("SELECT id, name FROM bowlers WHERE id = $1", [bowler_id]);
  if (!bowlers[0]) return res.status(404).json({ error: "That bowler is not on the roster." });

  const { rows: existing } = await query(
    "SELECT raw_score FROM game_scores WHERE bowler_id = $1 AND game_number = $2",
    [bowler_id, gameNumber]
  );
  if (existing[0]) {
    return res.status(409).json({
      error: `${bowlers[0].name} already has a Game ${gameNumber} score of ${existing[0].raw_score}.`,
    });
  }

  await query(
    `INSERT INTO game_scores (bowler_id, game_number, raw_score, imported_by)
     VALUES ($1, $2, $3, 'matched by admin')`,
    [bowler_id, gameNumber, rawScore]
  );
  await query(
    `INSERT INTO name_aliases (alias_key, alias_name, bowler_id, created_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (alias_key) DO UPDATE SET bowler_id = $3, alias_name = $2, created_by = $4`,
    [key, name.trim(), bowler_id, admin.email || admin.method]
  );

  const missing = await computeBracketResults(gameNumber);
  return res.status(200).json({ saved: 1, bowler: bowlers[0], missing, gameNumber });
}
