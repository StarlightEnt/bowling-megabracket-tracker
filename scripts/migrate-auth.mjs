#!/usr/bin/env node
// Creates the sign-in tables and approves the owners listed in OWNER_EMAILS.
// Adds tables only; existing tournament data is not touched. Safe to re-run.
import fs from "node:fs";
import dotenv from "dotenv";
import { getMigrations } from "better-auth/db/migration";
import { authOptions } from "../src/utils/auth.js";
import { getPool } from "../src/utils/db.js";

dotenv.config({ path: ".env.local" });

const owners = (process.env.OWNER_EMAILS || "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

if (!process.env.DATABASE_URL || !process.env.BETTER_AUTH_SECRET) {
  console.error("DATABASE_URL and BETTER_AUTH_SECRET must be set.");
  process.exit(1);
}

const pool = getPool();
try {
  const { runMigrations } = await getMigrations(authOptions());
  await runMigrations();
  await pool.query(fs.readFileSync(new URL("../sql/admin-auth.sql", import.meta.url), "utf8"));
  for (const email of owners) {
    await pool.query(
      `INSERT INTO admin_users (email, role, status, approved_at, approved_by)
       VALUES ($1, 'owner', 'approved', NOW(), 'setup')
       ON CONFLICT (email) DO UPDATE SET role = 'owner', status = 'approved'`,
      [email]
    );
  }
  const { rows } = await pool.query("SELECT email, role, status FROM admin_users ORDER BY email");
  console.log("Sign-in tables ready. Admins:");
  console.table(rows);
} finally {
  await pool.end();
}
