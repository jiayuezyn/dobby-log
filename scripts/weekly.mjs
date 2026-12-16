#!/usr/bin/env node
// dlog weekly — prompt-pattern rollup + growth profile. Stdlib only, no LLM.
//   node weekly.mjs [--no-save]     # analyzes last 7d, compares to previous 7d
//   appends snapshot to logs/growth.jsonl, rewrites profile.md scores section
//
// Prompt-pattern taxonomy (keyword rules over title+what+why):
//   ui · meta (orchestration/self-tooling) · domain · fix (rework) · plan · thrash (stop/park/tangle)
// Growth metrics: untested, corrections, waiting-approval, dispatch close-rate, planning, list-size, after-midnight
import { existsSync, readdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = process.env.DOBBY_HOME || join(dirname(fileURLToPath(import.meta.url)), "..");
const LOGS = join(ROOT, "logs");
const PROFILE = join(ROOT, "profile.md");
const GROWTH = join(LOGS, "growth.jsonl");
const TOPICS_FILE = join(dirname(fileURLToPath(import.meta.url)), "topics.json");
const noSave = process.argv.includes("--no-save");

const field = (block, k) => (block.match(new RegExp("^" + k + ":\\s+(.*)$", "mi")) || [])[1] || "";

function parse(files) {
  const out = [];
  for (const f of files) {
    const date = f.slice(5, 10);
    for (const block of readFileSync(join(LOGS, f), "utf8").split(/^### /m).slice(1)) {
      const head = block.match(/^(\d{1,2}:\d{2})\s*—\s*(.*)/); if (!head) continue;
      const title = head[2];
      const repo = (field(block, "Repo") || ((title.match(/^([^:—]{2,32}):/) || [])[1] || "")).split(/[\/ ]/)[0].trim().toLowerCase() || "?";
      const what = field(block, "What"), why = field(block, "Why");
      const statusRaw = (field(block, "Status") || "").toLowerCase();
      const hay = (title + " " + what + " " + why).toLowerCase();
      out.push({
        date, hour: +head[1].split(":")[0] || 0, repo, title, what, why, statusRaw,
        status: statusRaw.replace(/\s*\(.*$/, "").trim(),
        // patterns
        ui: /(^|[^a-z])(ui|design|glass|tooltip|sidebar|css|font|theme|layout|kanban|dashboard|page|view|modal)/.test(hay),
        meta: /(^|[^a-z])(dispatch|report|packet|dlog|dobby|orchestr|worker|worktree|trace|dashboard build)/.test(hay) || repo === "dobby" || repo === "dev-local",
        fix: /(^|[^a-z])(fix|bug|correction|smoke|stuck|fail|404|p2022|debug|wrong var|not exist|resync)/.test(hay),
        plan: /(^|[^a-z])(prd|roadmap|mini-prd|spec\b|concepts|plan doc|plan v)/.test(hay),
        thrash: /(^|[^a-z])(stop all|asked to stop|too tangled|fresh session|defer|not now|lost from main|accidental)/.test(hay),
        ext: /(^|[^a-z])(vendor|client|external|contract|invoice|quotation|waiting (on|for))/.test(hay),
        untested: /untested|not run|not merged|uncommitted/.test(statusRaw),
        correction: /correction/.test(title.toLowerCase()),
        waiting: statusRaw.startsWith("waiting-approval") || statusRaw === "needs-approval",
        blocked: statusRaw.startsWith("blocked"),
        dispatched: statusRaw.startsWith("dispatched"),
        listItems: Math.max(0, (what.match(/;/g) || []).length) + ((why.match(/\b(\d+)[- ]item\b/) || [0, 0])[1] | 0),
        afterMidnight: (+head[1].split(":")[0] || 0) < 4,
      });
    }
  }
  return out;
}

function stats(es) {
  const dispatchOpen = es.filter((e) => e.dispatched).length;
  const dispatchReports = es.filter((e) => /^\[report/.test(e.title.toLowerCase())).length;
  return {
    entries: es.length,
    ui: es.filter((e) => e.ui).length,
    meta: es.filter((e) => e.meta).length,
    domain: es.filter((e) => !e.ui && !e.meta).length,
    fix: es.filter((e) => e.fix).length,
    plan: es.filter((e) => e.plan).length,
    thrash: es.filter((e) => e.thrash).length,
    ext: es.filter((e) => e.ext).length,
    untested: es.filter((e) => e.untested).length,
    corrections: es.filter((e) => e.correction).length,
    waiting: es.filter((e) => e.waiting).length,
    blocked: es.filter((e) => e.blocked).length,
    dispatches: dispatchOpen,
    dispatchClosed: dispatchReports,
    listAvg: es.length ? +(es.reduce((s, e) => s + e.listItems, 0) / es.length).toFixed(1) : 0,
    lateNight: es.filter((e) => e.afterMidnight).length,
  };
}

const all = existsSync(LOGS) ? readdirSync(LOGS).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort() : [];
if (!all.length) { console.log("no logs"); process.exit(0); }
const thisWeek = all.slice(-7), prevWeek = all.slice(-14, -7);
const cur = stats(parse(thisWeek)), prev = prevWeek.length ? stats(parse(prevWeek)) : null;
const today = thisWeek[thisWeek.length - 1].slice(5, 10);

const arrow = (a, b, goodDown) => {
  if (b == null) return "";
  const d = a - b;
  if (d === 0) return " =";
  const good = goodDown ? d < 0 : d > 0;
  return ` (${good ? "↑" : "↓"}${Math.abs(d)} vs prev wk)`;
};

console.log(`# weekly growth — ${thisWeek[0].slice(5, 10)}→${today} · ${cur.entries} entries\n`);

console.log("## PROMPT PATTERNS");
const pct = (n) => cur.entries ? Math.round((n / cur.entries) * 100) : 0;
for (const [k, v, good] of [
  ["ui asks", cur.ui, false], ["meta/self-tooling", cur.meta, false], ["domain work", cur.domain, true],
  ["fix/rework", cur.fix, false], ["planning", cur.plan, true], ["thrash/stop/park", cur.thrash, false], ["external deps", cur.ext, false],
]) console.log(`${k.padEnd(20)} ${String(v).padStart(3)} (${pct(v)}%)${arrow(v, prev?.[k], good)}`);

console.log("\n## GROWTH METRICS (goal in brackets)");
for (const [k, v, goal, goodDown] of [
  ["shipped untested", cur.untested, "0", true], ["corrections", cur.corrections, "0", true],
  ["waiting-approval", cur.waiting, "→0", true], ["blocked", cur.blocked, "→0", true],
  ["dispatch closed", cur.dispatchClosed, "> opened", false],
  ["avg list size", cur.listAvg, "≤3", true], ["after-midnight entries", cur.lateNight, "awareness", true],
]) console.log(`${k.padEnd(22)} ${String(v).padStart(4)}   [${goal}]${arrow(v, prev?.[k], goodDown)}`);

console.log("\n## BEHAVIOUR CONCLUSION");
const concl = [];
if (cur.ui / Math.max(1, cur.entries) > 0.15) concl.push("UI-heavy week — aesthetic churn riding on product needs");
if (cur.meta / Math.max(1, cur.entries) > 0.15) concl.push("meta/orchestration pull — strength, but timebox it");
if (cur.fix > cur.plan * 3) concl.push("rework >> planning — spec debt, write the PRD");
if (cur.untested > 0) concl.push(`${cur.untested} shipped-unverified — done≠verified this week`);
if (cur.waiting > 3) concl.push(`${cur.waiting} decision gates opened on you — batch-answer them`);
if (cur.listAvg > 3) concl.push(`avg list size ${cur.listAvg} — brain-dump prompts, rank to 3`);
if (cur.lateNight > 5) concl.push(`${cur.lateNight} after-midnight entries — risk zone for untested pushes`);
// topic coverage: entries matching no known topic = new patterns the graph can't see
try {
  const TOPICS = JSON.parse(readFileSync(TOPICS_FILE, "utf8")).map(([id, g, re]) => [id, g, new RegExp(re)]);
  const thisWeekEntries = parse(thisWeek);
  const hay = (e) => (e.title + " " + e.what + " " + e.why + " " + e.next).toLowerCase();
  const uncovered = thisWeekEntries.filter((e) => !TOPICS.some(([, , re]) => re.test(hay(e))));
  const uncPct = thisWeekEntries.length ? Math.round((uncovered.length / thisWeekEntries.length) * 100) : 0;
  if (uncPct > 15 && thisWeekEntries.length >= 10) {
    concl.push(`${uncPct}% of entries match NO known topic — new patterns the graph can't see; extend scripts/topics.json (e.g. "${(uncovered[0]?.title || "").slice(0, 60)}")`);
  }
} catch { /* topics.json missing — skip coverage */ }
console.log(concl.length ? concl.map((c) => "- " + c).join("\n") : "- clean week — patterns healthy");

// ── save ──
if (!noSave) {
  const snap = { week_end: today, ...cur };
  appendFileSync(GROWTH, JSON.stringify(snap) + "\n");
  // rewrite profile.md scores section (marker-based)
  const scores = [
    `| week | entries | untested | corrections | waiting | blocked | plan | thrash | listAvg | lateNight |`,
    `|---|---|---|---|---|---|---|---|---|---|`,
  ];
  const snaps = existsSync(GROWTH) ? readFileSync(GROWTH, "utf8").trim().split("\n").filter(Boolean).slice(-12).map((l) => JSON.parse(l)) : [];
  for (const s of snaps) scores.push(`| ${s.week_end} | ${s.entries} | ${s.untested} | ${s.corrections} | ${s.waiting} | ${s.blocked} | ${s.plan} | ${s.thrash} | ${s.listAvg} | ${s.lateNight} |`);
  let md = existsSync(PROFILE) ? readFileSync(PROFILE, "utf8") : `# Dobby growth profile\n\n<!-- weekly.mjs rewrites everything between GROWTH:BEGIN/END -->\n\nStatic sections (archetype, goals) are hand-edited. Scores below are auto.\n`;
  const begin = "<!-- GROWTH:BEGIN -->", end = "<!-- GROWTH:END -->";
  const block = `${begin}\n\n## Weekly scores\n\n${scores.join("\n")}\n\n${end}`;
  md = md.includes(begin) ? md.replace(new RegExp(`${begin}[\\s\\S]*?${end}`), block) : md + "\n" + block;
  writeFileSync(PROFILE, md);
  console.log(`\nsaved: logs/growth.jsonl +1, profile.md updated`);
}
