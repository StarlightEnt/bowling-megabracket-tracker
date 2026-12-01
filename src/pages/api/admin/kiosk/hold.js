import { requireAdmin } from "../../../../utils/adminAuth.js";
import {
  HOLD_MINUTES, assertAvailable, drawPosition, isId, isPosition, isToken,
  lockBrackets, requireOpen, sendError, transaction,
} from "../../../../utils/slots.js";

/**
 * POST holds a number for a sale in progress: either the one tapped (`position`)
 * or a random one in `quadrant`. DELETE releases one number, or all of them.
 */
export default async function handler(req, res) {
  if (req.method !== "POST" && req.method !== "DELETE") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!(await requireAdmin(req, res))) return;

  const { holder, bracket_id, bowler_id, position, quadrant } = req.body || {};
  if (!isToken(holder)) return res.status(400).json({ error: "holder required" });

  try {
    if (req.method === "DELETE") {
      await transaction((client) =>
        isId(bracket_id) && isPosition(position)
          ? client.query(
              "DELETE FROM slot_holds WHERE holder = $1 AND bracket_id = $2 AND position = $3",
              [holder, bracket_id, position]
            )
          : client.query("DELETE FROM slot_holds WHERE holder = $1", [holder])
      );
      return res.status(200).json({ ok: true });
    }

    const random = position === undefined || position === null;
    if (!isId(bracket_id) || !isId(bowler_id) || (random ? ![1, 2, 3, 4].includes(quadrant) : !isPosition(position))) {
      return res.status(400).json({ error: "bracket_id, bowler_id and position or quadrant required" });
    }

    const held = await transaction(async (client) => {
      const bracket = (await lockBrackets(client, [bracket_id])).get(bracket_id);
      requireOpen(bracket);

      const chosen = random ? await drawPosition(client, bracket, quadrant) : position;
      await assertAvailable(client, { bracket, position: chosen, bowlerId: bowler_id, holder });

      await client.query(
        `INSERT INTO slot_holds (bracket_id, position, bowler_id, holder, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + make_interval(mins => $5))
         ON CONFLICT (bracket_id, position)
         DO UPDATE SET bowler_id = $3, expires_at = EXCLUDED.expires_at`,
        [bracket_id, chosen, bowler_id, holder, HOLD_MINUTES]
      );
      return chosen;
    });

    return res.status(200).json({ position: held });
  } catch (err) {
    return sendError(res, err);
  }
}
