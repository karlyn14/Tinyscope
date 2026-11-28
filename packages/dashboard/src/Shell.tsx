import { useState } from "react";
import { logout } from "./api";

const SNIPPET = `await fetch("http://127.0.0.1:8080/v1/ingest", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    events: [{
      type: "log",
      event_id: crypto.randomUUID(),
      ts: Date.now(),
      service: "my-app",
      level: "INFO",
      message: "hello from my app",
    }],
  }),
});`;

// Signed-in home. For now it is the quickstart; the real dashboard arrives in M8.
export function Shell({ email, onSignedOut }: { email: string; onSignedOut: () => void }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the text is still selectable */
    }
  }

  async function signOut() {
    await logout();
    onSignedOut();
  }

  return (
    <div className="shell">
      <header className="shell-bar">
        <span className="shell-mark">TinyScope</span>
        <span className="shell-user">
          <span className="mono">{email}</span>
          <button className="btn btn-quiet btn-small" onClick={signOut}>
            Sign out
          </button>
        </span>
      </header>

      <main className="shell-main">
        <h1 className="shell-title">Connect your first app</h1>
        <p className="muted">Three steps. You should see your first event in under two minutes.</p>

        <ol className="steps">
          <li>
            <h2>Get an API key</h2>
            <p className="muted">API keys arrive in the next milestone. For now the ingest endpoint accepts events without one.</p>
          </li>
          <li>
            <h2>Send a test event</h2>
            <p className="muted">Paste this into any Node or browser console while the server is running.</p>
            <div className="code-wrap">
              <pre className="code">{SNIPPET}</pre>
              <button className="btn btn-quiet btn-small" onClick={copy}>
                {copied ? "Copied" : "Copy"}
              </button>
              <span className="sr-only" aria-live="polite">
                {copied ? "Snippet copied to clipboard" : ""}
              </span>
            </div>
          </li>
          <li>
            <h2>See it arrive</h2>
            <p className="muted">
              Preview: live detection of your first event arrives with the query API (M4). Until then the server replies
              <span className="mono"> {"{ \"accepted\": 1 }"}</span> when the event is valid.
            </p>
          </li>
        </ol>
      </main>
    </div>
  );
}
