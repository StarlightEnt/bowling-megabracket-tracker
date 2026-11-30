import { query } from "./db.js";

/**
 * After saving raw scores, compute bracket progression for all active brackets.
 * For each bracket, resolve matchups for the given game number and store winners.
 * Returns the bowlers still alive in this round who have no score for the game.
 */
export async function computeBracketResults(gameNumber) {
  // Get all active brackets
  const { rows: brackets } = await query(
    "SELECT * FROM brackets WHERE status = 'active'"
  );

  const missing = new Map(); // bowler id -> { name, brackets }

  for (const bracket of brackets) {
    // Get all entries for this bracket with their effective score for this game
    const { rows: entries } = await query(
      `SELECT e.id, e.position, e.bowler_id, e.quadrant,
              b.name AS bowler_name,
              b.handicap,
              gs.raw_score,
              CASE
                WHEN gs.raw_score = 0 THEN 0 -- did not bowl: no handicap
                WHEN br.bracket_type = 'handicap' THEN gs.raw_score + b.handicap
                ELSE gs.raw_score
              END AS effective_score
       FROM entries e
       JOIN bowlers b ON b.id = e.bowler_id
       JOIN brackets br ON br.id = e.bracket_id
       LEFT JOIN game_scores gs ON gs.bowler_id = e.bowler_id AND gs.game_number = $1
       WHERE e.bracket_id = $2`,
      [gameNumber, bracket.id]
    );

    // Build map of position -> effective score
    const scoreByPosition = {};
    for (const e of entries) {
      if (e.effective_score !== null) {
        scoreByPosition[e.position] = e.effective_score;
      }
    }

    // Determine which entries are still alive (won all prior rounds)
    // For game 1: everyone is alive
    // For game N: only winners of game N-1 matchups
    let alivePositions;
    if (gameNumber === 1) {
      alivePositions = new Set(entries.map((e) => e.position));
    } else {
      const { rows: priorWinners } = await query(
        `SELECT unnest(COALESCE(winner_positions, ARRAY[winner_position])) AS winner_position
         FROM matchup_results
         WHERE bracket_id = $1 AND game_number = $2 AND winner_position IS NOT NULL`,
        [bracket.id, gameNumber - 1]
      );
      alivePositions = new Set(priorWinners.map((r) => r.winner_position));
    }

    // Replace this round's results, so a corrected re-import leaves no stale winners
    await query(
      "DELETE FROM matchup_results WHERE bracket_id = $1 AND game_number = $2",
      [bracket.id, gameNumber]
    );

    // Filter to alive entries only
    const aliveEntries = entries.filter((e) => alivePositions.has(e.position));
    if (aliveEntries.length === 0) continue;

    for (const e of aliveEntries) {
      if (e.effective_score !== null) continue;
      if (!missing.has(e.bowler_id)) {
        missing.set(e.bowler_id, { id: e.bowler_id, name: e.bowler_name, brackets: [] });
      }
      const { brackets: names } = missing.get(e.bowler_id);
      if (!names.includes(bracket.name)) names.push(bracket.name);
    }

    // Build matchups for this round
    const groupSize = Math.pow(2, gameNumber);
    const sorted = [...aliveEntries].sort((a, b) => a.position - b.position);

    // Group positions into their bracket slots
    // Each slot covers a range based on the initial position pairing tree
    const matchupGroups = [];
    for (let slotStart = 1; slotStart <= 64; slotStart += groupSize) {
      const slotEnd = slotStart + groupSize - 1;
      const group = sorted.filter(
        (e) => e.position >= slotStart && e.position <= slotEnd
      );
      if (group.length > 0) matchupGroups.push({ slotStart, slotEnd, group });
    }

    // Resolve each matchup and store
    for (const { slotStart, slotEnd, group } of matchupGroups) {
      const positionsKey = group.map((e) => e.position).sort((a,b)=>a-b).join(",");

      // All tied top scorers advance and compete individually in the next round
      const withScores = group
        .map((e) => ({ position: e.position, score: scoreByPosition[e.position] ?? null }))
        .filter((e) => e.score !== null);

      const maxScore = Math.max(...withScores.map((e) => e.score));
      const winners = withScores.filter((e) => e.score === maxScore).map((e) => e.position);

      await query(
        `INSERT INTO matchup_results
           (bracket_id, game_number, positions, winner_position, winner_positions, calculated_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          bracket.id,
          gameNumber,
          positionsKey,
          winners[0] ?? null,
          winners.length > 0 ? winners : null,
          winners.length > 0 ? new Date() : null,
        ]
      );
    }

    // Advance bracket current_game if all matchups are resolved
    await query(
      `UPDATE brackets SET current_game = $1 WHERE id = $2`,
      [gameNumber, bracket.id]
    );
  }

  return [...missing.values()].sort((a, b) => a.name.localeCompare(b.name));
}
