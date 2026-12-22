import { describe, expect, it } from 'vitest';
import { checkMonitor, type CheckerDeps, type CheckOptions } from '../src/checker.js';

const options: CheckOptions = { attemptTimeoutMs: 60_000, giveUpAfterMs: 120_000, retryDelayMs: 15_000, slowMs: 5_000 };
const monitor = { name: 'App', url: 'https://app.example/health' };

/**
 * A pretend internet with a fake clock: each try takes `ms` and answers `status` (or throws `error`).
 * Waiting between tries also moves the fake clock, so tests run instantly.
 */
function fakeDeps(tries: ({ ms: number; status: number } | { ms: number; error: Error })[]): CheckerDeps & { calls: number } {
  let clock = 1_000_000;
  const deps = {
    calls: 0,
    now: () => clock,
    sleep: async (ms: number) => {
      clock += ms;
    },
    fetch: async () => {
      const next = tries[Math.min(deps.calls, tries.length - 1)];
      deps.calls++;
      clock += next.ms;
      if ('error' in next) throw next.error;
      return { status: next.status };
    },
  };
  return deps;
}

const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
const dnsError = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });

describe('checkMonitor', () => {
  it('is Up when the first try answers 200 quickly', async () => {
    const result = await checkMonitor(monitor, options, fakeDeps([{ ms: 180, status: 200 }]));
    expect(result).toMatchObject({ status: 'up', httpStatus: 200, responseMs: 180, attempts: 1 });
    expect(result.error).toBeUndefined();
  });

  it('is Woke up when the first try answers 200 but slowly (the app was asleep)', async () => {
    const result = await checkMonitor(monitor, options, fakeDeps([{ ms: 17_000, status: 200 }]));
    expect(result).toMatchObject({ status: 'woke', responseMs: 17_000, attempts: 1 });
  });

  it('is Woke up, not Down, when it fails at first and then answers (seen on Render: 502, then 200)', async () => {
    const deps = fakeDeps([
      { ms: 100, status: 502 },
      { ms: 17_000, status: 200 },
    ]);
    const result = await checkMonitor(monitor, options, deps);
    expect(result).toMatchObject({ status: 'woke', httpStatus: 200, attempts: 2 });
    expect(result.responseMs).toBe(100 + 15_000 + 17_000);
  });

  it('is Down when it keeps failing until it gives up after 2 minutes', async () => {
    const deps = fakeDeps([{ ms: 100, status: 503 }]);
    const result = await checkMonitor(monitor, options, deps);
    expect(result).toMatchObject({ status: 'down', httpStatus: 503, error: 'HTTP 503' });
    // Tries at about 0, 15, 30, ... s: never waits past the 2-minute limit.
    expect(deps.calls).toBe(8);
    expect(result.responseMs).toBeLessThanOrEqual(120_000);
  });

  it('explains timeouts and unknown addresses in plain words', async () => {
    const timedOut = await checkMonitor(monitor, options, fakeDeps([{ ms: 60_000, error: timeout }]));
    expect(timedOut).toMatchObject({ status: 'down', httpStatus: null, error: 'No answer within 60 s', attempts: 2 });

    const missing = await checkMonitor(monitor, options, fakeDeps([{ ms: 50, error: dnsError }]));
    expect(missing).toMatchObject({ status: 'down', error: 'Address not found (DNS)' });
  });

  it('accepts another expected status', async () => {
    const result = await checkMonitor({ ...monitor, expectStatus: 204 }, options, fakeDeps([{ ms: 90, status: 204 }]));
    expect(result.status).toBe('up');
  });
});
