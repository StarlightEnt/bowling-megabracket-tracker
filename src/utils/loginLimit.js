import { query } from "./db.js";

const WINDOW = "15 minutes";
const MAX_PER_IP = 5;
const MAX_TOTAL = 30;

const clientIp = (req) =>
  String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
  req.socket?.remoteAddress ||
  "unknown";

// Records the attempt first, then counts, so parallel guesses cannot slip
// past the limit. Blocked attempts are logged but do not extend the lockout.
export async function startAttempt(req) {
  const ip = clientIp(req);
  const { rows: [attempt] } = await query(
    "INSERT INTO admin_login_attempts (ip) VALUES ($1) RETURNING id",
    [ip]
  );
  const { rows: [count] } = await query(
    `SELECT COUNT(*) FILTER (WHERE ip = $1)::int AS from_ip, COUNT(*)::int AS total
       FROM admin_login_attempts
      WHERE result IN ('pending', 'failed') AND attempted_at > NOW() - $2::interval
        AND id <= $3`,
    [ip, WINDOW, attempt.id]
  );
  const blocked = count.from_ip > MAX_PER_IP || count.total > MAX_TOTAL;
  if (blocked) await finishAttempt(attempt.id, "blocked");
  return { id: attempt.id, blocked };
}

export async function finishAttempt(id, result) {
  await query("UPDATE admin_login_attempts SET result = $2 WHERE id = $1", [id, result]);
}
