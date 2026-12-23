#!/usr/bin/env python3
"""Build the Dobby Central viewer: one self-contained HTML from logs/*.md + feed JSONs.

Usage:  python3 scripts/build_dashboard.py [out.html] [--fragment]
Default out: dashboard/dobby-viewer.html — a standalone page, double-click to open.
--fragment writes the bare content (no <html>/<head>) for publishing as an Artifact.
Reads only logs/YYYY-MM-DD.md (the diary) and logs/YYYY-MM-DD-*-feed.json.
Re-run any time; it is a pure function of the logs.
"""
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(os.environ.get("DOBBY_HOME") or Path(__file__).resolve().parent.parent)
LOGS = ROOT / "logs"
DAY_RE = re.compile(r"^(\d{4}-\d{2}-\d{2})\.md$")
HEAD_RE = re.compile(r"^###\s+~?(\d{1,2}:\d{2})?\s*(?:[—–-]\s*)?(.*)$")
KEY_RE = re.compile(r"^\*{0,2}([A-Z][A-Za-z /→-]{1,24}?)\*{0,2}:\*{0,2}\s+(.*)$")


def norm_status(raw):
    s = (raw or "").lower()
    if "block" in s:
        return "blocked"
    if "approval" in s:
        return "approval"
    if s.startswith("in-progress") or s.startswith("running"):
        return "progress"
    if s.startswith("dispatched"):
        return "dispatched"
    if s.startswith("done"):
        return "done"
    return "note" if s else "none"


# Title-prefix → repo aliases, used to infer a repo for entries logged before dlog added the explicit Repo field.
ALIAS_REPOS = set(json.loads((ROOT / "dobby.config.json").read_text(encoding="utf-8")).get("repos", [])) if (ROOT / "dobby.config.json").exists() else set()


def parse_entry(head, body_lines):
    m = HEAD_RE.match(head)
    time, title = (m.group(1), m.group(2).strip()) if m else (None, head[4:].strip())
    fields, text, cur = [], [], None
    for ln in body_lines:
        km = KEY_RE.match(ln)
        if km:
            cur = [km.group(1).strip(), km.group(2).rstrip()]
            fields.append(cur)
        elif ln.strip() == "":
            cur = None
            text.append("")
        elif cur is not None and ln.startswith((" ", "\t")):
            cur[1] += "\n" + ln.strip()
        else:
            cur = None
            text.append(ln)
    status_raw = next((v for k, v in fields if k.lower() == "status"), "")
    repo = next((v for k, v in fields if k.lower() == "repo"), "").strip().lower() or None
    agent = next((v for k, v in fields if k.lower() == "agent"), "").strip().lower() or None
    if not repo:
        pm = re.match(r"^([A-Za-z][\w.-]{1,28}):\s", title or "")
        if pm and pm.group(1).lower() in ALIAS_REPOS:
            repo = pm.group(1).lower()
    return {
        "time": time,
        "title": title,
        "status": norm_status(status_raw),
        "statusRaw": status_raw,
        "repo": repo,
        "agent": agent,
        "fields": [[k, v] for k, v in fields if k.lower() not in ("status", "repo", "agent")],
        "text": "\n".join(text).strip(),
    }


