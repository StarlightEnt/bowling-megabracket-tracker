/**
 * Rules for taking bracket slots. Every function that changes slots runs in a
 * transaction that first locks the bracket rows, so two tablets cannot take the
 * same number, or give one bowler two numbers in a quadrant.
 */
import { randomInt } from "node:crypto";
import { getPool, positionToQuadrant, quadrantRange } from "./db.js";

export const HOLD_MINUTES = 10;
export const DEFAULT_ENTRY_FEE = 10;

/** An error whose message is meant to be shown to the person at the screen. */
export class SlotError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

export async function transaction(work) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Locks the brackets (always in id order, to avoid deadlocks) and returns them by id. */
export async function lockBrackets(client, ids) {
  const { rows } = await client.query(
    "SELECT id, name, status FROM brackets WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE",
    [ids]
  );
  await client.query("DELETE FROM slot_holds WHERE expires_at < NOW()");
  return new Map(rows.map((b) => [b.id, b]));
}

export function requireOpen(bracket) {
  if (!bracket) throw new SlotError("That bracket no longer exists.", 404);
  if (bracket.status !== "setup") {
    throw new SlotError(`${bracket.name} is no longer open for sales.`);
  }
}

/**
 * Throws unless the bowler may take this number: it is not sold, not held on
 * another tablet, and the bowler has nothing else in that quadrant.
 */
export async function assertAvailable(client, { bracket, position, bowlerId, holder = "" }) {
  const quadrant = positionToQuadrant(position);
  const { start, end } = quadrantRange(quadrant);

  const { rows: sold } = await client.query(
    "SELECT 1 FROM entries WHERE bracket_id = $1 AND position = $2",
    [bracket.id, position]
  );
  if (sold.length > 0) throw new SlotError(`${bracket.name} #${position} is already taken.`);

  const { rows: held } = await client.query(
    "SELECT 1 FROM slot_holds WHERE bracket_id = $1 AND position = $2 AND holder <> $3",
    [bracket.id, position, holder]
  );
  if (held.length > 0) {
    throw new SlotError(`${bracket.name} #${position} is being sold on another tablet.`);
  }

  const { rows: mine } = await client.query(
    `SELECT position FROM entries
      WHERE bracket_id = $1 AND bowler_id = $2 AND quadrant = $3
     UNION ALL
     SELECT position FROM slot_holds
      WHERE bracket_id = $1 AND bowler_id = $2 AND position BETWEEN $4 AND $5
        AND NOT (holder = $6 AND position = $7)`,
    [bracket.id, bowlerId, quadrant, start, end, holder, position]
  );
  if (mine.length > 0) {
    throw new SlotError(
      `This bowler already has #${mine[0].position} in ${bracket.name} quadrant ${quadrant}.`
    );
  }
}

/** A random number in the quadrant that is neither sold nor held. */
export async function drawPosition(client, bracket, quadrant) {
  const { start, end } = quadrantRange(quadrant);
  const { rows } = await client.query(
    `SELECT p FROM generate_series($2::int, $3::int) AS p
      WHERE NOT EXISTS (SELECT 1 FROM entries WHERE bracket_id = $1 AND position = p)
        AND NOT EXISTS (SELECT 1 FROM slot_holds WHERE bracket_id = $1 AND position = p)`,
    [bracket.id, start, end]
  );
  if (rows.length === 0) {
    throw new SlotError(`No numbers are left in ${bracket.name} quadrant ${quadrant}.`);
  }
  return rows[randomInt(rows.length)].p;
}

/** Sends a SlotError to the browser; anything else is logged and reported generically. */
export function sendError(res, err) {
  if (err instanceof SlotError) return res.status(err.status).json({ error: err.message });
  console.error("Slot operation failed:", err.message);
  return res.status(500).json({ error: "Something went wrong. Please try again." });
}

export const isId = (value) => Number.isInteger(value) && value > 0;
export const isPosition = (value) => Number.isInteger(value) && value >= 1 && value <= 64;
export const isToken = (value) => typeof value === "string" && /^[\w-]{16,64}$/.test(value);
