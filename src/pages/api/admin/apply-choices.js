import { query } from "../../../utils/db.js";
import { requireAdmin } from "../../../utils/adminAuth.js";
import { computeBracketResults } from "../../../utils/bracketResults.js";
import { nameKey } from "../../../utils/nameMatch.js";
import { SlotError, sendError, transaction } from "../../../utils/slots.js";

const isId = (v) => Number.isInteger(v) && v > 0;

/**
 * Applies an admin's choices after a score import, all or nothing:
 *   matches: names in the file confirmed as roster bowlers (score saved, spelling remembered)
 *   zeros:   bowlers who did not bowl (a zero is saved)
 * Then recalculates the round once.
 */
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const { game_number, matches = [], zeros = [] } = req.body || {};
  const gameNumber = Number(game_number);

  if (!Number.isInteger(gameNumber) || gameNumber < 1 || gameNumber > 6) {
    return res.status(400).json({ error: "game_number must be 1–6" });
  }
  if (!Array.isArray(matches) || !Array.isArray(zeros) || matches.length + zeros.length === 0 || matches.length > 300 || zeros.length > 300) {
    return res.status(400).json({ error: "matches or zeros required" });
  }
  const cleanMatches = [];
  for (const m of matches) {
    const key = typeof m?.name === "string" ? nameKey(m.name) : "";
    const score = Number(m?.score);
    if (!key || m.name.length > 200) return res.status(400).json({ error: "Each match needs a name." });
    if (!Number.isInteger(score) || score < 0 || score > 300) {
      return res.status(400).json({ error: `${m.name}: score must be 0–300` });
    }
    if (!isId(m.bowler_id)) return res.status(400).json({ error: `${m.name}: bowler required` });
    cleanMatches.push({ key, name: m.name.trim(), score, bowlerId: m.bowler_id });
  }
  if (!zeros.every(isId)) return res.status(400).json({ error: "zeros must be bowler ids" });

  // One score per bowler, and one choice per name
  const ids = [...cleanMatches.map((m) => m.bowlerId), ...zeros];
  if (new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: "A bowler was chosen more than once. Each bowler can have only one score." });
  }
  if (new Set(cleanMatches.map((m) => m.key)).size !== cleanMatches.length) {
    return res.status(400).json({ error: "The same name was matched twice." });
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

  try {
    const summary = await transaction(async (client) => {
      const { rows: bowlers } = await client.query(
        "SELECT id, name FROM bowlers WHERE id = ANY($1::int[]) FOR UPDATE",
        [ids]
      );
      if (bowlers.length !== ids.length) throw new SlotError("A chosen bowler is no longer on the roster.", 404);
      const names = new Map(bowlers.map((b) => [b.id, b.name]));

      const { rows: existing } = await client.query(
        "SELECT bowler_id, raw_score FROM game_scores WHERE game_number = $1 AND bowler_id = ANY($2::int[])",
        [gameNumber, cleanMatches.map((m) => m.bowlerId)]
      );
      if (existing[0]) {
        throw new SlotError(
          `${names.get(existing[0].bowler_id)} already has a Game ${gameNumber} score of ${existing[0].raw_score}. Nothing was changed.`
        );
      }

      for (const m of cleanMatches) {
        await client.query(
          `INSERT INTO game_scores (bowler_id, game_number, raw_score, imported_by)
           VALUES ($1, $2, $3, 'matched by admin')`,
          [m.bowlerId, gameNumber, m.score]
        );
        await client.query(
          `INSERT INTO name_aliases (alias_key, alias_name, bowler_id, created_by)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (alias_key) DO UPDATE SET bowler_id = $3, alias_name = $2, created_by = $4`,
          [m.key, m.name, m.bowlerId, admin.email || admin.method]
        );
      }

      let zeroed = 0;
      if (zeros.length) {
        // A score that already exists is never overwritten
        const { rows } = await client.query(
          `INSERT INTO game_scores (bowler_id, game_number, raw_score, imported_by)
           SELECT id, $1, 0, 'zero entered by admin' FROM bowlers WHERE id = ANY($2::int[])
           ON CONFLICT (bowler_id, game_number) DO NOTHING
           RETURNING bowler_id`,
          [gameNumber, zeros]
        );
        zeroed = rows.length;
      }
      return { matched: cleanMatches.length, zeroed };
    });

    const missing = await computeBracketResults(gameNumber);
    return res.status(200).json({ ...summary, missing, gameNumber });
  } catch (err) {
    return sendError(res, err);
  }
}
