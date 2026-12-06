/**
 * Crash reporting architecture. VYNR has no crash-reporting account yet, so
 * the default sink keeps the last few scrubbed reports on the phone (shown in
 * Privacy, never uploaded). When the owner chooses a provider, implement
 * `CrashSink` for it and call `setCrashSink` at startup; the scrubbing and
 * the global handler stay the same. Nothing identifying ever leaves the
 * scrubber: no tokens, file paths, image data, coordinates or emails.
 */
export interface CrashReport {
  at: number;
  name: string;
  message: string;
  stack: string | null;
  fatal: boolean;
  context: string | null;
}

export interface CrashSink {
  capture(report: CrashReport): void;
}

const MAX_KEPT = 10;
const recent: CrashReport[] = [];

const memorySink: CrashSink = {
  capture(r) {
    recent.push(r);
    if (recent.length > MAX_KEPT) recent.shift();
  },
};

let sink: CrashSink = memorySink;

export function setCrashSink(next: CrashSink | null): void {
  sink = next ?? memorySink;
}

export function recentCrashes(): readonly CrashReport[] {
  return recent;
}

/** Removes anything that could identify a player or leak a secret from crash text. */
export function scrub(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9_\-.]+/g, 'Bearer [token]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[id]')
    .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[data]')
    .replace(/(file|content|ph|assets-library):\/\/[^\s)'"]+/gi, '[file]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/-?\d{1,3}\.\d{4,},\s*-?\d{1,3}\.\d{4,}/g, '[coords]')
    .slice(0, 4000);
}

export function reportError(error: unknown, opts: { fatal?: boolean; context?: string } = {}): void {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    sink.capture({
      at: Date.now(),
      name: e.name,
      message: scrub(e.message),
      stack: e.stack ? scrub(e.stack) : null,
      fatal: opts.fatal ?? false,
      context: opts.context ?? null,
    });
  } catch {
    // Reporting must never crash the app.
  }
}

interface ErrorUtilsLike {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

/** Routes uncaught JS errors through the scrubber, then to React Native's default handler. */
export function installGlobalHandler(errorUtils: ErrorUtilsLike | undefined = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils): boolean {
  if (!errorUtils) return false;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    reportError(error, { fatal: !!isFatal, context: 'global' });
    previous(error, isFatal);
  });
  return true;
}
