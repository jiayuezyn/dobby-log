# Contributing

- Zero runtime dependencies (node >= 18, python3, sh). Keep it that way.
- Local-first: no telemetry, no network, no LLM calls in the core path.
- `sh tests/smoke.sh` must pass; CI runs it plus a leak check on `examples/`.
- Never commit real logs. `examples/logs/` is fake data only.
