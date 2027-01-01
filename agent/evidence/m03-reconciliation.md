# M03 — Reconciliation of conflicting API proposals

- Integration owner: lead-integrator (KenshoBento QA lead)
- Final decision: **API-A** (PATCH /api/v1/testcases/{tcId}/status)
- Rationale: Chosen API-A (worker-api-senior) because deterministic contract tests passed 5/5 vs API-B: 1/5. Integration owner lead-integrator (KenshoBento QA lead) owns the merged result; conflicts resolved by tests, not by majority.

## Evidence (deterministic contract tests)

| Proposal | Test | Passed | Detail |
| --- | --- | --- | --- |
| API-A | contractVersion=v1 | ✅ | contractVersion=v1 |
| API-A | versioned basePath /api/v1 | ✅ | basePath=/api/v1 |
| API-A | update endpoint is PATCH/PUT or carries idempotency header | ✅ | [{"method":"PATCH","path":"/api/v1/testcases/{tcId}/status","idempotencyHeader":"Idempotency-Key"}] |
| API-A | every write endpoint requires Idempotency-Key header | ✅ | headers=Idempotency-Key |
| API-A | error shape is structured {code,message} | ✅ | {"code":"string","message":"string"} |
| API-B | contractVersion=v1 | ✅ | contractVersion=v1 |
| API-B | versioned basePath /api/v1 | ❌ | basePath=/testcases |
| API-B | update endpoint is PATCH/PUT or carries idempotency header | ❌ | [{"method":"POST","path":"/testcases/{id}/status","idempotencyHeader":null}] |
| API-B | every write endpoint requires Idempotency-Key header | ❌ | headers= |
| API-B | error shape is structured {code,message} | ❌ | "string" |

Files: agent/evidence/m03/conflicting-proposals.json · decision.json
