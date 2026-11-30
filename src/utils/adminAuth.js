import { fromNodeHeaders } from "better-auth/node";
import { getAuth } from "./auth.js";
import { query } from "./db.js";
import { getBackdoorSession } from "./session.js";

// The signed-in Google user, whether or not they are an approved admin.
export async function getSignedInUser(req) {
  const auth = getAuth();
  if (!auth) return null;
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    return session?.user ?? null;
  } catch (err) {
    console.error("Session check failed:", err.message);
    return null;
  }
}

// The security boundary for every admin page and API route. Approval is read
// from the database on each request, so revoking someone applies immediately.
// Any error means "not an admin".
export async function getAdmin(req) {
  if (getBackdoorSession(req.headers.cookie || "")) {
    return { email: null, role: "owner", method: "backdoor" };
  }
  const user = await getSignedInUser(req);
  if (!user?.email || !user.emailVerified) return null;
  try {
    const { rows } = await query(
      "SELECT email, role FROM admin_users WHERE email = lower($1) AND status = 'approved'",
      [user.email]
    );
    return rows[0] ? { ...rows[0], method: "google" } : null;
  } catch (err) {
    console.error("Admin lookup failed:", err.message);
    return null;
  }
}

// API routes: `if (!(await requireAdmin(req, res))) return;`
export async function requireAdmin(req, res) {
  const admin = await getAdmin(req);
  if (!admin) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  return admin;
}

// getServerSideProps for admin pages.
export async function adminPageProps(req) {
  if (!(await getAdmin(req))) {
    return { redirect: { destination: "/admin/login", permanent: false } };
  }
  return { props: {} };
}
