# Autonomy level & why an agent beats a fixed workflow (AG 01)

- **Chosen level:** **L2 — bounded autonomous agent with human approval for irreversible actions.**
- **Task in mock project:** triage a failing CI/QA run, inspect logs/checks, write/repair QA artifacts, stop cleanly on limits.
- **Why agent instead of fixed workflow:** the next action depends on runtime observations (log lines, test results, file contents, tool errors). A fixed workflow cannot branch on those observations, replan after a failed step, or decide to stop/escalate from evidence. The loop is still bounded by code: steps, turns, tokens, cost, wall-clock, no-progress, completion gate and escalation to human.
- **Why not L3/L4:** background/long-running autonomy needs broader write/production access that the mock project does not grant. Default permission mode is read-only (`plan`); writes happen only in explicit `execute` mode; `delete_file` requires explicit human approval; dangerous shell commands are denied by a code hook before execution.
- **Boundaries in code:** `agent/config/runtime.json` (`limits`, `toolPolicy`), `agent/config/guardrails.json`, `agent/lib/loop.mjs`, `agent/lib/guardrails.mjs`.
