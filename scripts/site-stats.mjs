#!/usr/bin/env node
// Prints the SeekPlay site report from the first-party counter.
//
// Usage:
//   STATS_TOKEN=... npm run stats
//   npm run stats -- --days 7
//
// The token is the STATS_TOKEN secret set with `npx wrangler secret put STATS_TOKEN`.
// It can also be stored in .stats-token.local (git-ignored) as STATS_TOKEN=...

import { readFileSync } from "node:fs";

const SITE = "https://seekplay.nxxgfwcycvvioyn07.workers.dev";

function readToken() {
  if (process.env.STATS_TOKEN) return process.env.STATS_TOKEN.trim();
  try {
    const file = readFileSync(new URL("../.stats-token.local", import.meta.url), "utf8");
    const match = file.match(/STATS_TOKEN\s*=\s*(\S+)/);
    if (match) return match[1];
  } catch (error) {
    /* fall through to the error below */
  }
  console.error("Missing STATS_TOKEN. Set the environment variable or put STATS_TOKEN=... in .stats-token.local.");
  process.exit(1);
}

const daysArg = process.argv.indexOf("--days");
const days = daysArg !== -1 ? Number(process.argv[daysArg + 1]) || 30 : 30;
const token = readToken();

const response = await fetch(`${SITE}/api/stats?days=${days}`, {
  headers: { authorization: `Bearer ${token}` },
});

if (!response.ok) {
  console.error(`Request failed: HTTP ${response.status}`);
  process.exit(1);
}

const report = await response.json();

console.log(`SeekPlay site report — last ${report.days} days`);
console.log(`Page views: ${report.total}`);

if (report.daily.length) {
  console.log("\nDaily");
  for (const row of report.daily) console.log(`  ${row.day}  ${String(row.views).padStart(6)}`);
}

if (report.pages.length) {
  console.log("\nPages");
  for (const row of report.pages) console.log(`  ${String(row.views).padStart(6)}  ${row.path}`);
}

if (report.referrers.length) {
  console.log("\nReferrers");
  for (const row of report.referrers) console.log(`  ${String(row.views).padStart(6)}  ${row.referrer}`);
} else {
  console.log("\nReferrers\n  (none yet)");
}
