// Pure helpers for the login form. No React, so they are easy to test.

export interface FieldErrors {
  email?: string;
  password?: string;
}

export function validateLogin(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  const e = email.trim();
  if (!e) errors.email = "Enter your email address.";
  else if (/\s/.test(e) || !e.includes("@")) errors.email = "That doesn\u2019t look like an email address.";
  if (!password) errors.password = "Enter your password.";
  return errors;
}

/** 872 -> "14:32". Used for the lockout countdown. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = Math.floor(s / 60);
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}
