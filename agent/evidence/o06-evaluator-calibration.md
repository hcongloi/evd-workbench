# O06 / G6 #6 — Evaluator calibration

- Ratings count: **36** (required 30–50): in range=true
- Fixture: mock-project calibration fixture (36 ratings shaped from rubric; replace with real domain-expert ratings before production)
- Generator: `mock-generator-a` / `gen-prompt-v3` · Evaluator: `mock-evaluator-b` / `eval-rubric-v2` (different model & prompt)
- Metrics: MAE=0.417, exact agreement=58.3%, within±1=100.0%, Pearson=0.909
- Threshold: within±1 ≥ 80%, ratings 30–50 → **PASS**

> Transparency note: mock-project calibration fixture (36 ratings shaped from rubric; replace with real domain-expert ratings before production). The fixture is a mock-project artifact; production must replace it with real domain-expert human ratings.
