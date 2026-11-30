import { describe, test, expect } from "vitest";
import { buildSnippet } from "./snippet";

describe("buildSnippet", () => {
  test("uses a placeholder until a key exists", () => {
    expect(buildSnippet()).toContain("Bearer YOUR_API_KEY");
  });
  test("puts the real key in the Authorization header", () => {
    const s = buildSnippet("tsk_abc123");
    expect(s).toContain('authorization: "Bearer tsk_abc123"');
    expect(s).not.toContain("YOUR_API_KEY");
  });
  test("is valid-looking ingest code", () => {
    const s = buildSnippet("tsk_x");
    expect(s).toContain("/v1/ingest");
    expect(s).toContain("crypto.randomUUID()");
    expect(s).toContain("console.log(res.status");
  });
});
