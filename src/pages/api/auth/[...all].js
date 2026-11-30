import { toNodeHandler } from "better-auth/node";
import { getAuth } from "../../../utils/auth.js";

// Better Auth reads the request body itself.
export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  const auth = getAuth();
  if (!auth) return res.status(503).json({ error: "Google sign-in is not configured" });
  return toNodeHandler(auth.handler)(req, res);
}
