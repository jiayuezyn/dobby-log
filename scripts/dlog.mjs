#!/usr/bin/env node
// dlog — write a Dobby diary entry from the shell. No LLM, ~0 tokens. Works from any agent that can run a command
// (Claude Code, pi, Codex, Cursor, a human).
//
//   node dlog.mjs "Title" --status done --what "…" --why "…" --next "…" [--agent pi] [--tokens N --tools N --ms N] [--rebuild]
//   node dlog.mjs eod < eod.md            # append "## EOD Summary — DATE" (body from stdin; must start with "### 💡 Conclusion")
//   node dlog.mjs cost --title "…" --tokens N [--tools N --ms N --agent NAME --date YYYY-MM-DD]   # ledger row only
//
// Style rule (caveman): fragments, no filler, one line per field. Time and date use the configured timezone (DOBBY_TZ / dobby.config.json `timezone`, default: this machine's zone).
import { appendFileSync, copyFileSync, cpSync, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

import { ROOT, LOGS, CFG, TZ } from "./lib.mjs";
const STATUSES = new Set(["in-progress", "done", "blocked", "dispatched", "waiting-approval"]);

const myt = (d = new Date()) => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

const argv = process.argv.slice(2);
const flags = {}; const pos = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith("--")) {
    const k = argv[i].slice(2);
    const nxt = argv[i + 1];
    if (nxt === undefined || nxt.startsWith("--")) flags[k] = true; else { flags[k] = nxt; i++; }
  } else pos.push(argv[i]);
}
if (process.argv.includes("--help") || process.argv.includes("-h") || process.argv.length < 3) {
  console.log(`dlog — write a Dobby diary entry (no LLM, ~0 tokens)
  dlog "Title" --status done|in-progress|blocked|dispatched|waiting-approval --what "…" [--sum "short headline"] [--why "…"] [--next "…"] [--agent NAME] [--repo NAME] [--rebuild]
  dlog eod < body.md        EOD summary (body starts "### 💡 Conclusion", exactly 5 sentences)
  dlog digest | weekly       read views (open threads, loops, habits) and the weekly growth rollup
  dlog where                 where was I? latest entry per repo, open threads first
  dlog init [--owner N --coach C --domain D --tz ZONE] [--demo] [--install] [--dry-run]   setup (prompts if run bare in a terminal)
  dlog cost --title "…" --tokens N [--tools N --ms N --agent NAME]
env: DOBBY_HOME (dobby folder), DLOG_AGENT (default agent name)`);
  process.exit(0);
}
const die = (m) => { console.error("dlog: " + m); process.exit(1); };
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const now = myt();
const date = flags.date || now.date;
const file = join(LOGS, `${date}.md`);
// `dlog where` — "where was I?": latest entry per repo/topic over the last 3 log days, open threads first. Read-only.
if (pos[0] === "where") {
  const files = existsSync(LOGS) ? readdirSync(LOGS).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().slice(-3) : [];
  const groups = new Map();
  for (const f of files) {
    for (const block of readFileSync(join(LOGS, f), "utf8").split(/^### /m).slice(1)) {
      const head = block.match(/^(\d{1,2}:\d{2})\s*—\s*(.*)/); if (!head) continue;
      const field = (k) => (block.match(new RegExp("^" + k + ":\\s+(.*)$", "mi")) || [])[1] || "";
      const key = (field("Repo") || ((head[2].match(/^([^:—]{2,32}):/) || [])[1] || head[2]).split(/[\/ ]/)[0]).trim().toLowerCase();
      const when = f.slice(5, 10) + " " + head[1].padStart(5, "0");
      const prev = groups.get(key);
      if (!prev || when >= prev.when) groups.set(key, { key, when, title: head[2], status: field("Status") || "note", next: field("Next") });
    }
  }
  const open = (g) => /^(in-progress|blocked|waiting-approval|dispatched)/.test(g.status);
  const all = [...groups.values()].sort((a, b) => b.when.localeCompare(a.when));
  const show = (g) => console.log(`${g.key.slice(0, 22).padEnd(22)} ${g.when}  ${g.status.slice(0, 16).padEnd(16)} ${g.next ? "next: " + g.next.slice(0, 90) : g.title.slice(0, 90)}`);
  const o = all.filter(open), d = all.filter((g) => !open(g)).slice(0, Math.max(0, 8 - o.length));
  if (o.length) { console.log("OPEN (come back to these):"); o.forEach(show); }
  if (d.length) { console.log((o.length ? "\n" : "") + "RECENT (done):"); d.forEach(show); }
  if (!all.length) console.log("no entries in the last 3 days");
  process.exit(0);
}
// `dlog digest` — read view over the diary (stdlib aggregation, no LLM). Delegates to scripts/digest.mjs.
if (pos[0] === "digest") {
  const r = spawnSync("node", [join(dirname(fileURLToPath(import.meta.url)), "digest.mjs"), ...argv.slice(1)], { stdio: "inherit" });
  process.exit(r.status ?? 0);
}
// `dlog weekly` — prompt-pattern rollup + growth profile (scripts/weekly.mjs).
if (pos[0] === "weekly") {
  const r = spawnSync("node", [join(dirname(fileURLToPath(import.meta.url)), "weekly.mjs"), ...argv.slice(1)], { stdio: "inherit" });
  process.exit(r.status ?? 0);
}
mkdirSync(LOGS, { recursive: true });
if (!existsSync(file)) writeFileSync(file, `# ${date}\n\n`);

const ledger = (row) => appendFileSync(join(LOGS, "token-ledger.jsonl"), JSON.stringify(row) + "\n");
const rebuild = () => { if (flags.rebuild) {
  // self-healing growth: if latest weekly snapshot is stale (>6 days), refresh it before the dashboard
  try {
    const gFile = join(LOGS, "growth.jsonl");
    let stale = true;
    if (existsSync(gFile)) {
      const lines = readFileSync(gFile, "utf8").trim().split("\n").filter(Boolean);
      const last = lines.length ? JSON.parse(lines[lines.length - 1]).week_end : null;
      if (last) {
        const days = (Date.now() - new Date(date.slice(0, 4) + "-" + last + "T00:00:00")) / 86400000;
        stale = days >= 6;
      }
    }
    if (stale) spawnSync("node", [join(ROOT, "scripts", "weekly.mjs")], { stdio: "ignore" });
  } catch { /* growth refresh is best-effort */ }
  spawnSync("python3", [join(ROOT, "scripts", "build_dashboard.py")], { stdio: "ignore" });
} };

const cmd = pos[0];
if (cmd === "cost") {
  if (!flags.title || !flags.tokens) die('cost needs --title and --tokens');
  ledger({ log_date: date, time_local: now.time, title: clean(flags.title), kind: flags.agent || process.env.DLOG_AGENT || "agent", tokens: +flags.tokens, tool_uses: +(flags.tools || 0), duration_ms: +(flags.ms || 0) });
  rebuild(); console.log("ledger +1"); process.exit(0);
}

// `dlog init` — onboarding. Writes dobby.config.json (existing keys kept), validates input, optionally seeds demo data,
// installs the Claude Code skill + reminder hook (--install), builds the dashboard, prints next steps.
//   dlog init [--owner N] [--coach C] [--domain D] [--tz ZONE] [--demo] [--install] [--dry-run] [--no-build] [--yes]
//   --install also takes [--skills-dir DIR] [--settings FILE] (default ~/.claude/skills and ~/.claude/settings.json)
if (cmd === "init") {
  const COACHES = ["mentor", "drill", "mirror", "strategist", "gardener", "kinetic"], DOMAINS = ["engineering", "life"];
  const validTz = (z) => { try { new Intl.DateTimeFormat("en", { timeZone: z }); return true; } catch { return false; } };
  const home = process.env.HOME || process.env.USERPROFILE || "";
  const dry = !!flags["dry-run"];
  const hasCfg = existsSync(join(ROOT, "dobby.config.json"));
  const given = ["owner", "coach", "domain", "tz"].some((k) => typeof flags[k] === "string");
  // no flags + a terminal + no config yet -> ask. Enter keeps the default shown in [brackets].
  if (!given && !hasCfg && !flags.yes && process.stdin.isTTY) {
    const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stdout });
    const ask = async (q, d) => (await rl.question(`${q} [${d}]: `)).trim() || d;
    flags.owner = await ask("Your name", "friend");
    flags.coach = await ask(`Coach (${COACHES.join("/")})`, "drill");
    flags.domain = await ask(`Domain (${DOMAINS.join("/")})`, "engineering");
    flags.tz = await ask("Timezone (IANA)", TZ);
    rl.close();
  }
  const cfg = { ...CFG };
  if (typeof flags.owner === "string") cfg.owner = flags.owner; else cfg.owner ||= "friend";
  if (typeof flags.coach === "string") cfg.coach = flags.coach; else cfg.coach ||= "drill";
  if (typeof flags.domain === "string") cfg.domain = flags.domain; else cfg.domain ||= "engineering";
  if (typeof flags.tz === "string") cfg.timezone = flags.tz; else cfg.timezone ||= TZ;
  cfg.created ||= date;
  if (!COACHES.includes(cfg.coach)) die(`--coach must be one of: ${COACHES.join(", ")} (got "${cfg.coach}")`);
  if (!DOMAINS.includes(cfg.domain)) die(`--domain must be one of: ${DOMAINS.join(", ")} (got "${cfg.domain}")`);
  if (!validTz(cfg.timezone)) die(`--tz "${cfg.timezone}" is not an IANA zone (e.g. Asia/Kuala_Lumpur, UTC)`);
  const warn = [];
  if (cfg.owner === "friend" && typeof flags.owner !== "string" && !CFG.owner) warn.push('owner defaulted to "friend" — set it: dlog init --owner "Your Name"');

  const done = [];
  if (!dry) { mkdirSync(LOGS, { recursive: true }); writeFileSync(join(ROOT, "dobby.config.json"), JSON.stringify(cfg, null, 2) + "\n"); }
  done.push(`${hasCfg ? "updated" : "wrote"} dobby.config.json${hasCfg ? " (existing keys kept)" : ""}`);

  if (flags.demo) {
    const src = join(ROOT, "examples", "logs");
    if (!existsSync(src)) die("--demo: examples/logs not found in this dobby-log copy — the demo data ships with the repo; run init from a full checkout or clone");
    else {
      const have = existsSync(LOGS) ? readdirSync(LOGS).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f) && /^### /m.test(readFileSync(join(LOGS, f), "utf8"))) : [];
      if (have.length && !flags.force) warn.push(`--demo skipped: logs/ already has entries in ${have.length} day file(s) (add --force to mix demo data in)`);
      else {
        const fs = readdirSync(src).filter((f) => f.endsWith(".md"));
        if (!dry) for (const f of fs) if (!existsSync(join(LOGS, f))) writeFileSync(join(LOGS, f), readFileSync(join(src, f)));
        done.push(`seeded ${fs.length} demo day files into logs/ (delete them when you start for real)`);
      }
    }
  }

  if (flags.install) {
    const skillSrc = join(ROOT, "skills", "dobby-log");
    const skillsDir = typeof flags["skills-dir"] === "string" ? flags["skills-dir"] : join(home, ".claude", "skills");
    const settingsFile = typeof flags.settings === "string" ? flags.settings : join(home, ".claude", "settings.json");
    if (!home && typeof flags["skills-dir"] !== "string") die("--install: cannot find home dir; pass --skills-dir and --settings");
    if (existsSync(skillSrc)) {
      const dest = join(skillsDir, "dobby-log");
      if (!dry) { mkdirSync(skillsDir, { recursive: true }); cpSync(skillSrc, dest, { recursive: true, force: true }); }
      done.push(`skill -> ${dest}`);
    } else warn.push("--install: skills/dobby-log not found, skill skipped");
    const hookCmd = "sh " + join(ROOT, "hooks", "dobby-log-reminder.sh");
    let st = {}, ok = true;
    if (existsSync(settingsFile)) { try { st = JSON.parse(readFileSync(settingsFile, "utf8")); } catch { ok = false; } }
    if (!ok) warn.push(`--install: ${settingsFile} is not valid JSON, hook NOT added. Add by hand: UserPromptSubmit command "${hookCmd}"`);
    else {
      const list = ((st.hooks ||= {}).UserPromptSubmit ||= []);
      const has = list.some((g) => (g.hooks || []).some((h) => String(h.command || "").includes("dobby-log-reminder.sh")));
      if (has) done.push(`hook already in ${settingsFile}`);
      else {
        list.push({ hooks: [{ type: "command", command: hookCmd }] });
        if (!dry) {
          mkdirSync(dirname(settingsFile), { recursive: true });
          if (existsSync(settingsFile)) copyFileSync(settingsFile, settingsFile + ".dobby-bak");
          writeFileSync(settingsFile, JSON.stringify(st, null, 2) + "\n");
        }
        done.push(`hook -> ${settingsFile}${existsSync(settingsFile + ".dobby-bak") ? " (backup: .dobby-bak)" : ""}`);
      }
    }
  }

  let built = false;
  if (!dry && !flags["no-build"]) built = spawnSync("python3", [join(ROOT, "scripts", "build_dashboard.py")], { stdio: "ignore" }).status === 0;
  if (!dry && !flags["no-build"] && !built) warn.push("dashboard build failed (is python3 installed?)");
  if (built) done.push("built dashboard/dobby-viewer.html");

  const dlogCmd = "sh " + join(ROOT, "scripts", "dlog");
  const examples = cfg.domain === "life"
    ? `  ${dlogCmd} "Leg day" --what "5x5 squats at 100kg" --why "week 6 program" --next "deload next week" --agent me
  ${dlogCmd} "Study session" --what "IELTS part 2: 1m58s, fillers down to 3" --why "exam in 5 weeks" --next "part 3 drill tomorrow" --agent me`
    : `  ${dlogCmd} "Fix login redirect" --status done --what "guard added to shared auth fn" --why "all callers routed through it" --next "watch error rate" --agent me`;
  console.log(`${dry ? "[dry-run, nothing written] " : ""}dobby-log ready at ${ROOT} for ${cfg.owner}.
Coach: ${cfg.coach} · domain: ${cfg.domain} · timezone: ${cfg.timezone}

Done:
${done.map((x) => "  ✓ " + x).join("\n")}
${warn.length ? "\nHeads up:\n" + warn.map((x) => "  ! " + x).join("\n") + "\n" : ""}
Next steps:
${flags.install ? "" : `  Claude Code? One command: dlog init --install   (copies the skill, registers the reminder hook)\n`}  Other agents: paste into AGENTS.md / CLAUDE.md / system prompt (see docs/LOGGING.md):
   ${dlogCmd} "Title" --status done --what "…" --why "…" --next "…" --agent <name>
  Seed from git history (optional):
   node ${join(ROOT, "scripts", "dlog.mjs")} import git /path/to/repo --since "6 months ago"
  Open dashboard/dobby-viewer.html (rebuild any time: python3 ${join(ROOT, "scripts", "build_dashboard.py")})

Example entries (${cfg.domain}):
${examples}

Privacy: everything stays in ${LOGS} as plain markdown. No cloud, no LLM. logs/ is gitignored by default.`);
  process.exit(0);
}

