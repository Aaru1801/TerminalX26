// Caps shared by the server, the web app and the docs.
export const LIMITS = {
  taskTextChars: 4000,
  logLineChars: 2000,
  logLinesPerTask: 500,
  resultChars: 20_000,
  tasksKept: 200,
  /** Queued tasks waiting at once. More is refused with 429 so the list cannot grow without bound. */
  tasksQueuedMax: 100,
  fileBytes: 25 * 1024 * 1024,
  filesPerTask: 20,
  fileNameChars: 120,
  /** Default total storage cap in bytes (CONDUIT_MAX_STORAGE_MB overrides). */
  storageBytes: 500 * 1024 * 1024,
  jsonBodyBytes: 32 * 1024,
  workerMessageBytes: 256 * 1024,
  wsTicketTtlMs: 30_000,
  heartbeatMs: 3000,
  workerSilentMs: 12_000,
  taskTimeoutMs: 15 * 60 * 1000,
  deliveryTimeoutMs: 60_000,
} as const;
