import { useCallback, useEffect, useState } from "react";

/** Lists the name spellings the app remembers from earlier imports, with a way to forget them. */
export default function NameMatches({ refreshKey = 0 }) {
  const [matches, setMatches] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/name-matches");
      const data = await res.json();
      if (res.ok) setMatches(data.matches);
      else setError(data.error || "Could not load the list.");
    } catch {
      setError("Could not load the list.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const forget = async (url, question) => {
    if (!confirm(question)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, { method: "DELETE" });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error || "Could not remove it.");
    } finally {
      await load();
      setBusy(false);
    }
  };

  if (!matches) return null;

  return (
    <div className="card">
      <div className="card-title">Remembered name matches</div>
      <p style={{ fontSize: "0.85rem", color: "var(--color-text-muted)", marginBottom: "0.75rem" }}>
        Spellings you confirmed on an earlier import are matched automatically from then on. Full Reset
        does not clear them. Remove one if it was a mistake, or forget them all to start fresh.
      </p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {matches.length === 0 ? (
        <p style={{ fontSize: "0.85rem", color: "var(--color-text-muted)" }}>None yet.</p>
      ) : (
        <>
          <table className="data-table">
            <thead>
              <tr><th>Name in the file</th><th>Roster bowler</th><th /></tr>
            </thead>
            <tbody>
              {matches.map((m) => (
                <tr key={m.alias_key}>
                  <td>{m.alias_name}</td>
                  <td>{m.bowler_name}</td>
                  <td style={{ textAlign: "right" }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busy}
                      onClick={() => forget(`/api/admin/name-matches?key=${encodeURIComponent(m.alias_key)}`, `Forget "${m.alias_name}" = ${m.bowler_name}?`)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            type="button"
            className="btn btn-danger"
            style={{ marginTop: "0.75rem" }}
            disabled={busy}
            onClick={() => forget("/api/admin/name-matches?all=1", `Forget all ${matches.length} remembered name match${matches.length === 1 ? "" : "es"}?`)}
          >
            Forget all {matches.length}
          </button>
        </>
      )}
    </div>
  );
}