// `dlog import git` — ingest git history as seed diary entries, grouped per day.
if (cmd === "import" && pos[1] === "git") {
  const repo = pos[2] || process.cwd();
  const since = flags.since || "6 months ago";
  let out = "";
  try { out = execFileSync("git", ["-C", repo, "log", "--since=" + since, "--pretty=format:%ad|%s", "--date=short"], { encoding: "utf8" }); }
  catch { die("git log failed for " + repo); }
  const byDay = new Map();
  for (const ln of out.split("\n")) {
    const i = ln.indexOf("|"); if (i < 1) continue;
    const d = ln.slice(0, i), s = ln.slice(i + 1);
    if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(s);
  }
  let n = 0;
  for (const [d, msgs] of byDay) {
    if (msgs.length < 2) continue; // single-commit days are noise
    const file = join(LOGS, d + ".md");
    if (existsSync(file) && readFileSync(file, "utf8").includes("Git history sync")) continue;
    mkdirSync(LOGS, { recursive: true });
    if (!existsSync(file)) writeFileSync(file, `# ${d}\n\n`);
    const first = msgs[0], last = msgs[msgs.length - 1];
    appendFileSync(file, `### 12:00 — git history sync: ${basename(repo)}\nStatus: done\nWhat:   ${msgs.length} commits. First: "${first.slice(0, 80)}". Last: "${last.slice(0, 80)}".\nWhy:    seed the growth analytics with real history before dobby existed\nNext:   continue logging per session\nRepo:   ${basename(repo).toLowerCase()}\nAgent:  git-import\n\n`);
    n++;
  }
  console.log(`imported ${n} day-entries from ${basename(repo)} (${since})`);
  rebuild(); process.exit(0);
}

