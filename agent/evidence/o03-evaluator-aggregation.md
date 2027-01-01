# O03 — Evaluator & aggregation

- Generator model/prompt: `mock-generator-a` / `gen-prompt-v3`
- Evaluator model/prompt: `mock-evaluator-b` / `eval-rubric-v2` (different model/prompt)
- Bounded revision: maxRevisions=2, candidates evaluated ≤ 2

## Run 1 — before vs after revision

| Version | Score | Passed | Feedback |
| --- | --- | --- | --- |
| v1 | 2/5 | ❌ | Add missing required sections: Evidence:, [worker-. Name failed subtasks explicitly after "Failed subtasks:". Add worker evidence citation e.g. [worker-name] and "Evidence:". |
| v2 | 5/5 | ✅ | All rubric items satisfied. |

Shipped: **v2** (score 5/5), stopped=passed, revisions used=1.

## Run 2 — ships best draft, not last

| Version | Score | Passed | Feedback |
| --- | --- | --- | --- |
| v1 | 3/5 | ❌ | Add missing required sections: [worker-. Name failed subtasks explicitly after "Failed subtasks:". |
| v2 | 4/5 | ❌ | Keep the synthesis between 1 and 500 characters. |
| v3 | 2/5 | ❌ | Add missing required sections: Evidence:, [worker-. Name failed subtasks explicitly after "Failed subtasks:". Add worker evidence citation e.g. [worker-name] and "Evidence:". |

Shipped **v2** (score 4), last generated was v3 (score 2); shippedBestNotLast=true; bounded=true.
