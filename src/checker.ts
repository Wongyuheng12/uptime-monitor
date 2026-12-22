// Checks one website and decides: Up, Woke up (it was asleep), or Down.
//
// Free hosting (like Render) puts apps to sleep after 15 minutes. A sleeping app can answer slowly while it
// wakes (10-60 s), or even fail at first (we've seen a quick "502" before it woke). So a failure isn't trusted
// straight away: the checker keeps retrying for up to 2 minutes, and only calls a site Down if it never answers.

export interface Monitor {
  name: string;
  url: string;
  /** The HTTP status that counts as healthy. Default 200. */
  expectStatus?: number;
}

/** 'up': answered quickly. 'woke': answered, but only slowly or after retries (it was asleep). 'down': never did. */
export type CheckStatus = 'up' | 'woke' | 'down';

export interface CheckResult {
  name: string;
  url: string;
  status: CheckStatus;
  /** The HTTP status of the last attempt, or null if there was no answer at all. */
  httpStatus: number | null;
  /** How long the whole check took, from the first try to the healthy answer (or giving up). */
  responseMs: number;
  /** How many tries it took. */
  attempts: number;
  /** Why the last try failed (only when status is 'down'). */
  error?: string;
  checkedAt: string;
}

export interface CheckOptions {
  /** Give up on one try after this long. */
  attemptTimeoutMs: number;
  /** Keep retrying until this long after the first try started. */
  giveUpAfterMs: number;
  /** Wait between tries. */
  retryDelayMs: number;
  /** An answer slower than this counts as 'woke' rather than 'up'. */
  slowMs: number;
}

export const DEFAULT_OPTIONS: CheckOptions = {
  attemptTimeoutMs: 60_000,
  giveUpAfterMs: 120_000,
  retryDelayMs: 15_000,
  slowMs: 5_000,
};

/** What the checker needs from the outside world, so tests can replace it. */
export interface CheckerDeps {
  fetch: (url: string, init: { signal: AbortSignal; redirect: 'follow' }) => Promise<{ status: number }>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const realDeps: CheckerDeps = {
  fetch: (url, init) => fetch(url, { ...init, headers: { 'User-Agent': 'uptime-monitor' } }),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** A short reason for a failed try, e.g. "HTTP 502", "No answer within 60 s", "Address not found". */
function describeError(error: unknown, timeoutMs: number): string {
  if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
    return `No answer within ${Math.round(timeoutMs / 1000)} s`;
  }
  const code = (error as { cause?: { code?: string } })?.cause?.code;
  if (code === 'ENOTFOUND') return 'Address not found (DNS)';
  if (code === 'ECONNREFUSED') return 'Connection refused';
  if (code?.startsWith('CERT_') || code === 'DEPTH_ZERO_SELF_SIGNED_CERT') return `SSL certificate problem (${code})`;
  return code ? `Connection failed (${code})` : error instanceof Error ? error.message : String(error);
}

export async function checkMonitor(
  monitor: Monitor,
  options: CheckOptions = DEFAULT_OPTIONS,
  deps: CheckerDeps = realDeps,
): Promise<CheckResult> {
  const expected = monitor.expectStatus ?? 200;
  const started = deps.now();
  let attempts = 0;
  let httpStatus: number | null = null;
  let error = '';

  for (;;) {
    attempts++;
    try {
      const response = await deps.fetch(monitor.url, {
        signal: AbortSignal.timeout(options.attemptTimeoutMs),
        redirect: 'follow',
      });
      httpStatus = response.status;
      if (response.status === expected) {
        const responseMs = deps.now() - started;
        const status: CheckStatus = attempts === 1 && responseMs < options.slowMs ? 'up' : 'woke';
        return { ...base(), status, httpStatus, responseMs, attempts };
      }
      error = `HTTP ${response.status}`;
    } catch (failure) {
      httpStatus = null;
      error = describeError(failure, options.attemptTimeoutMs);
    }

    if (deps.now() - started + options.retryDelayMs >= options.giveUpAfterMs) {
      return { ...base(), status: 'down', httpStatus, responseMs: deps.now() - started, attempts, error };
    }
    await deps.sleep(options.retryDelayMs);
  }

  function base() {
    return { name: monitor.name, url: monitor.url, checkedAt: new Date(started).toISOString() };
  }
}
