import formidable from "formidable";
import fs from "fs";
import { parse } from "csv-parse/sync";
import { query } from "../../../utils/db.js";
import { requireAdmin } from "../../../utils/adminAuth.js";
import {
  validateColumns,
  pivotRowsByBowler,
  matchBowlers,
} from "../../../utils/importScoresCsv.js";
import { computeBracketResults } from "../../../utils/bracketResults.js";
import { suggestMatches } from "../../../utils/nameMatch.js";

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!(await requireAdmin(req, res))) return;

  const form = formidable({ maxFileSize: 5 * 1024 * 1024 });
  const [fields, files] = await form.parse(req);
  const file = files.file?.[0];
  const gameNumber = parseInt(fields.game_number?.[0], 10);

  if (!file) return res.status(400).json({ error: "No file uploaded" });
  if (isNaN(gameNumber) || gameNumber < 1 || gameNumber > 6) {
    return res.status(400).json({ error: "game_number must be 1–6" });
  }

  const content = fs.readFileSync(file.filepath, "utf8");
  let rows;
  try {
    rows = parse(content, { columns: true, skip_empty_lines: true, trim: true });
  } catch (err) {
    return res.status(400).json({ error: `CSV parse error: ${err.message}` });
  }

  const headers = Object.keys(rows[0] || {});
  const validation = validateColumns(headers);
  if (!validation.valid) {
    return res.status(400).json({
      error: `Missing required columns: ${validation.missing.join(", ")}`,
    });
  }

  // Pivot rows by bowler
  const bowlerMap = pivotRowsByBowler(rows);

  // Fetch all bowlers from DB
  const { rows: dbBowlers } = await query(
    "SELECT id, name FROM bowlers ORDER BY name"
  );

  // Spellings an admin confirmed on an earlier import
  const { rows: aliasRows } = await query("SELECT alias_key, bowler_id FROM name_aliases");
  const aliases = new Map(aliasRows.map((a) => [a.alias_key, a.bowler_id]));

  const { matched, unmatched } = matchBowlers(bowlerMap, dbBowlers, gameNumber, aliases);

  // Save scores (upsert — later import wins)
  let saved = 0;
  for (const m of matched) {
    await query(
      `INSERT INTO game_scores (bowler_id, game_number, raw_score)
       VALUES ($1, $2, $3)
       ON CONFLICT (bowler_id, game_number) DO UPDATE SET raw_score = $3, imported_at = NOW()`,
      [m.bowlerId, gameNumber, m.rawScore]
    );
    saved++;
  }

  // Log the import
  await query(
    `INSERT INTO import_log (game_number, filename, rows_total, rows_matched, rows_skipped)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      gameNumber,
      file.originalFilename || "unknown",
      rows.length,
      matched.length,
      unmatched.length,
    ]
  );

  // Recompute bracket results for this game
  const missing = await computeBracketResults(gameNumber);

  // For names that did not match, suggest the closest roster names. A bowler who
  // is still missing a score is the likeliest owner, so those rank first. Nothing
  // is applied until an admin confirms it (match-name.js).
  const stillMissing = new Set(missing.map((m) => m.id));
  const matchedIds = new Set(matched.map((m) => m.bowlerId));
  const open = dbBowlers.filter((b) => !matchedIds.has(b.id));
  const withSuggestions = unmatched.map((u) => ({
    ...u,
    suggestions: suggestMatches(u.name, open, { preferred: stillMissing }),
  }));

  return res.status(200).json({
    saved,
    unmatched: withSuggestions,
    missing,
    gameNumber,
  });
}
