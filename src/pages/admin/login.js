import { useState } from "react";
import { useRouter } from "next/router";
import Layout from "../../components/Layout/Layout";
import { getAdmin, getSignedInUser } from "../../utils/adminAuth.js";
import { isGoogleConfigured } from "../../utils/auth.js";

const postJson = (url, body) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export default function AdminLogin({ googleReady, deniedEmail }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const signInWithGoogle = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await postJson("/api/auth/sign-in/social", {
        provider: "google",
        callbackURL: "/admin/dashboard",
        errorCallbackURL: "/admin/login",
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.message || data.error);
      window.location.assign(data.url);
    } catch (err) {
      setError(err.message || "Google sign-in is unavailable");
      setLoading(false);
    }
  };

  const signOut = async () => {
    await postJson("/api/auth/sign-out", {});
    router.replace("/admin/login");
  };

  const message =
    error || (router.query.error ? "Google sign-in did not complete. Please try again." : "");

  return (
    <Layout>
      <div style={{ maxWidth: 400, margin: "4rem auto" }}>
        <h1 className="page-title" style={{ textAlign: "center" }}>
          Admin <span>Login</span>
        </h1>
        <div className="card" style={{ marginTop: "1.5rem" }}>
          {deniedEmail ? (
            <>
              <div className="alert alert-error">
                {deniedEmail} is not approved for admin access.
              </div>
              <button className="btn btn-primary" onClick={signOut} style={{ width: "100%" }}>
                Sign out and use another account
              </button>
            </>
          ) : (
            <>
              {message && <div className="alert alert-error">{message}</div>}
              {googleReady ? (
                <button
                  className="btn btn-primary"
                  onClick={signInWithGoogle}
                  disabled={loading}
                  style={{ width: "100%" }}
                >
                  {loading ? "Opening Google..." : "Sign in with Google"}
                </button>
              ) : (
                <div className="alert alert-error">Google sign-in is not configured.</div>
              )}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}

export const getServerSideProps = async ({ req }) => {
  if (await getAdmin(req)) {
    return { redirect: { destination: "/admin/dashboard", permanent: false } };
  }
  const user = await getSignedInUser(req);
  return { props: { googleReady: isGoogleConfigured(), deniedEmail: user?.email ?? null } };
};
