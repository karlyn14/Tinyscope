/** Builds the copy-paste test snippet. Uses the real key if we have one, else a placeholder. */
export function buildSnippet(apiKey?: string): string {
  const key = apiKey ?? "YOUR_API_KEY";
  return [
    'const res = await fetch("http://127.0.0.1:8080/v1/ingest", {',
    '  method: "POST",',
    "  headers: {",
    '    "content-type": "application/json",',
    `    authorization: "Bearer ${key}",`,
    "  },",
    "  body: JSON.stringify({",
    "    events: [{",
    '      type: "log",',
    "      event_id: crypto.randomUUID(),",
    "      ts: Date.now(),",
    '      service: "my-app",',
    '      level: "INFO",',
    '      message: "hello from my app",',
    "    }],",
    "  }),",
    "});",
    "console.log(res.status, await res.json());",
  ].join("\n");
}
