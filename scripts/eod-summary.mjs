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
import { fileURLToPath } from "node:url";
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

// ── conclusion: exactly 5 sentences, one job each (theme · impact · how · risk · tomorrow) ──
let TOPICS = [];
try { TOPICS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "topics.json"), "utf8")).map(([id, , re]) => [id, new RegExp(re, "i")]); } catch { /* none */ }
const topicCount = {};
for (const e of entries) for (const [id, re] of TOPICS) if (re.test(e.title + " " + e.what)) topicCount[id] = (topicCount[id] || 0) + 1;
const themes = Object.entries(topicCount).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t]) => t);
const proof = done.filter((e) => /(verified|tested|green|pass|smoke|curl|browser|on prod|\d+\/\d+)/i.test(e.what)).length;
const stripId = (t) => String(t).replace(/^[^:—]{2,32}:\s*/, "").replace(/\s*\(#?\d[^)]*\)/g, "").replace(/[.!?]+(\s|$)/g, ";$1").replace(/;\s*$/, "").slice(0, 90);
let c1, c2, c3, c4, c5;
if (!entries.length) {
  c1 = `No work was logged on ${date}.`;
  c2 = "No outcome to report.";
  c3 = "Either a rest day or unlogged work.";
  c4 = "No open threads or blockers exist for this date.";
  c5 = "If work happened, add it now with dlog so the record stays honest.";
} else {
  const big = done.find((e) => /(prod|deploy|merged|release|client|users?|deadline)/i.test(e.what)) || done[done.length - 1];
  c1 = `Day centred on ${themes.length ? themes.join(" and ") : (topRepos[0]?.[0] || "mixed work")}, mostly in ${topRepos.slice(0, 2).map(([r]) => r).join(" and ")}.`;
  c2 = big ? `Most important outcome: ${stripId(big.title)} (${big.repo}).` : "Nothing reached done; all work is still open.";
  c3 = `${byRepo.size > 4 ? "Scattered" : "Focused"} across ${byRepo.size} repo${byRepo.size === 1 ? "" : "s"}, ${done.length ? Math.round((proof / done.length) * 100) : 0}% of done work logged with proof.`;
  c4 = blocked.length ? `Biggest risk: ${stripId(blocked[blocked.length - 1].title)} is still blocked or waiting on a decision.`
    : open.length ? `Main open thread: ${stripId(open[open.length - 1].title)}.` : "No material risk; every logged thread closed.";
  const first = blocked[blocked.length - 1] || open[open.length - 1];
  c5 = first ? `Tomorrow, start with: ${stripId(first.next || first.title)}.` : "Tomorrow, pick the next item from the to-do list before opening anything new.";
}
const body = [
  "### 💡 Conclusion",
  [c1, c2, c3, c4, c5].map((x) => x.replace(/\s+/g, " ")).join(" "),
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
