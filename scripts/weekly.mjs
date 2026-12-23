#!/usr/bin/env node
// dlog weekly — growth coach. Stdlib only, no LLM. Pure function of logs/*.md + scripts/topics.json + profile.md goals.
//   node weekly.mjs              # print the coach report, save weekly snapshot, rewrite profile.md scores, write report files
//   node weekly.mjs --no-save    # print only
//   node weekly.mjs --report     # write logs/growth-report.json + logs/wins.json only (no snapshot, no print) — used by build_dashboard.py
//
// Windows are calendar days in the configured timezone: this week = last 7 days incl. today, prev = the 7 before.
// Outputs
//   logs/growth.jsonl        one snapshot per week (re-running inside 6 days replaces the last row, never duplicates)
//   logs/growth-report.json  the coach report the dashboard renders (headline, strength, stretch, experiment, skills, wins)
//   logs/wins.json           resume bank: every done entry with proof (numbers / before→after / verified), scored, all history
//   profile.md               GROWTH:BEGIN/END block — scores table + latest coach notes + top resume bullets
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOGS, ROOT, ymd } from "./lib.mjs";

const PROFILE = join(ROOT, "profile.md");
const GROWTH = join(LOGS, "growth.jsonl");
const REPORT = join(LOGS, "growth-report.json");
const WINS = join(LOGS, "wins.json");
const TOPICS_FILE = join(dirname(fileURLToPath(import.meta.url)), "topics.json");
const argv = process.argv.slice(2);
const reportOnly = argv.includes("--report");
const noSave = argv.includes("--no-save") || reportOnly;

// ── taxonomy (single source: dashboard reads the report instead of re-deriving) ──
const RX = {
  ui: /(^|[^a-z])(ui|design|tooltip|sidebar|css|font|theme|layout|kanban|dashboard|modal|frontend|glass)/,
  meta: /(^|[^a-z])(dispatch|packet|dlog|dobby|orchestr|worker|worktree|skill|hook|mcp|digest)/,
  fix: /(^|[^a-z])(fix|bug|hotfix|regression|revert|rework|broken|crash|repair|stuck|404|p2022)/,
  plan: /(^|[^a-z])(prd|spec\b|roadmap|plan doc|mini-prd|design doc|proposal|estimate|adr\b|decision record)/,
  thrash: /(stop all|asked to stop|too tangled|fresh session|abandon|scrapped|rolled back|lost from main|accidental)/,
  ext: /(^|[^a-z])(vendor|client|external|contract|invoice|quotation|waiting (on|for))/,
  // proof that "done" was actually checked — tests, browser, prod, numbers from a real run
  verified: /(verified|tested|tests? (green|pass)|\d+\/\d+ (pass|green|ok)|\bgreen\b|smoke|tsc clean|vitest|playwright|curl|200 ok|in (the )?browser|on prod|prod check|e2e|checked live|deployed and)/,
  untested: /(untested|unverified|not (yet )?(tested|verified|run|merged|pushed|deployed)|uncommitted|needs? (a )?(test|check)|did not run)/,
  correction: /(correction|reverted|wrong (var|value|env|file)|redo|mistake|regress|rolled back|misread)/,
};
// number-bearing phrase = resume signal: 1.3s→0.32s, 513→273, 97/97, 55%, 8,175 rows, 3x
const NUM = /(\d[\d,.]*\s?(ms|s|%|x|k|m|rows|tasks|tests|checks|users|repos|prs?|files|lines|entries|fixes)\b|\d[\d,.]*\s?(→|->)\s?\d|\d+\/\d+|\d+%|\b\d{2,}[\d,]*\b)/gi;

const field = (block, k) => (block.match(new RegExp("^" + k + ":\\s+(.*)$", "mi")) || [])[1] || "";
const DAY_MS = 864e5;
const TODAY = /^\d{4}-\d{2}-\d{2}$/.test(process.env.DLOG_TODAY || "") ? process.env.DLOG_TODAY : ymd(); // DLOG_TODAY pins "today" (demo builds)
const ageDays = (d) => Math.round((Date.parse(TODAY + "T00:00:00Z") - Date.parse(d + "T00:00:00Z")) / DAY_MS);
const isoWeek = (d) => { const x = new Date(d + "T00:00:00Z"); const day = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - day); return x.toISOString().slice(0, 10); }; // monday

