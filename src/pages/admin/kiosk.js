import { useCallback, useEffect, useRef, useState } from "react";
import Layout from "../../components/Layout/Layout";
import { adminPageProps } from "../../utils/adminAuth.js";
import styles from "../../styles/Kiosk.module.scss";

const REFRESH_MS = 3000;
const SAVE_KEY = "kiosk-sale";
const QUADRANTS = [1, 2, 3, 4];

const quadrantOf = (position) => Math.ceil(position / 16);
const numbersIn = (quadrant) => Array.from({ length: 16 }, (_, i) => (quadrant - 1) * 16 + i + 1);
const money = (n) => `$${Number(n).toFixed(Number.isInteger(Number(n)) ? 0 : 2)}`;
const emptyLine = () => ({ bracket_id: null, quadrant: null, position: null });
// crypto.randomUUID needs https, so build the token from random bytes instead
const newToken = () =>
  Array.from(window.crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");

async function send(url, method, body) {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) return { error: "You have been signed out. Sign in again to continue." };
    return res.ok ? data : { error: data.error || "Something went wrong." };
  } catch {
    return { error: "No connection. Check the tablet's network and try again." };
  }
}

export default function SalesKiosk() {
  const [data, setData] = useState(null);
  const [bowlers, setBowlers] = useState([]);
  const [token, setToken] = useState("");
  const [bowler, setBowler] = useState(null);
  const [lines, setLines] = useState([]);
  const [active, setActive] = useState(0);
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const loadBowlers = useCallback(async () => {
    const d = await send("/api/admin/bowlers", "GET");
    if (!d.error) setBowlers(d.bowlers || []);
  }, []);

  // Restore a sale in progress if the tablet reloads the page
  useEffect(() => {
    let saved = null;
    try {
      saved = JSON.parse(window.sessionStorage.getItem(SAVE_KEY));
    } catch {}
    if (saved?.token && saved.bowler) {
      setToken(saved.token);
      setBowler(saved.bowler);
      setLines(saved.lines || []);
    } else {
      setToken(newToken());
    }
    loadBowlers();
  }, [loadBowlers]);

  useEffect(() => {
    if (!token) return;
    try {
      window.sessionStorage.setItem(SAVE_KEY, JSON.stringify({ token, bowler, lines }));
    } catch {}
  }, [token, bowler, lines]);

  const refresh = useCallback(async () => {
    if (!token) return;
    const d = await send(`/api/admin/kiosk/state?holder=${token}`, "GET");
    setOffline(d.error || false);
    if (!d.error) setData(d);
  }, [token]);

  // Keeps numbers sold on other tablets up to date
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // Runs one server action at a time, so quick taps cannot overlap
  const run = async (work) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } finally {
      await refresh();
      busyRef.current = false;
      setBusy(false);
    }
  };

  const release = (line) =>
    line?.position
      ? send("/api/admin/kiosk/hold", "DELETE", {
          holder: token, bracket_id: line.bracket_id, position: line.position,
        })
      : Promise.resolve();

  const startSale = (nextBowler = null) => {
    setToken(newToken());
    setBowler(nextBowler);
    setLines([]);
    setActive(0);
    setReceipt(null);
    setError("");
    loadBowlers();
  };

  const cancelSale = () => {
    if (lines.some((l) => l.position) && !window.confirm("Cancel this sale and release its numbers?")) return;
    run(async () => {
      await send("/api/admin/kiosk/hold", "DELETE", { holder: token });
      startSale();
    });
  };

  const setCount = (count) =>
    run(async () => {
      for (const line of lines.slice(count)) await release(line);
      setLines((prev) => Array.from({ length: count }, (_, i) => prev[i] || emptyLine()));
      setActive((i) => Math.max(0, Math.min(i, count - 1)));
    });

  const updateLine = (index, changes) =>
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...changes } : l)));

  const chooseBracket = (bracketId) =>
    run(async () => {
      await release(lines[active]);
      updateLine(active, { bracket_id: bracketId, quadrant: null, position: null });
    });

  const chooseQuadrant = (quadrant) =>
    run(async () => {
      await release(lines[active]);
      updateLine(active, { quadrant, position: null });
    });

  // position = a tapped number; leave it out to draw one at random
  const takeNumber = (position) =>
    run(async () => {
      const line = lines[active];
      await release(line);
      const d = await send("/api/admin/kiosk/hold", "POST", {
        holder: token, bowler_id: bowler.id, bracket_id: line.bracket_id,
        quadrant: line.quadrant, position,
      });
      if (d.error) {
        updateLine(active, { position: null });
        setError(d.error);
        return;
      }
      updateLine(active, { position: d.position });
      // A tapped number moves on; a random draw stays so the bowler can see it
      if (position) {
        const next = lines.findIndex((l, i) => i !== active && !l.position);
        if (next >= 0) setActive(next);
      }
    });

  const removeLine = (index) =>
    run(async () => {
      await release(lines[index]);
      setLines((prev) => prev.filter((_, i) => i !== index));
      setActive((i) => Math.max(0, i > index || i === lines.length - 1 ? i - 1 : i));
    });

  const confirmSale = () =>
    run(async () => {
      const d = await send("/api/admin/kiosk/sale", "POST", {
        token, bowler_id: bowler.id,
        lines: lines.map(({ bracket_id, position }) => ({ bracket_id, position })),
      });
      if (d.error) return setError(d.error);
      setReceipt(d.sale);
      setLines([]);
      // A used token would only return this same sale again
      setToken(newToken());
    });

  const voidSale = (sale) => {
    if (!window.confirm(`Void ${sale.bowler_name}'s sale of ${sale.slot_count} slot(s), ${money(sale.total)}? Their numbers become open again.`)) return;
    run(async () => {
      const d = await send(`/api/admin/kiosk/sale?id=${sale.id}`, "DELETE");
      if (d.error) setError(d.error);
    });
  };

  // ── What is open to this bowler ──────────────────────────
  const brackets = data?.brackets || [];
  const soldAt = new Map((data?.entries || []).map((e) => [`${e.bracket_id}:${e.position}`, e]));
  const heldElsewhere = (data?.holds || []).filter((h) => !h.mine);
  const taken = new Set([
    ...soldAt.keys(),
    ...heldElsewhere.map((h) => `${h.bracket_id}:${h.position}`),
  ]);
  // Quadrants already used by this bowler: sold, held elsewhere, or on another line
  const usedQuadrants = (bracketId, exceptLine) =>
    new Set(
      [
        ...(data?.entries || []),
        ...heldElsewhere,
        ...lines.filter((l, i) => i !== exceptLine && l.position),
      ]
        .filter((x) => x.bracket_id === bracketId && (x.bowler_id === undefined || x.bowler_id === bowler?.id))
        .map((x) => quadrantOf(x.position))
    );
  const openNumbers = (bracketId, quadrant) =>
    numbersIn(quadrant).filter((p) => !taken.has(`${bracketId}:${p}`));
  const openQuadrants = (bracketId, exceptLine) => {
    const used = usedQuadrants(bracketId, exceptLine);
    return QUADRANTS.filter((q) => !used.has(q) && openNumbers(bracketId, q).length > 0);
  };
  // Most slots this bowler can still buy
  const maxSlots = bowler
    ? brackets.reduce((sum, b) => sum + openQuadrants(b.id, -1).length, 0) +
      lines.filter((l) => l.position).length
    : 0;

  const fee = data?.fee ?? 0;
  const line = lines[active];
  const bracketName = (id) => brackets.find((b) => b.id === id)?.name || "—";
  const complete = lines.length > 0 && lines.every((l) => l.position);

  return (
    <Layout isAdmin>
      <div className={styles.kiosk}>
        {/* The heading is dropped during a sale so the picker fits on one screen */}
        {(!bowler || receipt) && <h1 className="page-title">Sales <span>Kiosk</span></h1>}

        {offline && <div className="alert alert-error" role="alert">{offline}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {data && brackets.length === 0 && (
          <div className="alert alert-info">
            No brackets are open for sales. Create a bracket (status “setup”) on the MegaBrackets page.
          </div>
        )}

        {receipt ? (
          <Receipt sale={receipt} onNew={() => startSale()} onMore={() => startSale(bowler)} />
        ) : !bowler ? (
          <>
            <BowlerPicker
              bowlers={bowlers}
              onPick={(b) => { setBowler(b); setError(""); }}
              onAdded={loadBowlers}
            />
            <RecentSales sales={data?.sales || []} onVoid={voidSale} busy={busy} />
          </>
        ) : (
          <>
            <div className="card">
              <div className={styles.countRow}>
                <div className={styles.bowlerName}>{bowler.name}</div>
                <span className={styles.label}>Slots</span>
                <button className={styles.stepper} aria-label="Fewer slots" disabled={busy || lines.length === 0} onClick={() => setCount(lines.length - 1)}>−</button>
                <span className={styles.count} data-testid="count">{lines.length}</span>
                <button className={styles.stepper} aria-label="More slots" disabled={busy || lines.length >= maxSlots} onClick={() => setCount(lines.length + 1)}>+</button>
                {[2, 4, 8].map((n) => (
                  <button key={n} className={`btn btn-outline ${styles.big}`} disabled={busy || n > maxSlots} onClick={() => setCount(n)}>{n}</button>
                ))}
                <span className={styles.total} data-testid="total">{money(lines.length * fee)}</span>
                <button className={`btn btn-outline ${styles.big}`} onClick={cancelSale} disabled={busy}>Cancel sale</button>
              </div>
              <div className={styles.hint} data-testid="slot-hint">
                {data && maxSlots === 0
                  ? "This bowler is already in every open bracket, so there are no slots to sell."
                  : `${money(fee)} per slot · up to ${maxSlots} open to this bowler right now`}
              </div>
            </div>

            {lines.length > 0 && (
              <div className={styles.columns}>
                <div className="card">
                  <div className="card-title">Your slots</div>
                  {lines.map((l, i) => (
                    <div key={i} className={`${styles.line} ${i === active ? styles.current : ""}`}>
                      <button className={styles.lineMain} onClick={() => setActive(i)}>
                        <span className={styles.label}>Slot {i + 1}</span>
                        {l.position ? (
                          <strong>{bracketName(l.bracket_id)} · Q{l.quadrant} · #{l.position}</strong>
                        ) : (
                          <span className={styles.hint}>
                            {l.bracket_id ? `${bracketName(l.bracket_id)}${l.quadrant ? ` · Q${l.quadrant}` : ""} · pick a number` : "Choose bracket"}
                          </span>
                        )}
                      </button>
                      <button className={styles.remove} aria-label={`Remove slot ${i + 1}`} disabled={busy} onClick={() => removeLine(i)}>✕</button>
                    </div>
                  ))}
                  <button className={`btn btn-primary ${styles.confirm}`} disabled={busy || !complete} onClick={confirmSale}>
                    {complete ? `Paid ${money(lines.length * fee)} — confirm sale` : `${lines.filter((l) => !l.position).length} slot(s) still need a number`}
                  </button>
                </div>

                {line && (
                  <div className="card">
                    <div className="card-title">Slot {active + 1}</div>

                    <div className={styles.label}>1. Bracket</div>
                    <div className={styles.choices}>
                      {brackets.map((b) => {
                        const open = openQuadrants(b.id, active).length;
                        return (
                          <button key={b.id} className={`${styles.choice} ${line.bracket_id === b.id ? styles.selected : ""}`} disabled={busy || open === 0} onClick={() => chooseBracket(b.id)}>
                            <strong>{b.name}</strong>
                            <span className={`badge badge-${b.bracket_type}`}>{b.bracket_type}</span>
                            <small>{open === 0 ? "none open to you" : `${open} quadrant${open === 1 ? "" : "s"} open`}</small>
                          </button>
                        );
                      })}
                    </div>

                    {line.bracket_id && (
                      <>
                        <div className={styles.label}>2. Quadrant</div>
                        <div className={styles.choices}>
                          {QUADRANTS.map((q) => {
                            const used = usedQuadrants(line.bracket_id, active).has(q);
                            const left = openNumbers(line.bracket_id, q).length;
                            return (
                              <button key={q} className={`${styles.choice} ${line.quadrant === q ? styles.selected : ""}`} disabled={busy || used || left === 0} onClick={() => chooseQuadrant(q)}>
                                <strong>Q{q}</strong>
                                <small>{used ? "already in" : left === 0 ? "full" : `${left} left`}</small>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {line.quadrant && (
                      <>
                        <div className={styles.label}>3. Number — tap the chip drawn, or draw at random</div>
                        <div className={styles.numbers}>
                          {numbersIn(line.quadrant).map((p) => (
                            <button key={p} data-number={p} className={`${styles.number} ${line.position === p ? styles.selected : ""}`} disabled={busy || taken.has(`${line.bracket_id}:${p}`) || line.position === p} onClick={() => takeNumber(p)}>
                              {p}
                            </button>
                          ))}
                        </div>
                        <button className={`btn btn-outline ${styles.draw}`} disabled={busy || Boolean(line.position) || openNumbers(line.bracket_id, line.quadrant).length === 0} onClick={() => takeNumber()}>
                          🎲 Draw a random number
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}

function BowlerPicker({ bowlers, onPick, onAdded }) {
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [avg, setAvg] = useState("");
  const [error, setError] = useState("");
  const term = search.trim().toLowerCase();
  const matches = bowlers.filter((b) => b.name.toLowerCase().includes(term));

  const add = async (e) => {
    e.preventDefault();
    // Adding an existing name would overwrite that bowler's average
    const latest = await send("/api/admin/bowlers", "GET");
    if (latest.error) return setError(latest.error);
    const clean = name.trim().replace(/\s+/g, " ");
    if (latest.bowlers.some((b) => b.name.trim().toLowerCase() === clean.toLowerCase())) {
      return setError(`${clean} is already on the roster. Search for the name instead.`);
    }
    const d = await send("/api/admin/bowlers", "POST", { name: clean, avg });
    if (d.error) return setError(d.error);
    await onAdded();
    onPick(d.bowler);
  };

  return (
    <div className="card">
      <div className="card-title">Who is buying?</div>
      {!adding ? (
        <>
          <input className={styles.search} type="search" placeholder="Search by name" aria-label="Search bowlers" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className={styles.bowlerList}>
            {matches.map((b) => (
              <button key={b.id} className={styles.bowlerRow} onClick={() => onPick(b)}>
                <strong>{b.name}</strong>
                <span className={styles.hint}>avg {b.avg}</span>
              </button>
            ))}
            {matches.length === 0 && <div className={styles.hint}>No bowler found.</div>}
          </div>
          <button className={`btn btn-outline ${styles.draw}`} onClick={() => { setAdding(true); setName(search); }}>
            + Add a new bowler
          </button>
        </>
      ) : (
        <form onSubmit={add}>
          <div className="form-group">
            <label>Full name</label>
            <input className={styles.search} value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Entering average</label>
            <input className={styles.search} type="number" inputMode="numeric" min="0" max="300" value={avg} onChange={(e) => setAvg(e.target.value)} required />
          </div>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          <div className={styles.countRow}>
            <button type="submit" className={`btn btn-primary ${styles.big}`}>Add and continue</button>
            <button type="button" className={`btn btn-outline ${styles.big}`} onClick={() => { setAdding(false); setError(""); }}>Back</button>
          </div>
        </form>
      )}
    </div>
  );
}

const describe = (l) => `${l.bracket_name} · Q${l.quadrant} · #${l.position}`;

function Receipt({ sale, onNew, onMore }) {
  return (
    <div className="card">
      <div className="card-title">Sale complete</div>
      <div className={styles.bowlerName}>{sale.bowler_name}</div>
      <ul className={styles.receipt}>
        {sale.lines.map((l) => <li key={`${l.bracket_id}-${l.position}`}>{describe(l)}</li>)}
      </ul>
      <div className={styles.total}>{sale.slot_count} slot(s) · {money(sale.total)}</div>
      <div className={styles.countRow}>
        <button className={`btn btn-primary ${styles.big}`} onClick={onNew}>Next bowler</button>
        <button className={`btn btn-outline ${styles.big}`} onClick={onMore}>Sell more to {sale.bowler_name}</button>
      </div>
    </div>
  );
}

function RecentSales({ sales, onVoid, busy }) {
  if (sales.length === 0) return null;
  return (
    <div className="card">
      <div className="card-title">Recent sales</div>
      {sales.map((s) => (
        <div key={s.id} className={`${styles.sale} ${s.voided_at ? styles.voided : ""}`}>
          <div>
            <strong>{s.bowler_name}</strong> — {s.slot_count} slot(s), {money(s.total)}
            {s.voided_at && " (voided)"}
            <div className={styles.hint}>
              {new Date(s.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} ·{" "}
              {s.lines.map(describe).join(", ")}
            </div>
          </div>
          {!s.voided_at && (
            <button className={`btn btn-danger ${styles.big}`} disabled={busy} onClick={() => onVoid(s)}>Void</button>
          )}
        </div>
      ))}
    </div>
  );
}

export const getServerSideProps = async ({ req }) => adminPageProps(req);
