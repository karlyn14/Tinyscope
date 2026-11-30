import { useState } from "react";
import { createKey, logout } from "./api";
import { buildSnippet } from "./snippet";

// Signed-in home. For now it is the quickstart; the real dashboard arrives in M8.
export function Shell({ email, onSignedOut }: { email: string; onSignedOut: () => void }) {
  const [keyName, setKeyName] = useState("my-app");
  const [creating, setCreating] = useState(false);
  const [keyError, setKeyError] = useState<{ message: string; hint: string } | null>(null);
  const [newKey, setNewKey] = useState<{ key: string; prefix: string } | null>(null);
  const [copied, setCopied] = useState<"key" | "snippet" | null>(null);

  async function copy(what: "key" | "snippet", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* clipboard blocked: the text is still selectable */
    }
  }

  async function onCreate() {
    if (creating) return;
    setCreating(true);
    setKeyError(null);
    const result = await createKey(keyName.trim());
    setCreating(false);
    if (result.ok) {
      setNewKey({ key: result.key, prefix: result.prefix });
      return;
    }
    if (result.error.code === "not_signed_in") {
      onSignedOut(); // the session expired: back to the sign-in page
      return;
    }
    setKeyError({ message: result.error.message, hint: result.error.hint });
  }

  async function signOut() {
    await logout();
    onSignedOut();
  }

  const snippet = buildSnippet(newKey?.key);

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
        <p className="muted">Three steps. You should see your first event accepted in under two minutes.</p>

        <ol className="steps">
          <li>
            <h2>Create an API key</h2>
            {!newKey ? (
              <>
                <p className="muted">Each app gets its own key, so you can switch one off without touching the others.</p>
                {keyError && (
                  <div className="alert-box" role="alert">
                    <strong>{keyError.message}</strong>
                    <div>{keyError.hint}</div>
                  </div>
                )}
                <div className="inline-form">
                  <label htmlFor="key-name" className="sr-only">
                    Key name
                  </label>
                  <input id="key-name" value={keyName} onChange={(e) => setKeyName(e.target.value)} maxLength={64} />
                  <button className="btn btn-small" onClick={onCreate} disabled={creating || !keyName.trim()}>
                    {creating ? "Creating\u2026" : "Create key"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  <strong>Copy this key now.</strong>{" "}
                  <span className="muted">We only keep a fingerprint, so it can’t be shown again.</span>
                </p>
                <div className="code-wrap">
                  <pre className="code">{newKey.key}</pre>
                  <button className="btn btn-quiet btn-small" onClick={() => copy("key", newKey.key)}>
                    {copied === "key" ? "Copied" : "Copy"}
                  </button>
                </div>
              </>
            )}
          </li>
          <li>
            <h2>Send a test event</h2>
            <p className="muted">
              Save this as <span className="mono">send-test.mjs</span> and run{" "}
              <span className="mono">node send-test.mjs</span> in a terminal while the server is running.
              {newKey ? " It already contains your key." : " Create a key first and it will fill in automatically."}{" "}
              (A browser console won’t work: ingest is meant for server-side code, so browsers block it.)
            </p>
            <div className="code-wrap">
              <pre className="code">{snippet}</pre>
              <button className="btn btn-quiet btn-small" onClick={() => copy("snippet", snippet)}>
                {copied === "snippet" ? "Copied" : "Copy"}
              </button>
            </div>
            <span className="sr-only" aria-live="polite">
              {copied ? "Copied to clipboard" : ""}
            </span>
          </li>
          <li>
            <h2>See it arrive</h2>
            <p className="muted">
              Preview: live detection of your first event arrives with the query API (M4). Until then you will see
              <span className="mono"> 202 {'{ accepted: 1 }'}</span> in your terminal when the event is valid. A missing or wrong key gets a{" "}
              <span className="mono">401</span>, and sending too fast gets a <span className="mono">429</span>.
            </p>
          </li>
        </ol>
      </main>
    </div>
  );
}
