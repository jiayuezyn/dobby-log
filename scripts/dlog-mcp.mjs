#!/usr/bin/env node
// dlog-mcp — tiny MCP server (stdio, no dependencies) so any MCP-capable harness can log to Dobby without a shell.
// Tools: dobby_log (one diary entry), dobby_eod (EOD summary). Add to a client as:
//   { "command": "node", "args": ["<dobby>/scripts/dlog-mcp.mjs"] }
import { execFile } from "node:child_process";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DLOG = join(dirname(fileURLToPath(import.meta.url)), "dlog.mjs");
const send = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const TOOLS = [
  { name: "dobby_log", description: "Append ONE terse diary entry (what/why/next) to today's Dobby log. Only for real work (files, code, decision, blocker), not chat. Caveman style: fragments, no filler.",
    inputSchema: { type: "object", required: ["title", "what"], properties: {
      title: { type: "string" }, status: { type: "string", enum: ["in-progress", "done", "blocked", "dispatched", "waiting-approval"] },
      what: { type: "string", description: "one terse line" }, why: { type: "string" }, next: { type: "string" },
      agent: { type: "string", description: "your agent/harness name" }, repo: { type: "string" } } } },
  { name: "dobby_eod", description: "Append today's EOD summary. Body must start with '### 💡 Conclusion' (exactly 5 sentences) then Done / Carry Forward / Blocked / Needs Owner Decision sections.",
    inputSchema: { type: "object", required: ["body"], properties: { body: { type: "string" } } } },
];
const run = (args, stdin) => new Promise((res) => {
  const p = execFile("node", [DLOG, ...args], { timeout: 20000 }, (err, out, errout) => res({ ok: !err, text: (out + errout).trim() || (err ? String(err.message) : "ok") }));
  if (stdin !== undefined) p.stdin.end(stdin);
});
const call = async (name, a = {}) => {
  if (name === "dobby_log") {
    const args = [String(a.title ?? ""), "--status", a.status || "done", "--what", String(a.what ?? "")];
    for (const k of ["why", "next", "agent", "repo"]) if (a[k]) args.push(`--${k}`, String(a[k]));
    args.push("--rebuild");
    return run(args);
  }
  if (name === "dobby_eod") return run(["eod", "--rebuild"], String(a.body ?? ""));
  return { ok: false, text: `unknown tool ${name}` };
};
createInterface({ input: process.stdin }).on("line", async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  const reply = (result) => m.id !== undefined && send({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize") return reply({ protocolVersion: m.params?.protocolVersion || "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "dobby-log", version: "1.0.0" } });
  if (m.method === "tools/list") return reply({ tools: TOOLS });
  if (m.method === "tools/call") { const r = await call(m.params?.name, m.params?.arguments); return reply({ content: [{ type: "text", text: r.text }], isError: !r.ok }); }
  if (m.method === "ping") return reply({});
  if (m.id !== undefined) send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "method not found" } });
});
