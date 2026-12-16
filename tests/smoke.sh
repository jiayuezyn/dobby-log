#!/bin/sh
# smoke: init -> log -> where/digest/weekly -> dashboard, in a throwaway DOBBY_HOME. Needs node>=18 + python3.
set -eu
HERE=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/scripts" "$T/logs"
cp "$HERE"/scripts/* "$T/scripts/"
cp -R "$HERE/skills" "$HERE/hooks" "$HERE/examples" "$T/"
export DOBBY_HOME="$T" DOBBY_TZ="UTC"
D="sh $T/scripts/dlog"
$D init --owner Tester --domain engineering >/dev/null
# init: validation, re-init keeps keys, demo, install (into temp dirs, never real ~/.claude)
$D init --coach nope >/dev/null 2>&1 && { echo "FAIL: bad coach accepted"; exit 1; } || true
$D init --domain nope >/dev/null 2>&1 && { echo "FAIL: bad domain accepted"; exit 1; } || true
$D init --tz Not/AZone >/dev/null 2>&1 && { echo "FAIL: bad tz accepted"; exit 1; } || true
node -e 'const f=process.argv[1],c=require(f);c.repos=["x"];require("fs").writeFileSync(f,JSON.stringify(c))' "$T/dobby.config.json"
$D init --coach mirror >/dev/null
grep -q '"repos"' "$T/dobby.config.json" && grep -q '"owner": "Tester"' "$T/dobby.config.json" || { echo "FAIL: re-init dropped keys"; exit 1; }
$D init --dry-run --owner Zed >/dev/null; grep -q Zed "$T/dobby.config.json" && { echo "FAIL: dry-run wrote"; exit 1; } || true
echo '{"theme":"x"}' > "$T/settings.json"
$D init --install --no-build --skills-dir "$T/sk" --settings "$T/settings.json" >/dev/null
$D init --install --no-build --skills-dir "$T/sk" --settings "$T/settings.json" >/dev/null
[ -f "$T/sk/dobby-log/SKILL.md" ] || { echo "FAIL: skill not installed"; exit 1; }
[ "$(grep -c dobby-log-reminder "$T/settings.json")" = 1 ] && grep -q '"theme"' "$T/settings.json" || { echo "FAIL: hook not idempotent/merged"; exit 1; }
$D "Fix login" --status done --what "guard added" --why "callers unified" --next "watch errors" --agent test >/dev/null
$D "Fix login" --status done --what "dup" >/dev/null 2>&1 && { echo "FAIL: duplicate title accepted"; exit 1; } || true
$D "Cart bug" --status blocked --what "repro fails" --next "ask QA" --agent test >/dev/null
printf '### 💡 Conclusion\nOne. Two. Three. Four. Five.\n' | $D eod >/dev/null
printf 'no conclusion\n' | $D eod >/dev/null 2>&1 && { echo "FAIL: EOD without conclusion accepted"; exit 1; } || true
$D where | grep -q "cart" || { echo "FAIL: where"; exit 1; }
$D digest >/dev/null
$D weekly --no-save >/dev/null
cp "$HERE"/examples/logs/*.md "$T/logs/" 2>/dev/null || true
python3 -I "$T/scripts/build_dashboard.py" "$T/out.html" >/dev/null
grep -q "Dobby Log" "$T/out.html" && grep -q "viewSetup" "$T/out.html" || { echo "FAIL: dashboard"; exit 1; }
# the built HTML must not leak an absolute path to the dobby folder or the user's home
! grep -qF "$T" "$T/out.html" || { echo "FAIL: dashboard HTML leaks absolute dobby path"; exit 1; }
! grep -qE '"?/Users/|/home/[a-z]' "$T/out.html" || { echo "FAIL: dashboard HTML leaks an absolute home path"; exit 1; }

# a fresh init must print only paths inside its own folder
T2=$(mktemp -d); trap 'rm -rf "$T" "$T2"' EXIT
mkdir -p "$T2/scripts" "$T2/logs"; cp "$HERE"/scripts/* "$T2/scripts/"
out=$(DOBBY_HOME="$T2" DOBBY_TZ=UTC sh "$T2/scripts/dlog" init --owner T 2>&1)
! printf '%s\n' "$out" | grep -qF "$HERE" || { echo "FAIL: init printed a path outside its folder"; exit 1; }

# --demo with examples/logs missing must be a clear error, not a silent skip
rm -rf "$T2"; T2=$(mktemp -d); trap 'rm -rf "$T" "$T2"' EXIT
mkdir -p "$T2/scripts" "$T2/logs"; cp "$HERE"/scripts/* "$T2/scripts/"
if DOBBY_HOME="$T2" DOBBY_TZ=UTC sh "$T2/scripts/dlog" init --demo >/dev/null 2>"$T2/err"; then
  echo "FAIL: --demo with missing examples/logs should exit non-zero"; exit 1
fi
grep -q "examples/logs not found" "$T2/err" || { echo "FAIL: --demo error message unclear"; exit 1; }

echo "smoke ok"
