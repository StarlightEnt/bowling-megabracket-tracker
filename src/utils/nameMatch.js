/**
 * Name matching for score imports.
 *
 * nameKey() makes the safe differences disappear (capitals, accents, punctuation,
 * extra spaces, "Smith, John" vs "John Smith"); those names match automatically.
 * suggestMatches() ranks the roster for names that still do not match, so an
 * admin can confirm the right one. It never decides on its own.
 */

// Nicknames and short forms, mapped to one standard first name. Ambiguous ones
// (Pat, Alex, Terry) are left out on purpose.
const NICKNAMES = {
  bob: "robert", rob: "robert", bobby: "robert", robbie: "robert", robby: "robert",
  bill: "william", will: "william", billy: "william", willie: "william",
  mike: "michael", mikey: "michael", mick: "michael",
  jim: "james", jimmy: "james", jamie: "james",
  joe: "joseph", joey: "joseph",
  tom: "thomas", tommy: "thomas",
  dave: "david", davey: "david",
  dan: "daniel", danny: "daniel",
  steve: "steven", stevie: "steven", stephen: "steven",
  chris: "christopher", matt: "matthew", tony: "anthony", nick: "nicholas",
  rick: "richard", ricky: "richard", rich: "richard", richie: "richard", dick: "richard",
  ed: "edward", eddie: "edward", andy: "andrew", drew: "andrew",
  ben: "benjamin", benny: "benjamin", sam: "samuel", sammy: "samuel",
  jeff: "jeffrey", geoff: "jeffrey", greg: "gregory", ken: "kenneth", kenny: "kenneth",
  larry: "lawrence", pete: "peter", phil: "philip",
  liz: "elizabeth", beth: "elizabeth", betty: "elizabeth", lizzy: "elizabeth", libby: "elizabeth",
  kate: "katherine", katie: "katherine", kathy: "katherine", catherine: "katherine", cathy: "katherine",
  jen: "jennifer", jenny: "jennifer", sue: "susan", susie: "susan",
  debbie: "deborah", deb: "deborah", barb: "barbara", cindy: "cynthia", becky: "rebecca",
  jon: "john", johnny: "john", jack: "john", hank: "henry", harry: "henry",
  charlie: "charles", chuck: "charles", fred: "frederick", freddie: "frederick",
  doug: "douglas", don: "donald", ron: "ronald", ronnie: "ronald", tim: "timothy",
  ray: "raymond", walt: "walter", gene: "eugene", josh: "joshua", zach: "zachary",
  nate: "nathan", jake: "jacob", russ: "russell", vince: "vincent", lou: "louis",
  art: "arthur", stan: "stanley", wes: "wesley",
};

const words = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")        // accents
    .toLowerCase()
    .replace(/['’`.]/g, "")                  // O'Brien -> obrien, J. -> j
    .replace(/[^a-z0-9,]+/g, " ")           // hyphens and other marks become spaces
    .trim();

/** Words in "first ... last" order, so "Smith, John" and "John Smith" agree. */
function tokens(name) {
  const text = words(name);
  if (text.includes(",")) {
    const [last, ...rest] = text.split(",");
    return `${rest.join(" ")} ${last}`.split(/\s+/).filter(Boolean);
  }
  return text.split(/\s+/).filter(Boolean);
}

/** Identifies a name apart from capitals, accents, punctuation and word order around a comma. */
export const nameKey = (name) => tokens(name).join(" ");

const distance = (a, b) => {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
};

const similar = (a, b) =>
  a === b ? 1 : a && b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0;

const standard = (list) => (list.length ? [NICKNAMES[list[0]] || list[0], ...list.slice(1)] : list);

/** 0 to 1: how likely two names are the same person. */
export function nameSimilarity(a, b) {
  const x = standard(tokens(a));
  const y = standard(tokens(b));
  if (!x.length || !y.length) return 0;

  // All words, in any order, so "Smith John" still scores well
  let best = similar([...x].sort().join(" "), [...y].sort().join(" "));

  if (x.length > 1 && y.length > 1) {
    const [xFirst, xLast] = [x[0], x[x.length - 1]];
    const [yFirst, yLast] = [y[0], y[y.length - 1]];
    const last = similar(xLast, yLast);
    const first = similar(xFirst, yFirst);
    // Middle names left out: "John Q Smith" against "John Smith"
    best = Math.max(best, (first + last) / 2 - (first < 1 || last < 1 ? 0.02 : 0));
    // Same last name and a similar first name
    if (last === 1 && first >= 0.6) best = Math.max(best, 0.8 + 0.1 * first);
    // An initial: "J Smith" against "John Smith"
    const initial = xFirst.length === 1 ? [xFirst, yFirst] : yFirst.length === 1 ? [yFirst, xFirst] : null;
    if (initial && initial[1].startsWith(initial[0]) && last >= 0.85) best = Math.max(best, 0.85);
  }
  return best;
}

export const confidence = (score) => (score >= 0.92 ? "very likely" : score >= 0.8 ? "likely" : "possible");

/**
 * The roster bowlers closest to `name`, best first (at most `limit`).
 * `candidates` are { id, name }; ids in `preferred` win ties, since a bowler who
 * is still missing a score is the most likely owner of an unmatched one.
 */
export function suggestMatches(name, candidates, { preferred = new Set(), limit = 3, minimum = 0.72 } = {}) {
  return candidates
    .map((c) => ({ id: c.id, name: c.name, score: nameSimilarity(name, c.name), missing: preferred.has(c.id) }))
    .filter((c) => c.score >= minimum)
    .sort((a, b) => b.score - a.score || Number(b.missing) - Number(a.missing) || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((c) => ({ ...c, score: Math.round(c.score * 100) / 100, confidence: confidence(c.score) }));
}
