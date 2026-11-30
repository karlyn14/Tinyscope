// Wire format shared by the SDK and the server.
// Keep this package tiny: only schemas and limits, no logic.
import { z } from "zod";

export const LIMITS = {
  /** Max size of one request body in bytes. Applies to the compressed size AND to the size after gunzip. */
  MAX_BODY_BYTES: 1_000_000,
  MAX_EVENTS_PER_BATCH: 1000,
  MAX_MESSAGE_CHARS: 8192,
  MAX_ATTR_VALUE_CHARS: 1024,
  MAX_ATTRS: 32,
} as const;

export const LOG_LEVELS = ["DEBUG", "INFO", "WARN", "ERROR"] as const;
export const METRIC_KINDS = ["counter", "gauge", "histogram"] as const;

const eventId = z.string().uuid();
// Event time as reported by the application, in milliseconds since the Unix epoch.
const ts = z.number().int().positive();
const service = z.string().min(1).max(64);

const attrValue = z.union([
  z.string().max(LIMITS.MAX_ATTR_VALUE_CHARS),
  z.number(),
  z.boolean(),
]);
const attrs = z
  .record(z.string().min(1).max(64), attrValue)
  .refine((o) => Object.keys(o).length <= LIMITS.MAX_ATTRS, {
    message: `at most ${LIMITS.MAX_ATTRS} attributes`,
  });

export const LogEvent = z
  .object({
    type: z.literal("log"),
    event_id: eventId,
    ts,
    service,
    level: z.enum(LOG_LEVELS),
    message: z.string().min(1).max(LIMITS.MAX_MESSAGE_CHARS),
    attrs: attrs.optional(),
  })
  .strict();

export const MetricEvent = z
  .object({
    type: z.literal("metric"),
    event_id: eventId,
    ts,
    service,
    kind: z.enum(METRIC_KINDS),
    name: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]{0,127}$/),
    // counter: the increment (delta). gauge: current value. histogram: one observation.
    value: z.number().finite(),
    tags: z.record(z.string().min(1).max(64), z.string().max(128)).optional(),
  })
  .strict();

export const TelemetryEvent = z.discriminatedUnion("type", [LogEvent, MetricEvent]);

export const IngestBatch = z
  .object({
    events: z.array(TelemetryEvent).min(1).max(LIMITS.MAX_EVENTS_PER_BATCH),
  })
  .strict();

export type LogEventT = z.infer<typeof LogEvent>;
export type MetricEventT = z.infer<typeof MetricEvent>;
export type TelemetryEventT = z.infer<typeof TelemetryEvent>;
export type IngestBatchT = z.infer<typeof IngestBatch>;

export const LoginBody = z
  .object({
    email: z.string().email().max(254),
    // Upper bound stops someone making the server hash a huge string.
    password: z.string().min(1).max(256),
  })
  .strict();
export type LoginBodyT = z.infer<typeof LoginBody>;

export const CreateKeyBody = z
  .object({ name: z.string().trim().min(1).max(64) })
  .strict();
export type CreateKeyBodyT = z.infer<typeof CreateKeyBody>;
