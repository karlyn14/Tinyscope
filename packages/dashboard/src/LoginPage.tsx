import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { login } from "./api";
import { formatCountdown, validateLogin, type FieldErrors } from "./login-logic";
import { ServerStatus } from "./ServerStatus";

export function LoginPage({ onSignedIn }: { onSignedIn: (email: string) => void }) {
  const emailId = useId();
  const pwId = useId();
  const emailRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<{ message: string; hint: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [lockedFor, setLockedFor] = useState(0); // seconds left in a lockout
  const [statusKey, setStatusKey] = useState(0);

  useEffect(() => emailRef.current?.focus(), []);

  const locked = lockedFor > 0;
  useEffect(() => {
    if (!locked) return;
    const t = setInterval(() => setLockedFor((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [locked]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy || locked) return;

    const errs = validateLogin(email, password);
    setFieldErrors(errs);
    setFormError(null);
    if (errs.email || errs.password) {
      (errs.email ? emailRef : pwRef).current?.focus();
      return;
    }

    setBusy(true);
    const result = await login(email.trim(), password);
    setBusy(false);

    if (result.ok) {
      onSignedIn(result.email);
      return;
    }
    setFormError({ message: result.error.message, hint: result.error.hint });
    if (result.retryAfterSeconds) setLockedFor(result.retryAfterSeconds);
    if (result.error.code === "network") setStatusKey((k) => k + 1);
    setPassword("");
    pwRef.current?.focus();
  }

  return (
    <div className="auth">
      <section className="auth-brand" aria-label="About TinyScope">
        <h1 className="wordmark">TinyScope</h1>
        <p className="auth-note">Self-hosted logs, metrics and alerts. Built to stay correct when things fail.</p>
      </section>

      <section className="auth-panel">
        <form className="auth-form" onSubmit={onSubmit} noValidate>
          <h2 className="auth-title">Sign in</h2>

          {formError && (
            <div className="alert-box" role="alert">
              <strong>{formError.message}</strong>
              <div>{formError.hint}</div>
              {locked && <div className="mono">You can try again in {formatCountdown(lockedFor)}.</div>}
            </div>
          )}

          <div className="field">
            <label htmlFor={emailId}>Email</label>
            <input
              id={emailId}
              ref={emailRef}
              type="email"
              inputMode="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={fieldErrors.email ? `${emailId}-err` : undefined}
            />
            {fieldErrors.email && (
              <div className="field-error" id={`${emailId}-err`}>
                {fieldErrors.email}
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor={pwId}>Password</label>
            <div className="pw-row">
              <input
                id={pwId}
                ref={pwRef}
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={fieldErrors.password ? true : undefined}
                aria-describedby={fieldErrors.password ? `${pwId}-err` : undefined}
              />
              <button type="button" className="pw-toggle" onClick={() => setShowPw((v) => !v)} aria-pressed={showPw}>
                {showPw ? "Hide" : "Show"}
              </button>
            </div>
            {fieldErrors.password && (
              <div className="field-error" id={`${pwId}-err`}>
                {fieldErrors.password}
              </div>
            )}
          </div>

          <button className="btn" type="submit" disabled={busy || locked}>
            {busy ? "Signing in\u2026" : locked ? `Try again in ${formatCountdown(lockedFor)}` : "Sign in"}
          </button>

          <ServerStatus recheck={statusKey} />
        </form>
      </section>
    </div>
  );
}
