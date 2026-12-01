import { positionToQuadrant } from "../../../../utils/db.js";
import { requireAdmin } from "../../../../utils/adminAuth.js";
import {
  DEFAULT_ENTRY_FEE, SlotError, assertAvailable, isId, isPosition, isToken,
  lockBrackets, requireOpen, sendError, transaction,
} from "../../../../utils/slots.js";

const SALE_COLUMNS = "id, bowler_name, slot_count, fee_per_slot, total, lines, created_at, voided_at";

/** POST records a sale and fills its slots, all or nothing. DELETE voids a sale. */
export default async function handler(req, res) {
  if (req.method !== "POST" && req.method !== "DELETE") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  const admin = await requireAdmin(req, res);
  if (!admin) return;
  const who = admin.email || admin.method;

  try {
    if (req.method === "DELETE") {
      await voidSale(Number(req.query.id), who);
      return res.status(200).json({ ok: true });
    }

    const { token, bowler_id, lines } = req.body || {};
    const valid =
      isToken(token) && isId(bowler_id) && Array.isArray(lines) &&
      lines.length > 0 && lines.length <= 200 &&
      lines.every((l) => isId(l?.bracket_id) && isPosition(l?.position));
    if (!valid) return res.status(400).json({ error: "token, bowler_id and lines required" });

    const sale = await createSale({ token, bowlerId: bowler_id, lines, who });
    return res.status(200).json({ sale });
  } catch (err) {
    return sendError(res, err);
  }
}

function createSale({ token, bowlerId, lines, who }) {
  return transaction(async (client) => {
    const brackets = await lockBrackets(client, [...new Set(lines.map((l) => l.bracket_id))]);

    // A repeated request (double tap, lost reply) returns the sale already made
    const { rows: done } = await client.query(
      `SELECT ${SALE_COLUMNS} FROM sales WHERE token = $1`,
      [token]
    );
    if (done[0]) return done[0];

    const { rows: bowlers } = await client.query("SELECT name FROM bowlers WHERE id = $1", [bowlerId]);
    if (!bowlers[0]) throw new SlotError("That bowler is no longer on the roster.", 404);

    const { rows: fees } = await client.query("SELECT value FROM settings WHERE key = 'entry_fee'");
    const setFee = Number(fees[0]?.value);
    const fee = fees[0]?.value && setFee >= 0 ? setFee : DEFAULT_ENTRY_FEE;

    const record = lines.map(({ bracket_id, position }) => ({
      bracket_id,
      bracket_name: brackets.get(bracket_id)?.name,
      quadrant: positionToQuadrant(position),
      position,
    }));

    const { rows: created } = await client.query(
      `INSERT INTO sales (token, bowler_id, bowler_name, slot_count, fee_per_slot, total, lines, sold_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${SALE_COLUMNS}`,
      [token, bowlerId, bowlers[0].name, lines.length, fee,
        (Math.round(fee * 100) * lines.length) / 100, JSON.stringify(record), who]
    );

    // Each insert is visible to the next check, so lines cannot clash with each other
    for (const { bracket_id, position, quadrant } of record) {
      const bracket = brackets.get(bracket_id);
      requireOpen(bracket);
      // This sale's own holds are removed first so they do not count against it
      await client.query(
        "DELETE FROM slot_holds WHERE holder = $1 AND bracket_id = $2 AND position = $3",
        [token, bracket_id, position]
      );
      await assertAvailable(client, { bracket, position, bowlerId, holder: token });
      await client.query(
        `INSERT INTO entries (bracket_id, bowler_id, position, quadrant, sale_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [bracket_id, bowlerId, position, quadrant, created[0].id]
      );
    }

    await client.query("DELETE FROM slot_holds WHERE holder = $1", [token]);
    return created[0];
  });
}

function voidSale(id, who) {
  if (!isId(id)) throw new SlotError("Sale id required.", 400);
  return transaction(async (client) => {
    const { rows } = await client.query("SELECT lines FROM sales WHERE id = $1", [id]);
    if (!rows[0]) throw new SlotError("That sale was not found.", 404);

    const brackets = await lockBrackets(client, rows[0].lines.map((l) => l.bracket_id));
    for (const bracket of brackets.values()) {
      if (bracket.status !== "setup") {
        throw new SlotError(`${bracket.name} has started, so this sale can no longer be voided.`);
      }
    }

    const { rows: voided } = await client.query(
      "UPDATE sales SET voided_at = NOW(), voided_by = $2 WHERE id = $1 AND voided_at IS NULL RETURNING id",
      [id, who]
    );
    if (!voided[0]) throw new SlotError("That sale was already voided.");
    await client.query("DELETE FROM entries WHERE sale_id = $1", [id]);
  });
}
