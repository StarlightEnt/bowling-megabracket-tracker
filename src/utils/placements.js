/**
 * Works out who finished in each prize place.
 *
 * Bowlers who tie occupy consecutive places and split the combined prize money
 * for those places equally. A place is decided only once fewer bowlers than
 * that place number are still alive.
 */
export function computePlacements({ aliveAfter, getScore, prizes, totalGames = 6 }) {
  const amountFor = new Map(prizes.map((p) => [p.place, Number(p.amount)]));
  const placements = {}; // first place number of a group -> group
  const sharedWith = {}; // later place numbers in a group -> first place number

  const scoreOf = (position, game) => getScore(position, game)?.total ?? 0;

  const award = (first, positions) => {
    const places = positions.map((_, i) => first + i);
    const pool = places.reduce((sum, place) => sum + (amountFor.get(place) || 0), 0);
    placements[first] = {
      positions,
      places,
      amountEach: Math.floor((pool * 100) / positions.length + 1e-6) / 100,
    };
    for (const place of places.slice(1)) sharedWith[place] = first;
  };

  // Rank a set of bowlers by one game's score and hand out places, grouping ties
  const rank = (positions, game, firstPlace) => {
    const sorted = [...positions].sort((a, b) => scoreOf(b, game) - scoreOf(a, game) || a - b);
    let i = 0;
    while (i < sorted.length) {
      const tied = sorted.filter((p) => scoreOf(p, game) === scoreOf(sorted[i], game));
      award(firstPlace + i, tied);
      i += tied.length;
    }
  };

  for (let game = totalGames; game >= 1; game--) {
    const before = aliveAfter[game - 1];
    const after = aliveAfter[game];
    if (!before || !after) continue;

    const eliminated = [...before].filter((p) => !after.has(p));
    if (game === totalGames) {
      // Final: winners first (more than one if tied), then the rest by final-game score
      award(1, [...after].sort((a, b) => a - b));
      rank(eliminated, game, after.size + 1);
    } else if (eliminated.length > 0) {
      rank(eliminated, game, after.size + 1);
    }
  }

  return { placements, sharedWith };
}
