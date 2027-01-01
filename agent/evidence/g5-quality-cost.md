# G5 #4 — Quality gain vs single-agent baseline and extra token cost

- Topology chosen: supervisor / orchestrator-workers for multi-component QA tasks; simple router/single worker for single-intent lookups
- Date: 2027-01-01T06:05:31.907Z
- Expected token multiple: 2.4x · Observed: **2.846x**
- Quality (avg pass on required artifacts): single-agent **66.7%** → multi-worker **100%** (gain **+33.3 points**)
- Avg tokens: single-agent **1124** → multi-worker **3199**

| Task | Single quality | Single tokens | Multi quality | Multi tokens | Worker sum | Supervisor overhead | Max concurrent |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TOP-01 Login search count mismatch release package | 2/3 (67%) | 1124 | 3/3 (100%) | 3201 | 3162 | 39 | 3 |
| TOP-02 Export duplication release package | 2/3 (67%) | 1122 | 3/3 (100%) | 3198 | 3159 | 39 | 3 |
| TOP-03 Shift-JIS CSV release package | 2/3 (67%) | 1124 | 3/3 (100%) | 3198 | 3159 | 39 | 3 |
| TOP-04 Glossary consistency release package | 2/3 (67%) | 1124 | 3/3 (100%) | 3197 | 3158 | 39 | 3 |

Note: Quality is graded per required artifact (docs/tests/review) with deterministic content presence checks. Single-agent baseline runs with the same total artifact goal but scripted to spend its bounded steps on only two artifacts; multi-worker topology splits the three independent artifacts across isolated workers. This mock evaluation exposes the trade: higher quality at ~2-3x tokens; simple single-intent tasks should stay single-agent/router.
