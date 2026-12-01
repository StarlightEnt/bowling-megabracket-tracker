#!/usr/bin/env node
// Adds the sales kiosk tables. Existing data is not changed. Safe to re-run.
import fs from "node:fs";
import dotenv from "dotenv";
import { getPool } from "../src/utils/db.js";

dotenv.config({ path: ".env.local" });

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL must be set.");
  process.exit(1);
}

const pool = getPool();
try {
  await pool.query(fs.readFileSync(new URL("../sql/sales-kiosk.sql", import.meta.url), "utf8"));
  console.log("Sales kiosk tables are ready.");
} finally {
  await pool.end();
}
