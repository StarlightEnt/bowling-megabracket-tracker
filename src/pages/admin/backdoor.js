import { useState } from "react";
import { useRouter } from "next/router";
import Layout from "../../components/Layout/Layout";
import { isBackdoorEnabled, getBackdoorSession } from "../../utils/session.js";

export default function BackdoorLogin() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await fetch("/api/admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (res.ok) {
      router.push("/admin/dashboard");
    } else {
      const data = await res.json();
      setError(data.error || "Login failed");
      setLoading(false);
    }
  };

  return (
    <Layout>
      <div style={{ maxWidth: 400, margin: "4rem auto" }}>
        <h1 className="page-title" style={{ textAlign: "center" }}>
          Backup <span>Login</span>
        </h1>
        <div className="card" style={{ marginTop: "1.5rem" }}>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>Admin Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoFocus
              />
            </div>
            {error && <div className="alert alert-error">{error}</div>}
            <button type="submit" className="btn btn-primary" disabled={loading} style={{ width: "100%" }}>
              {loading ? "Logging in..." : "Log In"}
            </button>
          </form>
        </div>
      </div>
    </Layout>
  );
}

export const getServerSideProps = async ({ req }) => {
  if (!isBackdoorEnabled()) return { notFound: true };
  if (getBackdoorSession(req.headers.cookie || "")) {
    return { redirect: { destination: "/admin/dashboard", permanent: false } };
  }
  return { props: {} };
};
