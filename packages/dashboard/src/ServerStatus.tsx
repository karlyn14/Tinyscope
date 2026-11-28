import { useEffect, useState } from "react";

type State = "checking" | "up" | "down";

/** Status is always written in words, never colour alone. */
export function ServerStatus({ recheck = 0 }: { recheck?: number }) {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    const ctrl = new AbortController();
    setState("checking");
    fetch("/healthz", { signal: ctrl.signal })
      .then((r) => setState(r.ok ? "up" : "down"))
      .catch((e) => {
        if (e?.name !== "AbortError") setState("down");
      });
    return () => ctrl.abort();
  }, [recheck]);

  const text =
    state === "up" ? "reachable" : state === "down" ? "not reachable (is it running?)" : "checking\u2026";
  return (
    <p className="status-line">
      Server: <strong className={state === "up" ? "ok" : state === "down" ? "bad" : ""}>{text}</strong>
    </p>
  );
}
