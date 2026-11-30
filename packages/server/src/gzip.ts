import { PassThrough, type Readable } from "node:stream";
import { createGunzip } from "node:zlib";
import { httpError } from "./auth/errors.js";

type CountedStream = PassThrough & { receivedEncodedLength?: number };

/**
 * Gunzips `payload` but ABORTS THE MOMENT the decompressed output passes `maxBytes`.
 *
 * Why: a tiny gzip file can expand a thousand-fold (a "zip bomb"). Checking the size
 * after decompressing would already be too late: we would have spent the CPU and memory.
 * zlib hands us output in small chunks (16 KB), so at most one chunk goes past the cap.
 *
 * Errors carry an HTTP status so the API answers clearly:
 *   413 payload_too_large  the output would exceed the cap
 *   400 invalid_gzip       corrupt, truncated or not gzip at all
 */
export function limitedGunzip(payload: Readable, maxBytes: number): Readable {
  const out: CountedStream = new PassThrough();
  out.receivedEncodedLength = 0; // Fastify checks this against the compressed size
  const gunzip = createGunzip();
  let total = 0;
  let failed = false;

  const fail = (err: Error) => {
    if (failed) return;
    failed = true;
    payload.unpipe(gunzip);
    // Discard the rest of the upload instead of destroying it: destroying the request
    // would close the socket before we can send our error reply.
    payload.resume();
    gunzip.destroy();
    out.destroy(err);
  };

  payload.on("data", (chunk: Buffer) => {
    out.receivedEncodedLength = (out.receivedEncodedLength ?? 0) + chunk.length;
  });
  payload.on("error", fail);

  gunzip.on("data", (chunk: Buffer) => {
    if (failed) return;
    total += chunk.length;
    if (total > maxBytes) {
      fail(
        httpError(
          413,
          "payload_too_large",
          "The decompressed request body is too large.",
          `The body may be at most ${maxBytes} bytes once decompressed. Send smaller batches.`,
        ),
      );
      return;
    }
    if (!out.write(chunk)) {
      gunzip.pause(); // respect backpressure: do not decompress faster than Fastify reads
      out.once("drain", () => gunzip.resume());
    }
  });
  gunzip.on("end", () => {
    if (!failed) out.end();
  });
  gunzip.on("error", () =>
    fail(httpError(400, "invalid_gzip", "The request body is not valid gzip data.", "Compress the JSON with gzip, or remove the Content-Encoding header.")),
  );

  payload.pipe(gunzip);
  return out;
}
