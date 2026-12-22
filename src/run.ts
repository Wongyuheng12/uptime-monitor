// Checks every monitor in monitors.json at the same time and prints the results.
// GitHub Actions runs this every 30 minutes; the results also appear on the run's summary page.
// (POC: results are printed only. Saving them to a database for the dashboard comes in task 6.)

import { appendFileSync } from 'node:fs';
import { checkMonitor, type CheckResult, type Monitor } from './checker.js';
import monitors from './monitors.json' with { type: 'json' };

const ICONS = { up: '🟢 Up', woke: '🟡 Woke up', down: '🔴 Down' } as const;

function asTable(results: CheckResult[]): string {
  const rows = results.map(
    (r) =>
      `| ${r.name} | ${ICONS[r.status]} | ${r.httpStatus ?? '-'} | ${(r.responseMs / 1000).toFixed(2)} s | ${r.attempts} | ${r.error ?? ''} |`,
  );
  return ['| Site | Status | HTTP | Time | Tries | Error |', '|---|---|---|---|---|---|', ...rows].join('\n');
}

const results = await Promise.all((monitors as Monitor[]).map((monitor) => checkMonitor(monitor)));

console.log(asTable(results));
console.log(JSON.stringify(results, null, 2));

// On GitHub Actions, show the table on the run's page.
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Uptime check ${new Date().toISOString()}\n\n${asTable(results)}\n`);
}

// A site being down is a result, not a failure of this job, so the run always ends successfully.
