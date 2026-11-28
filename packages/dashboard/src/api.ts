// The dashboard talks to the server only through its documented HTTP API.
export interface ApiError {
  code: string;
  message: string;
  hint: string;
}

export type LoginResult =
  | { ok: true; email: string }
  | { ok: false; error: ApiError; retryAfterSeconds?: number };

const NETWORK_ERROR: ApiError = {
  code: "network",
  message: "Can\u2019t reach the TinyScope server.",
  hint: "Check that the server is running, then try again.",
};

export async function login(email: string, password: string): Promise<LoginResult> {
  try {
    const res = await fetch("/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (res.ok) {
      const data = (await res.json()) as { user: { email: string } };
      return { ok: true, email: data.user.email };
    }
    const body = (await res.json().catch(() => null)) as { error?: ApiError } | null;
    const error = body?.error ?? { code: "unknown", message: "Sign-in failed.", hint: "Try again in a moment." };
    const wait = Number(res.headers.get("retry-after"));
    return { ok: false, error, retryAfterSeconds: res.status === 429 && wait > 0 ? wait : undefined };
  } catch {
    return { ok: false, error: NETWORK_ERROR };
  }
}

/** Returns the signed-in email, or null if there is no valid session. */
export async function getMe(): Promise<string | null> {
  try {
    const res = await fetch("/v1/auth/me");
    if (!res.ok) return null;
    return ((await res.json()) as { user: { email: string } }).user.email;
  } catch {
    return null;
  }
}

export async function logout(): Promise<void> {
  try {
    await fetch("/v1/auth/logout", { method: "POST" });
  } catch {
    /* nothing useful to do: the cookie simply stays until it expires */
  }
}
