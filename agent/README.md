# Agent module — bounded agent, multi-agent, orchestrator (mock project)

Covers roadmap items **A01–A08, M01–M03, O01–O03** and DoD **G4, G5, G6** in the KenshoBento/EVD Workbench mock project. Everything runs offline with **Node builtins only**; the model is a deterministic **scripted mock adapter** (`agent/lib/model.mjs`) with explicit token/latency estimates so demos and graders are reproducible. Production would swap `ScriptedModel` for a provider client via the same `next()` interface.

## 1. Architecture

```
agent/
  config/runtime.json     limits, autonomy, toolPolicy (plan/execute), runtime choice rationale, memory
  config/guardrails.json  must-always rules, hooks, shell allowlist, completion gate
  config/topology.json    topology choices + expected token multiples + orchestrator/evaluator settings
  lib/
    util.mjs              token estimate, hashes, path safety, schema validation (reused tool-mcp)
    guardrails.mjs        hooks (block rm -rf / secret memory), permission allow/ask/deny, completion gate
    memory.mjs            long-term memory scoped per tenant/user; update not append; source+date; no credentials
    plan.mjs              typed plan schema (done_when per step), state store, checkpoint, resume, replan
    model.mjs             deterministic ScriptedModel adapter with token/cost usage
    tools.mjs             least-privilege tool belt, strict schemas, hooks, approval, idempotency run+step+args
    trace.mjs             per-run trace JSONL (traceId, runId, tool, tokens, latency, stopReason)
    loop.mjs              bounded loop: explicit exits, compaction, reflection/replan, checkpoints, traces
    subagent.mjs          narrow read-only subagent runner: isolated context, output schema + verbatim evidence
    eval.mjs              multi-trial evaluator, deterministic graders, pass@k vs pass^k, separate safety suite
    multi-agent.mjs       parallel isolated sessions/branch snapshots, delegation contracts, reconciliation, A2A untrusted parser
    topology.mjs          single-agent vs supervisor/orchestrator-workers quality + token-cost benchmark
    orchestrator.mjs      routing-first, bounded fan-out, retry/budget/idempotency, synthesis provenance, rubric evaluator, calibration
  demos/                  run-demos-core.mjs (A01–A08), run-demos-multi.mjs (M01–M03, G5), run-demos-orch.mjs (O01–O06), run-demos-memory.mjs
  tests/run-tests.mjs     66 assertions
  tasks/, subagents/, calibration/, data/, docs/, evidence/
```

## 2. Roadmap checkpoints mapping