let TOPICS = [];
try { TOPICS = JSON.parse(readFileSync(TOPICS_FILE, "utf8")).map(([id, g, re]) => [id, g, new RegExp(re, "i")]); } catch { /* no topics */ }
// topic group → the skill line a recruiter reads
const SKILL = {
  product: "Product engineering", infra: "Platform & infra", business: "Delivery & client ops",
  meta: "Agent systems & tooling", growth: "Planning & communication", personal: "Side projects",
};

function parse(files) {
  const out = [];
  for (const f of files) {
    const date = f.slice(0, 10);
    let text = readFileSync(join(LOGS, f), "utf8");
    const eod = text.indexOf("## EOD Summary"); if (eod !== -1) text = text.slice(0, eod);
    for (const block of text.split(/^### /m).slice(1)) {
      const head = block.match(/^(\d{1,2}:\d{2})\s*—\s*(.*)/); if (!head) continue;
      const title = head[2].trim();
      const agent = field(block, "Agent").toLowerCase();
      if (/^(sweep|git-import)$/.test(agent)) continue; // bookkeeping, not work
      const repo = (field(block, "Repo") || ((title.match(/^([^:—]{2,32}):/) || [])[1] || "")).split(/[\/ ]/)[0].trim().toLowerCase() || "general";
      const what = field(block, "What"), why = field(block, "Why"), next = field(block, "Next");
      const status = (field(block, "Status") || "done").toLowerCase().replace(/\s*\(.*$/, "").trim();
      const hay = (title + " " + what + " " + why).toLowerCase();
      const proof = (title + " " + what).toLowerCase();
      const nums = (what.match(NUM) || []).length;
      out.push({
        date, time: head[1].padStart(5, "0"), hour: +head[1].split(":")[0] || 0, repo, title, what, why, next, status,
        done: status.startsWith("done"),
        open: /^(in-progress|blocked|waiting-approval|needs-approval|dispatched)/.test(status),
        topics: TOPICS.filter(([, , re]) => re.test(hay + " " + next.toLowerCase())).map(([id]) => id),
        ui: RX.ui.test(hay), meta: RX.meta.test(hay) || repo === "dobby", fix: RX.fix.test(hay), plan: RX.plan.test(hay),
        thrash: RX.thrash.test(hay), ext: RX.ext.test(hay),
        verified: RX.verified.test(proof), untested: RX.untested.test(proof + " " + status + " " + next.toLowerCase()),
        correction: RX.correction.test(proof),
        waiting: /^(waiting-approval|needs-approval)/.test(status), blocked: status.startsWith("blocked"),
        nums, noWhy: why.trim().length < 8, late: (+head[1].split(":")[0] || 0) < 4,
      });
    }
  }
  return out;
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
function stats(es) {
  const done = es.filter((e) => e.done);
  const by = {}; es.forEach((e) => { by[e.repo] = (by[e.repo] || 0) + 1; });
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]);
  return {
    entries: es.length, done: done.length,
    ui: es.filter((e) => e.ui).length, meta: es.filter((e) => e.meta).length, domain: es.filter((e) => !e.ui && !e.meta).length,
    fix: es.filter((e) => e.fix).length, plan: es.filter((e) => e.plan).length, thrash: es.filter((e) => e.thrash).length, ext: es.filter((e) => e.ext).length,
    verifiedPct: pct(done.filter((e) => e.verified).length, done.length),
    untested: done.filter((e) => e.untested && !e.verified).length,
    corrections: es.filter((e) => e.correction).length,
    waiting: es.filter((e) => e.waiting).length, blocked: es.filter((e) => e.blocked).length,
    numbersPct: pct(done.filter((e) => e.nums > 0).length, done.length),
    whyPct: pct(es.filter((e) => !e.noWhy).length, es.length),
    repos: top.length, focusRepo: top[0]?.[0] || null, focusPct: pct(top[0]?.[1] || 0, es.length),
    lateNight: es.filter((e) => e.late).length,
    activeDays: new Set(es.map((e) => e.date)).size,
  };
}

const files = existsSync(LOGS) ? readdirSync(LOGS).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort() : [];
if (!files.length) { if (!reportOnly) console.log("no logs"); process.exit(0); }
const ALL = parse(files);
const WK = ALL.filter((e) => ageDays(e.date) >= 0 && ageDays(e.date) < 7);
const PW = ALL.filter((e) => ageDays(e.date) >= 7 && ageDays(e.date) < 14);
const cur = stats(WK), prev = PW.length ? stats(PW) : null;

// ── skills: per topic depth + 4-week trend ──
const skills = TOPICS.map(([id, g]) => {
  const es = ALL.filter((e) => e.topics.includes(id));
  const recent = es.filter((e) => ageDays(e.date) < 28).length, before = es.filter((e) => ageDays(e.date) >= 28 && ageDays(e.date) < 56).length;
  const trend = recent >= 4 && recent >= before * 1.5 ? "growing" : before >= 4 && recent <= before * 0.5 ? "fading" : recent ? "steady" : "dormant";
  const done = es.filter((e) => e.done);
  return {
    id, group: g, skill: SKILL[g] || g, entries: es.length, weeks: new Set(es.map((e) => isoWeek(e.date))).size,
    recent, before, trend, donePct: pct(done.length, es.length), fixPct: pct(es.filter((e) => e.fix).length, es.length),
    verifiedPct: pct(done.filter((e) => e.verified).length, done.length),
    first: es[0]?.date || null, last: es[es.length - 1]?.date || null,
  };
}).filter((s) => s.entries);
const areas = Object.values(skills.reduce((m, s) => {
  const a = (m[s.skill] ||= { skill: s.skill, entries: 0, recent: 0, before: 0, topics: [] });
  a.entries += s.entries; a.recent += s.recent; a.before += s.before; a.topics.push(s.id); return m;
}, {})).map((a) => ({ ...a, trendPct: a.before ? Math.round(((a.recent - a.before) / a.before) * 100) : null })).sort((a, b) => b.recent - a.recent);
const uncovered = WK.filter((e) => !e.topics.length);

// ── wins: resume bank (all history). Proof = numbers in What, or verified, on a done entry that is not self-tooling ──
const bareTitle = (t) => t.replace(/^[^:—]{2,32}:\s*/, "");
const wins = ALL.filter((e) => e.done && !e.meta && (e.nums > 0 || e.verified) && e.what.length > 20).map((e) => {
  const score = Math.min(e.nums, 4) * 2 + (e.verified ? 2 : 0) + (/(→|->)/.test(e.what) ? 3 : 0) + (/(prod|users?|annotators?|client|deploy|merged|release)/i.test(e.what) ? 2 : 0)
    - (/(\bfails?\b|failed|broken|\berror\b|blocked)/i.test(e.what) ? 6 : 0);
  const skillOf = e.topics.map((id) => SKILL[(TOPICS.find(([t]) => t === id) || [])[1]]).filter(Boolean);
  return { date: e.date, time: e.time, repo: e.repo, title: bareTitle(e.title), what: e.what.slice(0, 280), score, verified: e.verified, topics: e.topics, skill: skillOf[0] || "General engineering" };
}).filter((w) => w.score >= 4).sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
const weekWins = wins.filter((w) => ageDays(w.date) < 7).slice(0, 5);

// ── goals from profile.md (hand-edited) ──
const profileMd = existsSync(PROFILE) ? readFileSync(PROFILE, "utf8") : "";
const goals = ((profileMd.split(/^## Goals/m)[1] || "").split(/^<!--|^## /m)[0].match(/^\d+\.\s+(.*)$/gm) || []).map((g) => g.replace(/^\d+\.\s+/, ""));
const goal = (re) => goals.find((g) => re.test(g.toLowerCase())) || null;

// ── coach: one strength, one stretch, one experiment. Evidence first, warm but direct. ──
const lastSnaps = existsSync(GROWTH) ? readFileSync(GROWTH, "utf8").trim().split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
const lastExp = [...lastSnaps].reverse().find((s) => s.experiment && s.week_end_date && ageDays(s.week_end_date) >= 5)?.experiment || null;
const ev = (es, n = 4) => es.slice(-n).reverse().map((e) => ({ date: e.date, time: e.time, title: e.title }));
const topFix = (() => { const c = {}; WK.filter((e) => e.fix).forEach((e) => e.topics.forEach((t) => { c[t] = (c[t] || 0) + 1; })); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0]; })();

const stretches = [];
if (cur.untested > 0) stretches.push({ key: "untested", metric: "untested", target: 0, cmp: "<=",
  title: `${cur.untested} thing${cur.untested > 1 ? "s" : ""} marked done without proof`,
  why: `Done means checked in the right environment. These closed on a promise, not a check.`, goal: goal(/verified/),
  drill: `Before every "done": one line of proof in What (test count, URL hit, prod check). Target next week: 0 untested.`,
  evidence: ev(WK.filter((e) => e.done && e.untested && !e.verified)) });
if (cur.waiting >= 3) stretches.push({ key: "waiting", metric: "waiting", target: 1, cmp: "<=",
  title: `${cur.waiting} decisions sat waiting on you`, why: `Every gate you hold stalls an agent or a teammate. Waiting costs more than a wrong call you can undo.`,
  goal: goal(/defaults|memo|prompt/), drill: `One 20-minute decision block a day. Pre-approve defaults in the prompt so agents stop asking. Target: ≤1 waiting.`,
  evidence: ev(WK.filter((e) => e.waiting)) });
if (cur.entries >= 15 && cur.fix >= Math.max(8, 4 * Math.max(1, cur.plan))) stretches.push({ key: "plan", metric: "plan", target: Math.max(1, cur.plan + 1), cmp: ">=",
  title: `Rework ${cur.fix} vs planning ${cur.plan}${topFix ? ` — most of it in ${topFix}` : ""}`,
  why: `You plan well for others (3 years of PM). Your own work skips the plan, then pays it back as fixes.`, goal: goal(/prd/),
  drill: `Before the next big task${topFix ? ` in ${topFix}` : ""}: a half-page plan (goal, out of scope, how you'll know it works). Log it as an entry. Target: ≥${Math.max(1, cur.plan + 1)} plan entries.`,
  evidence: ev(WK.filter((e) => e.fix)) });
if (cur.lateNight >= 5) stretches.push({ key: "late", metric: "lateNight", target: Math.max(0, Math.floor(cur.lateNight / 2)), cmp: "<=",
  title: `${cur.lateNight} entries after midnight`, why: `Late hours are where untested pushes and wrong-env mistakes happen. Energy is a resource you manage, not spend.`,
  goal: null, drill: `Hard stop at 00:00 for deploys and migrations; write tomorrow's top 3 instead. Target: ≤${Math.floor(cur.lateNight / 2)} late entries.`,
  evidence: ev(WK.filter((e) => e.late)) });
if (cur.entries >= 15 && pct(cur.meta, cur.entries) > 25) stretches.push({ key: "meta", metric: "metaPct", target: 20, cmp: "<=",
  title: `${pct(cur.meta, cur.entries)}% of the week went into tooling and agents`, why: `Building the machine is your strength, and it can quietly replace the work it was meant to speed up.`,
  goal: goal(/timebox/), drill: `Timebox tooling to one evening. Everything else goes to product or delivery. Target: ≤20% tooling.`,
  evidence: ev(WK.filter((e) => e.meta)) });
if (cur.done >= 8 && cur.numbersPct < 40) stretches.push({ key: "numbers", metric: "numbersPct", target: 50, cmp: ">=",
  title: `Only ${cur.numbersPct}% of done entries carry a number`, why: `Your resume and next salary talk are built from these logs. "Fixed the export" is invisible. "Export 40s→3s for 12 annotators" gets hired.`,
  goal: null, drill: `Put one number in every done What: before→after, count, people affected. Target: ≥50%.`,
  evidence: ev(WK.filter((e) => e.done && !e.nums)) });
if (cur.entries >= 15 && cur.repos >= 6) stretches.push({ key: "scatter", metric: "repos", target: 4, cmp: "<=",
  title: `${cur.repos} repos in 7 days`, why: `Each switch costs a warm-up. Breadth is real, but depth is what gets you the senior title.`,
  goal: null, drill: `Batch by repo: mornings for one product line, one slot for the rest. Target: ≤4 repos.`,
  evidence: ev(WK) });
const stretch = stretches[0] || null;

const strengths = [];
if (cur.done >= 5 && cur.verifiedPct >= 60) strengths.push({ title: `${cur.verifiedPct}% of done work came with proof`, why: `That is the done = verified habit taking root. Keep it boring and automatic.` });
if (prev && prev.blocked >= 3 && cur.blocked < prev.blocked) strengths.push({ title: `Blocked dropped ${prev.blocked} → ${cur.blocked}`, why: `You are unblocking faster or surfacing blockers earlier. Both are senior moves.` });
if (prev && prev.lateNight >= 5 && cur.lateNight < prev.lateNight) strengths.push({ title: `After-midnight work down ${prev.lateNight} → ${cur.lateNight}`, why: `Protecting your energy protects the quality of what you ship.` });
if (cur.done >= 8 && cur.numbersPct >= 50) strengths.push({ title: `${cur.numbersPct}% of done entries carry numbers`, why: `This is resume material writing itself.` });
const grow = areas.find((a) => a.trendPct != null && a.trendPct >= 30 && a.recent >= 8);
if (grow) strengths.push({ title: `${grow.skill} deepened: ${grow.before} → ${grow.recent} entries (4 wks vs 4 before)`, why: `Repeated, deliberate reps in one area is how depth is built. Name it on your resume.` });
if (prev && cur.done > prev.done && cur.done >= 10) strengths.push({ title: `Shipped ${cur.done}, up from ${prev.done}`, why: `Momentum is real. Notice what made this week work and keep that habit.` });
if (weekWins.length >= 3) strengths.push({ title: `${weekWins.length} resume-grade wins this week`, why: `Outcomes with numbers. They are already in your Career tab.` });
const strength = strengths[0] || null;

const metricNow = { untested: cur.untested, waiting: cur.waiting, plan: cur.plan, lateNight: cur.lateNight, metaPct: pct(cur.meta, cur.entries), numbersPct: cur.numbersPct, repos: cur.repos };
const lastCheck = lastExp && lastExp.metric in metricNow ? (() => {
  const v = metricNow[lastExp.metric], hit = lastExp.cmp === "<=" ? v <= lastExp.target : v >= lastExp.target;
  return { ...lastExp, actual: v, hit };
})() : null;

const themeTopics = (() => { const c = {}; WK.forEach((e) => e.topics.forEach((t) => { c[t] = (c[t] || 0) + 1; })); return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 2); })();
const headline = cur.entries
  ? `${themeTopics.length ? themeTopics.map(([t]) => t).join(" + ") + " week" : "Mixed week"}: ${cur.entries} entries over ${cur.activeDays} days, ${cur.done} shipped, ${cur.verifiedPct}% with proof.`
  : "No entries in the last 7 days.";
const QUESTIONS = {
  untested: "What would it take for proof to feel like part of done, not an extra step after it?",
  waiting: "Which of these decisions could you have pre-approved in the first prompt?",
  plan: "Which fix this week would a 10-minute plan have prevented?",
  late: "What were you avoiding in the daytime that pushed this work past midnight?",
  meta: "Did the tooling this week speed up real work, or replace it?",
  numbers: "If a hiring manager read only this week's log, what would they believe you can do?",
  scatter: "Which one repo, if it got all your attention for a week, would move your career most?",
};
const report = {
  generated: TODAY, window: { from: WK[0]?.date || null, to: TODAY }, headline,
  cur, prev, strength, stretch, otherStretches: stretches.slice(1, 3).map((s) => ({ title: s.title, drill: s.drill })),
  experiment: stretch ? { metric: stretch.metric, target: stretch.target, cmp: stretch.cmp, text: stretch.drill } : null,
  lastExperiment: lastCheck, question: stretch ? QUESTIONS[stretch.key] : "What would make next week twice as valuable with the same hours?",
  goals, areas, skills, uncoveredPct: pct(uncovered.length, WK.length), uncoveredSample: uncovered.slice(0, 3).map((e) => e.title),
  weekWins, winsTotal: wins.length,
};

writeFileSync(REPORT, JSON.stringify(report, null, 1));
writeFileSync(WINS, JSON.stringify(wins.slice(0, 400), null, 1));
if (reportOnly) process.exit(0);

// ── print ──
const cmpArrow = (a, b, goodDown) => {
  if (b == null) return "";
  if (a === b) return "  (same as prev wk)";
  const better = goodDown ? a < b : a > b;
  return `  (${b} → ${a}, ${better ? "better" : "worse"})`;
};
console.log(`# growth coach — ${report.window.from}→${TODAY}\n\n${headline}\n`);
if (lastCheck) console.log(`Last experiment: ${lastCheck.text}\n  → ${lastCheck.hit ? "HIT" : "missed"} (${lastCheck.metric} = ${lastCheck.actual}, target ${lastCheck.cmp} ${lastCheck.target})\n`);
if (strength) console.log(`STRENGTH  ${strength.title}\n          ${strength.why}\n`);
if (stretch) console.log(`STRETCH   ${stretch.title}\n          ${stretch.why}\n          drill: ${stretch.drill}\n`);
console.log(`QUESTION  ${report.question}\n`);
console.log("## SCOREBOARD (prev → now)");
for (const [k, v, p, goodDown] of [
  ["shipped", cur.done, prev?.done, false], ["done with proof %", cur.verifiedPct, prev?.verifiedPct, false], ["untested done", cur.untested, prev?.untested, true],
  ["corrections", cur.corrections, prev?.corrections, true], ["waiting on you", cur.waiting, prev?.waiting, true], ["blocked", cur.blocked, prev?.blocked, true],
  ["plan entries", cur.plan, prev?.plan, false], ["fix entries", cur.fix, prev?.fix, true], ["numbers in done %", cur.numbersPct, prev?.numbersPct, false],
  ["repos touched", cur.repos, prev?.repos, true], ["after midnight", cur.lateNight, prev?.lateNight, true],
]) console.log(`${k.padEnd(20)} ${String(v).padStart(4)}${cmpArrow(v, p, goodDown)}`);
console.log("\n## SKILL AREAS (last 4 wks vs 4 before)");
for (const a of areas.slice(0, 6)) console.log(`${a.skill.padEnd(28)} ${String(a.recent).padStart(4)}  ${a.trendPct == null ? "new" : (a.trendPct >= 0 ? "+" : "") + a.trendPct + "%"}`);
if (weekWins.length) console.log("\n## RESUME-GRADE WINS THIS WEEK\n" + weekWins.map((w) => `- [${w.repo}] ${w.title} — ${w.what.slice(0, 140)}`).join("\n"));
if (report.uncoveredPct > 15 && WK.length >= 10) console.log(`\nnote: ${report.uncoveredPct}% of entries match no topic — extend scripts/topics.json (e.g. "${report.uncoveredSample[0]?.slice(0, 60)}")`);

// ── save ──
if (!noSave) {
  const snap = { week_end: TODAY.slice(5), week_end_date: TODAY, ...cur, untested: cur.untested, experiment: report.experiment };
  const rows = lastSnaps.slice();
  const last = rows[rows.length - 1];
  const lastDate = last?.week_end_date || (last ? TODAY.slice(0, 4) + "-" + last.week_end : null);
  if (last && lastDate && ageDays(lastDate) < 6) rows[rows.length - 1] = snap; else rows.push(snap);
  writeFileSync(GROWTH, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  const table = [
    `| week | entries | shipped | proof% | untested | waiting | blocked | plan | fix | nums% | repos | late |`,
    `|---|---|---|---|---|---|---|---|---|---|---|---|`,
    ...rows.slice(-12).map((s) => `| ${s.week_end} | ${s.entries} | ${s.done ?? "–"} | ${s.verifiedPct ?? "–"} | ${s.untested ?? 0} | ${s.waiting} | ${s.blocked} | ${s.plan} | ${s.fix ?? "–"} | ${s.numbersPct ?? "–"} | ${s.repos ?? "–"} | ${s.lateNight} |`),
  ];
  const notes = [
    `**Latest coach notes (${TODAY})** — ${headline}`,
    strength ? `- Strength: ${strength.title}. ${strength.why}` : null,
    stretch ? `- Stretch: ${stretch.title}. ${stretch.drill}` : null,
    lastCheck ? `- Last experiment: ${lastCheck.hit ? "hit" : "missed"} (${lastCheck.metric} ${lastCheck.actual} vs ${lastCheck.cmp} ${lastCheck.target})` : null,
  ].filter(Boolean);
  const bank = wins.slice(0, 8).map((w) => `- [${w.repo} · ${w.date}] ${w.title} — ${w.what.slice(0, 160)}`);
  let md = profileMd || `# Dobby growth profile\n\n<!-- weekly.mjs rewrites everything between GROWTH:BEGIN/END -->\n`;
  const begin = "<!-- GROWTH:BEGIN -->", end = "<!-- GROWTH:END -->";
  const block = `${begin}\n\n## Weekly scores\n\n${table.join("\n")}\n\n## Coach\n\n${notes.join("\n")}\n\n## Resume bank (top wins, all time — full list: logs/wins.json)\n\n${bank.join("\n")}\n\n${end}`;
  md = md.includes(begin) ? md.replace(new RegExp(`${begin}[\\s\\S]*?${end}`), block) : md + "\n" + block;
  writeFileSync(PROFILE, md);
  console.log(`\nsaved: growth.jsonl (${rows.length} weeks), growth-report.json, wins.json (${wins.length}), profile.md`);
}
