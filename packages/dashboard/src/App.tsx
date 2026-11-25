import { useEffect, useState } from "react";

type Health = "checking" | "up" | "down";

// Placeholder screen. The login page comes next, then the real dashboard (M8).
export function App() {
  const [health, setHealth] = useState<Health>("checking");

  useEffect(() => {
    fetch("/healthz")
      .then((r) => setHealth(r.ok ? "up" : "down"))
      .catch(() => setHealth("down"));
  }, []);

  return (
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "var(--space-5) var(--space-3)" }}>
      <h1 style={{ fontFamily: "var(--font-display)", fontWeight: 400, fontSize: 48, margin: 0 }}>
        TinyScope
      </h1>
      <p style={{ color: "var(--ink-soft)" }}>A reliable single-node telemetry system.</p>
      <p style={{ fontFamily: "var(--font-data)", fontSize: 14 }}>
        Server:{" "}
        <strong style={{ color: health === "up" ? "var(--ok)" : health === "down" ? "var(--alert)" : "inherit" }}>
          {health === "up" ? "reachable" : health === "down" ? "not reachable" : "checking…"}
        </strong>
      </p>
    </main>
  );
}
