# Uptime monitor

Watches my deployed apps and (later) shows their status and history as charts on a private dashboard.

**Status: proof of concept.** The checker works and runs every 30 minutes on GitHub Actions; results are shown on each run's page. Saving results and the dashboard come next.

## How a check works

`src/checker.ts` checks one site and decides:

| Result | Meaning |
|---|---|
| 🟢 Up | Answered 200 on the first try, within 5 s |
| 🟡 Woke up | Answered, but slowly or only after retrying: it was asleep (free Render apps sleep after 15 minutes) |
| 🔴 Down | Still failing after retrying every 15 s for 2 minutes |

Retrying matters: a sleeping Render app can answer a quick `502` before it wakes, which isn't really "down".

## Run it

Requires Node 20.

```bash
npm install
npm run check   # check every site in src/monitors.json now
npm test        # checker tests (fake clock, no internet needed)
```

## Schedule

`.github/workflows/check.yml` runs the check every 30 minutes, and by hand from **Actions → Uptime check → Run workflow**. In a private repo this uses about 1,490 of the 2,000 free GitHub Actions minutes a month.
