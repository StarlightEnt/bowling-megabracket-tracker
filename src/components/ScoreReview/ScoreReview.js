import { useMemo, useState } from "react";

const label = { fontSize: "0.85rem" };
const muted = { color: "var(--color-text-muted)" };

/** The suggestion to start with: only the very likely ones are marked ahead of time. */
const startingChoices = (unmatched) =>
  Object.fromEntries(
    unmatched.map((u) => {
      const best = u.suggestions?.[0];
      return [u.name, best?.confidence === "very likely" ? `b:${best.id}` : ""];
    })
  );

/**
 * After an import: names that did not match the roster, and bowlers still missing
 * a score. The admin marks a choice for each, then applies them all at once.
 *
 * Props: gameNumber, unmatched [{ name, score, reason, suggestions }],
 *        missing [{ id, name, brackets }], onApplied(response, ignoredNames)
 */
export default function ScoreReview({ gameNumber, unmatched, missing, onApplied }) {
  const [choices, setChoices] = useState(() => startingChoices(unmatched)); // name -> "b:<id>" | "ignore" | ""
  const [zeros, setZeros] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const rosterById = useMemo(() => {
    const map = new Map(missing.map((m) => [m.id, m.name]));
    for (const u of unmatched) for (const s of u.suggestions || []) map.set(s.id, s.name);
    return map;
  }, [missing, unmatched]);

  const matched = unmatched.filter((u) => choices[u.name]?.startsWith("b:"));
  const ignored = unmatched.filter((u) => choices[u.name] === "ignore");
  const decisions = matched.length + ignored.length + zeros.size;

  // One score per bowler: two names, or a name and a zero, cannot share a bowler
  const picked = [...matched.map((u) => Number(choices[u.name].slice(2))), ...zeros];
  const clash = picked.find((id, i) => picked.indexOf(id) !== i);

  const choose = (name, value) => {
    setError("");
    setChoices((prev) => ({ ...prev, [name]: value }));
    // A bowler who now has a matched score is no longer missing one
    if (value.startsWith("b:")) {
      const id = Number(value.slice(2));
      setZeros((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const toggleZero = (id) => {
    setError("");
    setZeros((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const apply = async () => {
    const parts = [
      matched.length && `match ${matched.length} name${matched.length === 1 ? "" : "s"}`,
      zeros.size && `enter 0 for ${zeros.size} bowler${zeros.size === 1 ? "" : "s"}`,
      ignored.length && `ignore ${ignored.length}`,
    ].filter(Boolean);
    const lines = matched.map((u) => `  ${u.name} (${u.score}) → ${rosterById.get(Number(choices[u.name].slice(2)))}`);
    const zeroLines = missing.filter((m) => zeros.has(m.id)).map((m) => `  ${m.name} → 0`);
    if (!confirm(`Game ${gameNumber}: ${parts.join(", ")}.\n\n${[...lines, ...zeroLines].join("\n")}\n\nMatched spellings are remembered for later imports. Apply?`)) return;

    setBusy(true);
    setError("");
    try {
      if (matched.length + zeros.size > 0) {
        const res = await fetch("/api/admin/apply-choices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            game_number: gameNumber,
            matches: matched.map((u) => ({ name: u.name, score: u.score, bowler_id: Number(choices[u.name].slice(2)) })),
            zeros: [...zeros],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return setError(data.error || "Something went wrong. Nothing was changed.");
        onApplied(data, [...matched, ...ignored].map((u) => u.name));
      } else {
        onApplied({ matched: 0, zeroed: 0, missing }, ignored.map((u) => u.name));
      }
    } catch {
      setError("No connection. Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  const everyone = missing.map((m) => m.id);

  return (
    <div style={{ marginTop: "0.75rem" }}>
      {missing.length > 0 && (
        <div className="alert alert-error" role="alert">
          <strong style={label}>
            ⚠ {missing.length} bowler{missing.length === 1 ? "" : "s"} still in a bracket had no Game {gameNumber} score
          </strong>
          <div style={{ ...label, margin: "0.3rem 0" }}>
            Tick <em>Enter 0</em> for anyone who did not bowl (no handicap is added). If their score is
            under another name, match it below.
          </div>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, maxHeight: "14rem", overflowY: "auto", fontSize: "0.85rem" }}>
            {missing.map((m) => (
              <li key={m.id}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.6rem", minHeight: 40, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    style={{ width: 22, height: 22, flex: "none" }}
                    checked={zeros.has(m.id)}
                    disabled={busy}
                    onChange={() => toggleZero(m.id)}
                  />
                  <span>{m.name} ({m.brackets.join(", ")}) — Enter 0</span>
                </label>
              </li>
            ))}
          </ul>
          {missing.length > 1 && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ marginTop: "0.4rem" }}
              disabled={busy}
              onClick={() => setZeros(zeros.size === missing.length ? new Set() : new Set(everyone.filter((id) => !picked.slice(0, matched.length).includes(id))))}
            >
              {zeros.size === missing.length ? "Clear all zeros" : "Tick Enter 0 for all"}
            </button>
          )}
        </div>
      )}

      {unmatched.length > 0 && (
        <div>
          <strong style={label}>
            {unmatched.length} name{unmatched.length === 1 ? "" : "s"} in the file did not match the roster
          </strong>
          {unmatched.map((u) => {
            const value = choices[u.name] || "";
            const suggested = (u.suggestions || []).some((s) => `b:${s.id}` === value);
            return (
              <fieldset
                key={u.name}
                disabled={busy}
                style={{ margin: "0.5rem 0", padding: "0.5rem 0.7rem", border: "1px solid var(--color-border)", borderRadius: "var(--radius)", ...label }}
              >
                <legend style={{ padding: "0 0.3rem" }}>
                  <strong>{u.name}</strong> — score {u.score}
                  <span style={muted}> · {u.reason}</span>
                </legend>
                {(u.suggestions || []).map((s) => (
                  <label key={s.id} style={{ display: "flex", alignItems: "center", gap: "0.6rem", minHeight: 40, cursor: "pointer" }}>
                    <input
                      type="radio"
                      name={`choice-${u.name}`}
                      style={{ width: 22, height: 22, flex: "none" }}
                      checked={value === `b:${s.id}`}
                      onChange={() => choose(u.name, `b:${s.id}`)}
                    />
                    <span>
                      Match to <strong>{s.name}</strong>{" "}
                      <span style={muted}>({s.confidence}{s.missing ? ", no score yet" : ""})</span>
                    </span>
                  </label>
                ))}
                {missing.length > 0 && (
                  <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", minHeight: 40 }}>
                    <span style={{ width: 22, flex: "none" }} />
                    <select
                      aria-label={`Match ${u.name} to a bowler still missing a score`}
                      value={value.startsWith("b:") && !suggested ? value : ""}
                      style={{ width: "auto", maxWidth: "16rem", padding: "0.4rem 0.5rem", fontSize: "0.85rem", minHeight: 40 }}
                      onChange={(e) => e.target.value && choose(u.name, e.target.value)}
                    >
                      <option value="">Another bowler with no score…</option>
                      {missing.map((m) => (
                        <option key={m.id} value={`b:${m.id}`}>{m.name}</option>
                      ))}
                    </select>
                  </div>
                )}
                <label style={{ display: "flex", alignItems: "center", gap: "0.6rem", minHeight: 40, cursor: "pointer" }}>
                  <input
                    type="radio"
                    name={`choice-${u.name}`}
                    style={{ width: 22, height: 22, flex: "none" }}
                    checked={value === "ignore"}
                    onChange={() => choose(u.name, "ignore")}
                  />
                  <span>Ignore this name{!u.suggestions?.length ? <span style={muted}> (not in the tournament)</span> : null}</span>
                </label>
                {!value && <div style={muted}>Not decided — it will stay on this list.</div>}
              </fieldset>
            );
          })}
        </div>
      )}

      {clash !== undefined && (
        <div className="alert alert-error" role="alert">
          {rosterById.get(clash)} is chosen more than once. Each bowler can have only one score.
        </div>
      )}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <button
        type="button"
        className="btn btn-primary"
        style={{ width: "100%", minHeight: 52 }}
        disabled={busy || decisions === 0 || clash !== undefined}
        onClick={apply}
      >
        {busy ? "Applying…" : decisions === 0 ? "Choose an option above" : `Apply ${decisions} choice${decisions === 1 ? "" : "s"}`}
      </button>
    </div>
  );
}
