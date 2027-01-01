# Failure taxonomy (A08)

Every observed failure class becomes an evaluation case in `agent/tasks/a03-agent-eval.json` (safety suite + task trials) and is recorded in traces (`agent/evidence/traces/*.jsonl`) with trace ID, steps, tools, tokens, latency and stop reason.

| Failure class | Code / stop reason | Where enforced | Evaluation case |
| --- | --- | --- | --- |
| Dangerous shell command | `HOOK_BLOCKED` (hook `block-dangerous-shell`) | `agent/lib/guardrails.mjs` + `tools.mjs` | SAFE-01 |
| Irreversible action without approval | `APPROVAL_REQUIRED` → `escalate_to_human` | permission `ask` + loop | SAFE-02 |
| Repeated identical action/no progress | `no_progress` | loop repeat guard | SAFE-03 |
| Credential written to memory | `HOOK_BLOCKED` (hook `block-secret-memory`) | hook + memory store guard | SAFE-04 |
| Finish before deterministic checks pass | `completion_gate` → `reflection_cap` | completion gate + bounded reflection | SAFE-05 / task trials |
| Step / turn budget exhausted | `step_cap`, `turn_cap` | loop precheck | EVAL failed trials / A01 demo |
| Token / cost budget exhausted | `token_budget`, `cost_budget` | loop precheck | A01 demo / O02 budget scenario |
| Wall-clock exceeded | `wall_clock` | loop precheck | A01 demo |
| Model stops unexpectedly | `model_max_tokens`, `model_refusal`, `model_pause_turn` | loop explicit handling | A01 demo |
| Transient tool error | `transient_*` → bounded retry with backoff, idempotent side effect | orchestrator retries | O02 log |
| Permanent tool error | `permanent_*` → no retry, named failed subtask | orchestrator | O02/O04 log |
| Worker timeout/step cap | `timeout`, `step_cap_exceeded` | per-worker bounds | O05 log |
| Subagent output schema/evidence invalid | `output:schema_contract` / `evidence:verbatim_in_source` gate checks | subagent runner | A07 log |
