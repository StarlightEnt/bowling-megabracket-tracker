#!/usr/bin/env node
// Adds the remembered name matches table. Existing data is not changed. Safe to re-run.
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
  await pool.query(fs.readFileSync(new URL("../sql/name-aliases.sql", import.meta.url), "utf8"));
  console.log("Name match table is ready.");
} finally {
  await pool.end();
}
