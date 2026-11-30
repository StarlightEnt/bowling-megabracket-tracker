import { betterAuth } from "better-auth";
import { getPool } from "./db.js";

let auth;

export const isGoogleConfigured = () =>
  Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.BETTER_AUTH_SECRET &&
      process.env.BETTER_AUTH_URL
  );

export const authOptions = () => ({
  database: getPool(),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      prompt: "select_account",
    },
  },
  session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 },
  rateLimit: { storage: "database" },
});

// Created on first use, so a missing Google setting never takes down the
// pages or the backdoor login.
export function getAuth() {
  if (!isGoogleConfigured()) return null;
  if (!auth) auth = betterAuth(authOptions());
  return auth;
}
