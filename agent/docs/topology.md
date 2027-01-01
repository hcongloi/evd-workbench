# Topology choice & expected token multiple (AG 13)

| Topology | Expected token multiple | Use when | Risk |
| --- | --- | --- | --- |
| single agent | 1.0x | one intent, short path, low branching | context pollution; misses parallel artifacts |
| router + single worker | 1.1x | classify then delegate to exactly one specialist | not useful for independent subtasks |
| **supervisor / orchestrator-workers** (chosen for multi-component QA tasks) | **2.4x** | 2–4 independent subtasks with isolated contexts, bounded fan-out, synthesis/evaluator | extra token cost; needs synthesis provenance + failed-subtask reporting |
| hierarchical | 4.0x | very large programs with sub-supervisors | overhead only justified at scale |
| handoffs | 1.6x | sequential specialist handoff, no parallelism | state handoff errors; no parallel speedup |

**Decision:** use **router + single worker** when there is one component/intent (e.g., a single bug status lookup); use **supervisor/orchestrator-workers** when the task has multiple independent components (docs/tests/review or multiple QA subsystems). Config: `agent/config/topology.json`.

Measured comparison (mock scripted evaluation, `agent/evidence/g5-quality-cost.md`): quality gain vs single-agent baseline and observed extra token cost are reported together; the mock harness keeps single-intent tasks at 1.0–1.1x and only fans out multi-component tasks.
