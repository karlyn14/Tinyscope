import { describe, test, expect } from "vitest";
import { formatCountdown, validateLogin } from "./login-logic";

describe("validateLogin", () => {
  test("accepts a normal email and password", () => {
    expect(validateLogin("a@b.co", "x")).toEqual({});
  });
  test("asks for both fields when empty", () => {
    const e = validateLogin("  ", "");
    expect(e.email).toMatch(/enter your email/i);
    expect(e.password).toMatch(/enter your password/i);
  });
  test("flags something that is not an email", () => {
    expect(validateLogin("not-an-email", "x").email).toMatch(/doesn.t look like/i);
    expect(validateLogin("a b@c.co", "x").email).toBeDefined();
  });
});

describe("formatCountdown", () => {
  test("formats minutes and seconds", () => {
    expect(formatCountdown(872)).toBe("14:32");
    expect(formatCountdown(5)).toBe("0:05");
    expect(formatCountdown(60)).toBe("1:00");
  });
  test("never goes negative", () => {
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(-3)).toBe("0:00");
  });
});