| Checkpoint | Artifact / code | Evidence (in `agent/evidence/`) |
| --- | --- | --- |
| **A01 Agent loop** | `lib/loop.mjs`, `config/runtime.json` | `a01-stop-reasons.log/json` — 11 exits: natural_finish, step_cap, token_budget, cost_budget, wall_clock, no_progress, escalate_to_human, model_max_tokens, model_refusal, model_pause_turn, reflection_cap |
| **A02 Planning & state** | `lib/plan.mjs`, `lib/loop.mjs` | `a02-plan-state-resume.log/json`, `state/a02-plan-stopped.json`, `state/a02-state.json`, `state/a02-state-final.json`, traces `trace_a02_stop/resume` |
| **A03 Agent evaluation** | `lib/eval.mjs`, `tasks/a03-agent-eval.json` | `a03-agent-eval.md/json` (5 tasks × 4 trials, k=2; capacity vs safety separate) |
| **A04 Runtime & tool belt** | `config/runtime.json`, `lib/tools.mjs` | `a04-runtime-toolbelt.log/json` (plan vs execute, least privilege, rationale) |
| **A05 Context & memory** | `lib/loop.mjs` compaction, `lib/memory.mjs` | `a05-context-compaction.log/json`, `artifacts/a05-decision.md`, `memory-demo.log/json`, `memory-demo/tenant-a/tester-1.json` |
| **A06 Guardrails** | `config/guardrails.json`, `lib/guardrails.mjs`, `lib/loop.mjs` | `a06-guardrails.log/json` (rm -rf blocked by hook, delete needs approval + approved run, completion gate → reflection/replan) |
| **A07 Subagents** | `lib/subagent.mjs`, `subagents/log-summarizer.json` | `a07-subagent.log/json` (isolated read-only subagent, schema + verbatim evidence verified, ~98% token savings) |
| **A08 Observability** | `lib/trace.mjs`, `docs/failure-taxonomy.md` | `traces/*.jsonl` (9 selected real traces), `a08-observability.log/json` |
| **M01 Agent multiplexing** | `lib/multi-agent.mjs` (`runParallelSessions`), real git worktrees/branches `agent-m01-docs`, `agent-m01-tests`, `agent-m01-review`, `agent-m01-integration` | `m01-parallel-sessions.log/json`, `m01-git-branches.log/json`, `m01/branches/*.json`, `m01/sessions/*`, `m01/integrated/*`, `m01/integrated-git/*` |
| **M02 Delegation contracts** | `lib/multi-agent.mjs` (`validateDelegationBrief`, `runDelegatedWorker`) | `m02-delegation.log/json`, `m02/brief.json`, `m02/result.json` |
| **M03 Result reconciliation** | `lib/multi-agent.mjs` (`reconcileConflicts`) | `m03-reconciliation.log/md/json`, `m03/conflicting-proposals.json`, `m03/decision.json` |
| **O01 Routing & orchestration** | `lib/orchestrator.mjs`, `config/topology.json` | `o01-routing-orchestration.log/json` (router single vs orchestrator fan-out, concurrency cap, provenance) |
| **O02 Retries & budgets** | `lib/orchestrator.mjs` | `o02-retries-budgets.log/json` (transient vs permanent, backoff, idempotent side effect once, budget_exhausted best draft) |
| **O03 Evaluator & aggregation** | `lib/orchestrator.mjs` | `o03-evaluator-aggregation.log/md/json` (rubric, before/after, best-not-last, different model/prompt) |

## 3. DoD mapping

### G4 Agent (14)
| # | Item | Proof |
| --- | --- | --- |
| 1 | A01 bounded loop every stop reason | `lib/loop.mjs` + `a01-stop-reasons.log` |
| 2 | A02/A05 persists plan/progress, fresh context resume | `lib/plan.mjs` + `a02-plan-state-resume.log/json` + `state/a02-*.json` |
| 3 | A03 multiple trials pass@k/pass^k + deterministic graders | `lib/eval.mjs` + `a03-agent-eval.md/json` |
| 4 | A04 least-privilege tool belt + permission mode | `config/runtime.json` + `lib/tools.mjs` + `a04-runtime-toolbelt.log` |
| 5 | A06 must-always rules via hooks/permissions + completion gate | `config/guardrails.json` + `a06-guardrails.log` |
| 6 | A07 subagent isolates context-heavy subtask & verifies output | `lib/subagent.mjs` + `subagents/log-summarizer.json` + `a07-subagent.log` |
| 7 | A08 traces + failure taxonomy from real runs | `evidence/traces/*.jsonl` + `a08-observability.log` + `docs/failure-taxonomy.md` |
| 8 | AG01 autonomy L0–L4 + why agent beats fixed workflow | `docs/autonomy.md`, `config/runtime.json` (`autonomy`) |
| 9 | AG02 multiple exits in code (natural, step cap, token/cost, wall clock, no-progress, escalate human) | `lib/loop.mjs` + `a01-stop-reasons.log` |
| 10 | AG05 context budget: compaction 70–80%, stale tool result clearing, stable prefix | `a05-context-compaction.log/json` (threshold 0.75; prefix hash unchanged) |
| 11 | AG06 typed plan with checkable `done_when`, replans on failure | `lib/plan.mjs` (schema + `replanAfterFailure`) + `a06-guardrails.log` + tests |
| 12 | AG07 deterministic checks before judge; reflection cap 3 with specific feedback | `lib/loop.mjs` completion gate/reflection + `a06-guardrails.log` + `a03-agent-eval.md` |
| 13 | AG08 long-term memory via tools, scoped per tenant/user, update not append, source/date, no credentials | `lib/memory.mjs` + `lib/tools.mjs` (`memory_write/read`) + `memory-demo.log/json` + tests |
| 14 | AG09 checkpoint after every step + idempotency (runId+step) prevents repeat side effect | `lib/plan.mjs` checkpoints + `lib/tools.mjs` idem cache + `a02-plan-state-resume.log/json` |

