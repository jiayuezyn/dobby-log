// shared by the dlog scripts: where the dobby folder is, its config, and the timezone.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = process.env.DOBBY_HOME || join(dirname(fileURLToPath(import.meta.url)), "..");
export const LOGS = join(ROOT, "logs");
export const CFG = (() => {
  try { return existsSync(join(ROOT, "dobby.config.json")) ? JSON.parse(readFileSync(join(ROOT, "dobby.config.json"), "utf8")) : {}; }
  catch { return {}; }
})();
// timezone for every timestamp: $DOBBY_TZ > config.timezone > this machine's zone
export const TZ = process.env.DOBBY_TZ || CFG.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export const ymd = (d = new Date()) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
