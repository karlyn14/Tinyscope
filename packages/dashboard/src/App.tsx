import { useEffect, useState } from "react";
import { getMe } from "./api";
import { LoginPage } from "./LoginPage";
import { Shell } from "./Shell";

type Session = { status: "loading" } | { status: "out" } | { status: "in"; email: string };

export function App() {
  const [session, setSession] = useState<Session>({ status: "loading" });

  useEffect(() => {
    getMe().then((email) => setSession(email ? { status: "in", email } : { status: "out" }));
  }, []);

  if (session.status === "loading") {
    return (
      <p className="status-line" style={{ padding: "var(--space-4)" }} role="status">
        Checking your session…
      </p>
    );
  }
  if (session.status === "out") {
    return <LoginPage onSignedIn={(email) => setSession({ status: "in", email })} />;
  }
  return <Shell email={session.email} onSignedOut={() => setSession({ status: "out" })} />;
}