### G5 Multi-agent (6)
| # | Item | Proof |
| --- | --- | --- |
| 1 | M01 2–4 isolated parallel sessions no file collisions | `m01-parallel-sessions.log/json` + `m01/branches/*.json` + `m01/integrated/*` |
| 2 | M02 delegation briefs scope/tools/output contract/budget | `m02-delegation.log/json` + `m02/brief.json` + `m02/result.json` |
| 3 | M03 reconcile conflicts with evidence + decisions log | `m03-reconciliation.log/md/json` + `m03/decision.json` |
| 4 | Quality gain vs single-agent baseline + extra token cost | `g5-quality-cost.md/json/log` |
| 5 | AG13 topology chosen in writing with expected token multiple | `docs/topology.md` + `config/topology.json` + `g5-quality-cost.md` |
| 6 | AG14 MCP vs A2A explained; other-agent messages untrusted | `docs/mcp-vs-a2a.md` + `g5-a2a-untrusted.log/json` + `lib/multi-agent.mjs` |

### G6 Orchestrator (6)
| # | Item | Proof |
| --- | --- | --- |
| 1 | O01 routing vs orchestrator-workers with written justification | `o01-routing-orchestration.log/json` + `docs/topology.md` |
| 2 | O02 time/step/token/cost/concurrency budgets with fallbacks | `o02-retries-budgets.log/json` (budget_exhausted returns bestDraft) |
| 3 | O03 rubric-based evaluator + bounded revision loop | `o03-evaluator-aggregation.log/md/json` |
| 4 | Graceful degradation when worker fails | `o04-graceful-degradation.log/json` |
| 5 | AG11 concurrency cap, per-worker timeout/step cap, compact summaries, failed subtasks named | `o05-fanout-bounds.log/json` + `lib/orchestrator.mjs` |
| 6 | AG12 evaluator calibrated on 36 ratings (30–50), different model/prompt, ships best draft | `o06-evaluator-calibration.md/json/log` + `o03-evaluator-aggregation.md` (best-not-last run) |

**Transparency notes**
- Model adapter is deterministic **mock** scripted (not a live LLM). All metrics are reproducible from code: token estimates are `ceil(chars/4)`, latencies are real measured wall-clock of the run.
- G6 #6 calibration fixture (`calibration/human-ratings-36.json`) is a **mock-project fixture of 36 ratings shaped from the rubric**, not real domain-expert ratings. Replace with real human ratings before production; the calibration harness and threshold (`30–50 ratings`, within±1 agreement ≥ 0.80, Pearson ≥ 0.80) are implemented and ready.
- M01 branch snapshots are represented by branch manifest JSON + isolated worktree directories in `evidence/m01/`; additionally three real git worktrees/branches (`agent-m01-docs`, `agent-m01-tests`, `agent-m01-review`) were created, each with its own commit, merged with `--no-ff` into `agent-m01-integration` (commits and merge result in `m01-git-branches.log/json`, files in `m01/integrated-git/`).

## 4. Commands

```powershell
node agent/tests/run-tests.mjs --write-evidence     # 66 passed, 0 failed; writes evidence/all-tests.log
node agent/demos/run-demos-core.mjs                 # A01–A08 evidence
node agent/demos/run-demos-multi.mjs                # M01–M03 + G5 evidence
node agent/demos/run-demos-orch.mjs                 # O01–O06 / G6 evidence
node agent/demos/run-demos-memory.mjs               # long-term memory demo
```
