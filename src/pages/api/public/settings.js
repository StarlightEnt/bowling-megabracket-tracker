import { getSettings } from "../../../utils/serverSettings.js";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  const settings = await getSettings();

  res.setHeader("Cache-Control", "public, max-age=30");
  return res.status(200).json({ settings });
}