if (cmd === "eod") {
  const body = readFileSync(0, "utf8").trim();
  if (!/^###\s*💡\s*Conclusion/m.test(body)) die('EOD body must contain "### 💡 Conclusion" (5 sentences, outcomes)');
  const concl = body.split(/^###\s/m).find((s) => /^💡\s*Conclusion/.test(s)) || "";
  const sentences = concl.replace(/^💡\s*Conclusion/, "").split(/(?<=[.!?])\s+/).filter((x) => x.trim().length > 3).length;
  if (sentences !== 5) console.error(`dlog: warning — conclusion has ${sentences} sentences, rule is exactly 5`);
  if (readFileSync(file, "utf8").includes(`## EOD Summary — ${date}`)) die(`EOD for ${date} already exists`);
  appendFileSync(file, `\n## EOD Summary — ${date}\n\n${body}\n`);
  rebuild(); console.log(`eod ${date}`); process.exit(0);
}

// ── diary entry ──
const title = clean(cmd);
if (!title) die('usage: dlog "Title" --status done --what "…" [--why "…"] [--next "…"]');
const status = flags.status || "done";
if (!STATUSES.has(status)) die(`--status must be one of ${[...STATUSES].join(", ")}`);
if (!flags.what) die("--what required (one terse line)");
const text = readFileSync(file, "utf8");
const heading = `### ${now.time} — ${title}`;
if (text.includes(heading)) die("same title already logged this minute");
if (clean(flags.what).length > 200) console.error("dlog: note — --what is " + clean(flags.what).length + " chars; add --sum \"short human line\" so the dashboard headline stays readable");
const lines = [heading, `Status: ${status}`, `What:   ${clean(flags.what)}`];
if (flags.sum) lines.push(`Sum:    ${clean(flags.sum)}`);
if (flags.why) lines.push(`Why:    ${clean(flags.why)}`);
if (flags.next) lines.push(`Next:   ${clean(flags.next)}`);
const agent = flags.agent || process.env.DLOG_AGENT;
// Repo = the folder directly under dobby's parent that the caller is working in (e.g. dev-local/checkout -> "checkout").
const parent = dirname(ROOT).replace(/\/+$/, "");
const cwd = process.cwd();
const autoRepo = cwd.startsWith(parent + "/") && !cwd.startsWith(ROOT) ? cwd.slice(parent.length + 1).split("/")[0] : "";
const repo = flags.repo || autoRepo;
if (repo) lines.push(`Repo:   ${clean(repo)}`);
if (agent) lines.push(`Agent:  ${clean(agent)}`);
appendFileSync(file, (text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n") + lines.join("\n") + "\n\n");
if (flags.tokens) ledger({ log_date: date, time_local: now.time, title, kind: flags.agent || process.env.DLOG_AGENT || "agent", tokens: +flags.tokens, tool_uses: +(flags.tools || 0), duration_ms: +(flags.ms || 0) });
rebuild();
console.log(`logged ${now.time}`);
