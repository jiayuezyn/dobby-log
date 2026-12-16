#!/usr/bin/env node
// eod-summary.mjs — scheduled EOD summarizer for dobby logs.
// Parses logs/YYYY-MM-DD.md entries and appends a mechanical "## EOD Summary — DATE"
// via `dlog eod --date DATE`. Idempotent: dlog refuses a second EOD for the same date.
//
// Usage:
//   node eod-summary.mjs [--date yesterday|YYYY-MM-DD] [--dry-run]
//
// Schedule it at 00:00 local time (cron / launchd / systemd timer) to close out the day that just ended.

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, LOGS, TZ } from "./lib.mjs";

// ── args ──
const argv = process.argv.slice(2);
const dateArg = (argv[argv.indexOf("--date") + 1] || "yesterday").trim();
const dryRun = argv.includes("--dry-run");

const today = new Date();
const myt = (d) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(d).reduce((a, x) => ((a[x.type] = x.value), a), {});
  return `${p.year}-${p.month}-${p.day}`;
};
const date = dateArg === "yesterday"
  ? myt(new Date(today.getTime() - 24 * 60 * 60 * 1000))
  : dateArg;
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error("bad --date: " + dateArg); process.exit(1); }

const file = join(LOGS, `${date}.md`);
if (!existsSync(file)) {
  console.log(`eod-summary: ${date}: no log file, nothing to summarize`);
  process.exit(0);
}

// ── parse entries (cut at any pre-existing EOD Summary) ──
let text = readFileSync(file, "utf8");
const eodAt = text.indexOf("## EOD Summary");
if (eodAt !== -1) text = text.slice(0, eodAt);

const entries = text.split(/^### /m).slice(1).flatMap((block) => {
  const head = block.match(/^(\d{1,2}:\d{2})\s*—\s*(.*)/);
  if (!head) return [];
  const field = (k) => (block.match(new RegExp("^" + k + ":\\s+(.*)$", "mi")) || [])[1] || "";
  const repo = (field("Repo") || ((head[2].match(/^([^:—]{2,32}):/) || [])[1] || head[2]).split(/[\/ ]/)[0]).trim();
  return [{
    time: head[1].padStart(5, "0"),
    title: head[2].trim(),
    status: (field("Status") || "done").toLowerCase(),
    what: field("What"),
    next: field("Next"),
    repo,
  }];
});

const isOpen = (e) => /^(in-progress|blocked|waiting-approval|dispatched)/.test(e.status);
const done = entries.filter((e) => !isOpen(e));
const open = entries.filter(isOpen);
const blocked = open.filter((e) => /^(blocked|waiting-approval)/.test(e.status));

const byRepo = new Map();
for (const e of entries) byRepo.set(e.repo, (byRepo.get(e.repo) || 0) + 1);
const topRepos = [...byRepo.entries()].sort((a, b) => b[1] - a[1]);
const repoLine = topRepos.slice(0, 4).map(([r, n]) => `${r} (${n})`).join(", ");

const line = (e, withWhat = true) =>
  `- ${e.repo}: ${e.title}${withWhat && e.what ? " — " + e.what.slice(0, 140) : ""}` +
  (e.next ? ` [next: ${e.next.slice(0, 120)}]` : "");

// ── conclusion: exactly 5 sentences (dlog warns otherwise) ──
let c1, c3, c4, c5;
if (!entries.length) {
  c1 = `No dobby entries were logged on ${date}, so the day closed with an empty ledger.`;
  c3 = "Nothing was marked done because nothing was recorded.";
  c4 = "No open threads, blocks or waiting-approvals exist for this date.";
  c5 = "If work happened but went unlogged, add it now with dlog so the diary stays complete.";
} else {
  c1 = `${entries.length} entr${entries.length === 1 ? "y" : "ies"} logged across ${byRepo.size} repo${byRepo.size === 1 ? "" : "s"}, first at ${entries[0].time} and last at ${entries[entries.length - 1].time} ${TZ}.`;
  c3 = done.length
    ? `${done.length} of ${entries.length} entries finished; headline: ${done[done.length - 1].title.slice(0, 100)}.`
    : "Zero entries reached done status; all work remains open.";
  c4 = open.length
    ? `${open.length} open thread${open.length === 1 ? "" : "s"} (${blocked.length} blocked/waiting-approval) carry into the next day; latest: ${open[open.length - 1].title.slice(0, 90)}.`
    : "No open threads remain — every logged item closed out the same day.";
  c5 = "Resume tomorrow with `dlog where` and the Carry Forward list above.";
}
const c2 = entries.length
  ? `Activity concentrated in ${repoLine || "one repo"}.`
  : "No repos were touched.";

const body = [
  "### 💡 Conclusion",
  [c1, c2, c3, c4, c5].join(" "),
  "",
  "### ✅ Done",
  done.length ? done.map((e) => line(e)).join("\n") : "- (none)",
  "",
  "### 🔄 Carry Forward",
  open.length ? open.map((e) => line(e)).join("\n") : "- (none)",
  "",
  "### 🔴 Blocked",
  blocked.length ? blocked.map((e) => line(e, false)).join("\n") : "- (none)",
].join("\n");

if (dryRun) {
  console.log(`--- EOD body for ${date} (dry run) ---\n${body}`);
  process.exit(0);
}

// ── write via dlog (refuses duplicate EOD for the same date) ──
const r = spawnSync("node", [join(ROOT, "scripts", "dlog.mjs"), "eod", "--date", date], {
  input: body, encoding: "utf8",
});
if (r.stderr?.trim()) process.stderr.write(r.stderr);
process.exit(r.status ?? 1);
