#!/usr/bin/env node
// dlog digest — read view over the diary. No LLM, stdlib only.
//   node digest.mjs [--days N] [--all]
// Cards: OPEN (next steps) · BLOCKS · LOOPS (repeated NEXT = carry-forward leak) · HABITS
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { TZ } from "./lib.mjs";
import { fileURLToPath } from "node:url";

const ROOT = process.env.DOBBY_HOME || join(dirname(fileURLToPath(import.meta.url)), "..");
const LOGS = join(ROOT, "logs");

const argv = process.argv.slice(2);
const days = (() => { const i = argv.indexOf("--days"); return i >= 0 ? +argv[i + 1] : null; })();
const all = argv.includes("--all");

// ── parse ──
const files = existsSync(LOGS)
  ? readdirSync(LOGS).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort()
  : [];
const picked = all || !days ? files : files.slice(-days);

const field = (block, k) => (block.match(new RegExp("^" + k + ":\\s+(.*)$", "mi")) || [])[1] || "";
const entries = [];
for (const f of picked) {
  const date = f.slice(5, 10);
  for (const block of readFileSync(join(LOGS, f), "utf8").split(/^### /m).slice(1)) {
    const head = block.match(/^(\d{1,2}:\d{2})\s*—\s*(.*)/); if (!head) continue;
    const statusRaw = field(block, "Status") || "note";
    const title = head[2];
    const repo = (field(block, "Repo")
      || ((title.match(/^([^:—]{2,32}):/) || [])[1] || "")).split(/[\/ ]/)[0].trim()
      || "?";
    entries.push({
      date, time: head[1].padStart(5, "0"), hour: +head[1].split(":")[0] || 0,
      title,
      what: field(block, "What"), why: field(block, "Why"), next: field(block, "Next"),
      repo: repo.toLowerCase(),
      agent: (field(block, "Agent") || "?").toLowerCase().trim(),
      status: statusRaw.toLowerCase().replace(/\s*\(.*$/, "").trim(),
      statusRaw: statusRaw.toLowerCase(),
    });
  }
}

const OPEN = new Set(["in-progress", "blocked", "waiting-approval", "dispatched", "investigating", "needs-approval"]);
const open = entries.filter((e) => OPEN.has(e.status));
const done = entries.filter((e) => e.status === "done" || e.status === "answered" || e.status === "approved");
const blocked = entries.filter((e) => e.status === "blocked");
const untested = entries.filter((e) => /untested|not run|not run live|untested on live/.test(e.statusRaw));
const uncommitted = entries.filter((e) => /uncommitted|not merged|pushed; pr not|not committed/.test(e.statusRaw));

const countBy = (arr, key) => { const m = new Map(); for (const x of arr) { const k = key(x); m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 7).join(" ");

// latest entry per repo+title-norm for open threads
const latest = new Map();
for (const e of entries) {
  const k = e.repo + "|" + norm(e.title);
  const prev = latest.get(k);
  if (!prev || (e.date + e.time) > (prev.date + prev.time)) latest.set(k, e);
}
const openThreads = [...latest.values()].filter((e) => OPEN.has(e.status)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

// LOOP detection: same normalized NEXT within same repo appearing on >=2 distinct dates
const nextLoops = new Map();
for (const e of entries) {
  if (!e.next) continue;
  const k = e.repo + "|" + norm(e.next);
  const rec = nextLoops.get(k) || { dates: new Set(), sample: e.next, repo: e.repo, count: 0 };
  rec.dates.add(e.date); rec.count++; nextLoops.set(k, rec);
}
const loops = [...nextLoops.values()].filter((r) => r.dates.size >= 2).sort((a, b) => b.dates.size - a.dates.size || b.count - a.count);

// hours histogram (2h buckets)
const hours = new Array(12).fill(0);
for (const e of entries) hours[Math.floor(e.hour / 2) % 12]++;

const byRepo = countBy(entries, (e) => e.repo);
const byAgent = countBy(entries, (e) => e.agent);

// ── print ──
const t = (s, n = 110) => (s || "").replace(/\s+/g, " ").trim().slice(0, n);
console.log(`# dobby digest — ${picked[0]?.slice(5, 10) ?? "?"}→${picked[picked.length - 1]?.slice(5, 10) ?? "?"} · ${entries.length} entries · ${done.length} done · ${open.length} open\n`);

console.log(`## OPEN — next steps (${openThreads.length} threads)\n`);
for (const e of openThreads) console.log(`${e.repo.slice(0, 18).padEnd(18)} ${e.date} ${e.status.padEnd(16)} ${t(e.next || e.title, 95)}`);

console.log(`\n## BLOCKS (${blocked.length})\n`);
if (!blocked.length) console.log("none logged");
const blockedByRepo = countBy(blocked, (e) => e.repo);
for (const [repo, n] of blockedByRepo) {
  console.log(`${repo.padEnd(18)} x${n}`);
  for (const e of blocked.filter((x) => x.repo === repo).slice(-3)) console.log(`  ${e.date}  ${t(e.what || e.why || e.title, 100)}`);
}

console.log(`\n## LOOPS — same NEXT on 2+ days (never carried through?)\n`);
if (!loops.length) console.log("none — good, NEXTs get closed");
for (const r of loops.slice(0, 15)) console.log(`x${r.count} on ${r.dates.size} days  ${r.repo.padEnd(14)} ${t(r.sample, 90)}`);

console.log(`\n## HABITS\n`);
console.log(`repos (top 12): ${byRepo.slice(0, 12).map(([r, n]) => `${r}:${n}`).join(" · ")}`);
console.log(`agents: ${byAgent.map(([a, n]) => `${a}:${n}`).join(" · ")}`);
console.log(`status mix: done ${done.length} · in-progress ${open.filter((e) => e.status === "in-progress").length} · waiting-approval ${open.filter((e) => e.status === "waiting-approval").length} · dispatched ${open.filter((e) => e.status === "dispatched").length} · blocked ${blocked.length}`);
console.log(`shipped-untested flags: ${untested.length} · shipped-uncommitted flags: ${uncommitted.length}`);
const active = hours.map((n, i) => [i * 2, n]).filter(([, n]) => n);
const peak = active.sort((a, b) => b[1] - a[1])[0];
console.log(`log hours (2h buckets): ${active.map(([h, n]) => `${String(h).padStart(2, "0")}h:${n}`).join("  ")}${peak ? `\npeak: ${peak[0]}h (work likely ${peak[0]}:00-${peak[0] + 2}:00 ${TZ})` : ""}`);
console.log(`oldest still-open: ${openThreads.slice(0, 3).map((e) => `${e.repo} (${e.date})`).join(", ") || "none"}`);