def parse_day(path):
    lines = path.read_text(encoding="utf-8").splitlines()
    notes, entries, sections = [], [], []
    mode, head, buf = "pre", None, []

    def flush():
        nonlocal head, buf
        if mode == "entry" and head:
            entries.append(parse_entry(head, buf))
        elif mode == "section" and head:
            sections.append({"title": head[3:].strip(), "text": "\n".join(buf).strip()})
        head, buf = None, []

    for ln in lines:
        # Inside an EOD / summary section the ### lines are its own sub-headings (Conclusion, Done, …), not new diary entries.
        if ln.startswith("### ") and mode == "section" and re.match(r"^##\s*(EOD|Summary)", head or "", re.I):
            buf.append(ln)
        elif ln.startswith("### "):
            flush()
            mode, head = "entry", ln
        elif ln.startswith("## "):
            flush()
            mode, head = "section", ln
        elif ln.startswith("# ") and mode == "pre":
            continue
        elif mode == "pre":
            if ln.startswith(">"):
                notes.append(ln.lstrip("> ").rstrip())
        else:
            if ln.strip() != "---":
                buf.append(ln)
    flush()
    return {"notes": "\n".join(notes).strip(), "entries": entries, "sections": sections}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    fragment = "--fragment" in sys.argv
    out = Path(args[0]) if args else ROOT / "dashboard" / "dobby-viewer.html"
    days = []
    for p in sorted(LOGS.iterdir()) if LOGS.is_dir() else []:
        m = DAY_RE.match(p.name)
        if not m:
            continue
        d = parse_day(p)
        d["date"] = m.group(1)
        feeds = []
        for f in sorted(LOGS.glob(f"{m.group(1)}-*-feed.json")):
            try:
                feeds.append(json.loads(f.read_text(encoding="utf-8")))
            except Exception:
                pass
        d["feeds"] = feeds
        days.append(d)
    # Logging cost: logs/token-ledger.jsonl has one row per logger-subagent run (tokens it used, tool calls, duration).
    ledger = {}
    ledger_file = LOGS / "token-ledger.jsonl"
    if ledger_file.exists():
        for ln in ledger_file.read_text(encoding="utf-8").splitlines():
            try:
                r = json.loads(ln)
            except Exception:
                continue
            a = ledger.setdefault(r.get("log_date"), {"runs": 0, "tokens": 0})
            a["runs"] += 1
            a["tokens"] += int(r.get("tokens") or 0)
    for d in days:
        d["logCost"] = ledger.get(d["date"])
    days.sort(key=lambda x: x["date"], reverse=True)
    data = json.dumps(days, ensure_ascii=False).replace("</", "<\\/")
    tpl = (Path(__file__).with_name("dashboard_template.html")).read_text(encoding="utf-8")
    html = tpl.replace("/*__DATA__*/[]", data)
    growth = []
    growth_file = LOGS / "growth.jsonl"
    if growth_file.exists():
        for ln in growth_file.read_text(encoding="utf-8").splitlines():
            try:
                growth.append(json.loads(ln))
            except Exception:
                pass
    profile = ""
    profile_file = ROOT / "profile.md"
    if profile_file.exists():
        profile = profile_file.read_text(encoding="utf-8")
    cfg_file = ROOT / "dobby.config.json"
    cfg = json.loads(cfg_file.read_text(encoding="utf-8")) if cfg_file.exists() else {"owner": "friend", "coach": "drill", "domain": "engineering"}
    html = html.replace("/*__CONFIG__*/{}", json.dumps(cfg, ensure_ascii=False))
    # To-do ledger (optional, written by your own tooling) (scripts/dtodo.mjs): append-only events folded into one record per to-do.
    todos = {}
    todo_file = LOGS / "todos.jsonl"
    if todo_file.exists():
        for ln in todo_file.read_text(encoding="utf-8").splitlines():
            try:
                e = json.loads(ln)
            except Exception:
                continue
            if e.get("op") == "add":
                todos[e["id"]] = {"id": e["id"], "title": e.get("title", ""), "repo": e.get("repo"), "due": e.get("due"), "note": e.get("note") or "",
                                  "created": e.get("date"), "status": "pending", "delays": [], "done": None}
            t = todos.get(e.get("id"))
            if not t:
                continue
            if e["op"] == "done":
                t["status"], t["done"] = "done", e.get("date")
                t["note"] = e.get("note") or t["note"]
            elif e["op"] == "delay":
                t["delays"].append({"date": e.get("date"), "from": t["due"], "to": e.get("to"), "why": e.get("why")})
                t["due"] = e.get("to")
            elif e["op"] == "drop":
                t["status"], t["note"] = "dropped", e.get("why") or t["note"]
    html = html.replace("/*__TODOS__*/[]", json.dumps(list(todos.values()), ensure_ascii=False).replace("</", "<\\/"))
    # Per-chore checklists (chores/*/TODO.md) and lessons (chores/*/LEARNINGS.md), shown under the Todo tab.
    chores = []
    for kind, name in (("todo", "TODO.md"), ("learnt", "LEARNINGS.md")):
        for f in sorted((ROOT / "chores").glob("*/" + name)):
            chores.append({"dir": f.parent.name, "kind": kind, "text": f.read_text(encoding="utf-8")})
    html = html.replace("/*__CHORES__*/[]", json.dumps(chores, ensure_ascii=False).replace("</", "<\\/"))
    # Optional learning system (learning/): SRS state, cards, review sheets, curriculum lessons.
    learn = {"state": None, "cards": [], "sheets": [], "weeks": [], "tips": []}
    learn_dir = ROOT / "learning"
    if learn_dir.exists():
        state_file = learn_dir / "state.json"
        if state_file.exists():
            try:
                learn["state"] = json.loads(state_file.read_text(encoding="utf-8"))
            except Exception:
                pass
        cards_file = learn_dir / "cards.jsonl"
        if cards_file.exists():
            for ln in cards_file.read_text(encoding="utf-8").splitlines():
                try:
                    learn["cards"].append(json.loads(ln))
                except Exception:
                    continue
        for f in sorted(learn_dir.glob("reviews/*.md")):
            txt = f.read_text(encoding="utf-8")
            qn = txt.count("- [ ]")
            answered = 0
            for blk in re.split(r"- \[ \]", txt)[1:]:
                seg = blk.split("A:", 1)
                if len(seg) < 2:
                    continue
                rest = seg[1].lstrip("\n")
                if rest.strip():
                    first = rest.lstrip().splitlines()[0].strip()
                    if first.startswith("- [") or first.startswith("Next review"):
                        continue
                    answered += 1
            learn["sheets"].append({"date": f.stem, "file": str(f.relative_to(ROOT)), "questions": qn, "answered": answered})
        cur = learn_dir / "CURRICULUM.md"
        if cur.exists():
            cur_week = None
            for ln in cur.read_text(encoding="utf-8").splitlines():
                wm = re.match(r"^\*\*(Foundations|Week \d+)[^*]*\*\*\s*(?:\([^)]*\))?\s*$", ln)
                if wm:
                    name = ln.strip().strip("*").split(" (")[0].replace("—", "·")
                    cur_week = {"name": name.strip(), "lessons": []}
                    learn["weeks"].append(cur_week)
                    continue
                lm = re.match(r"^(\d+)\.\s+\*?\*?(.*?)\*?\*?:?\s*(.*)$", ln)
                if lm and cur_week is not None:
                    raw = lm.group(2).replace("*", "").strip()
                    title = (raw.split(":")[0] if not raw.lower().startswith(("apply", "capstone")) else raw).strip()
                    cur_week["lessons"].append({"n": int(lm.group(1)), "title": title or "(untitled)", "apply": ("**Apply" in ln or "**Capstone" in ln)})
                    continue
                tm = re.match(r"^\|\s*\*(.+)\*\s*\|\s*(.+?)\s*\|\s*$", ln)
                if tm:
                    learn["tips"].append({"k": tm.group(1).replace("*", "").strip(), "v": tm.group(2).replace("**", "").strip()})
    html = html.replace("/*__LEARNING__*/null", json.dumps(learn, ensure_ascii=False).replace("</", "<\\/"))
    # Setup page status, read on this machine at build time. Hook/skill checks look at the default Claude Code paths.
    skill_file = Path.home() / ".claude" / "skills" / "dobby-log" / "SKILL.md"
    settings_file = Path.home() / ".claude" / "settings.json"
    try:
        hook_on = settings_file.exists() and "dobby-log-reminder.sh" in settings_file.read_text(encoding="utf-8")
    except Exception:
        hook_on = False
    setup = {
        "root": ".",  # the built viewer is portable — never bake an absolute path into the HTML
        "hasConfig": cfg_file.exists(),
        "cfg": cfg,
        "days": len(days),
        "entries": sum(len(d["entries"]) for d in days),
        "skill": skill_file.exists(),
        "hook": hook_on,
    }
    html = html.replace("/*__SETUP__*/{}", json.dumps(setup, ensure_ascii=False).replace("</", "<\\/"))
    topics_file = Path(__file__).with_name("topics.json")
    topics = topics_file.read_text(encoding="utf-8") if topics_file.exists() else "[]"
    html = html.replace("/*__TOPICS__*/[]", topics)
    cyto = (Path(__file__).with_name("cytoscape.min.js")).read_text(encoding="utf-8") if (Path(__file__).with_name("cytoscape.min.js")).exists() else ""
    html = html.replace("/*__CYTOSCAPE__*/", cyto)
    html = html.replace("/*__GROWTH__*/[]", json.dumps(growth, ensure_ascii=False).replace("</", "<\\/"))
    html = html.replace("/*__PROFILE__*/''", json.dumps(profile, ensure_ascii=False).replace("</", "<\\/"))
    # Coach report + resume bank: scripts/weekly.mjs --report is a pure function of the logs (stdlib node, no LLM).
    import subprocess
    try:
        subprocess.run(["node", str(Path(__file__).with_name("weekly.mjs")), "--report"], check=False, timeout=60, capture_output=True)
    except Exception:
        pass
    def load_json(name, dflt):
        fp = LOGS / name
        try:
            return json.loads(fp.read_text(encoding="utf-8")) if fp.exists() else dflt
        except Exception:
            return dflt
    html = html.replace("/*__REPORT__*/null", json.dumps(load_json("growth-report.json", None), ensure_ascii=False).replace("</", "<\\/"))
    html = html.replace("/*__WINS__*/[]", json.dumps(load_json("wins.json", []), ensure_ascii=False).replace("</", "<\\/"))
    if not fragment:
        head, body = html.split('<div class="app">', 1)
        html = ('<!doctype html>\n<html lang="en">\n<head>\n'
                '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
                + head + '</head>\n<body>\n<div class="app">' + body + '\n</body>\n</html>\n')
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")
    n = sum(len(d["entries"]) for d in days)
    print(f"wrote {out} — {len(days)} days, {n} entries, {len(html)//1024} KB")


if __name__ == "__main__":
    main()
