# Prompting checklist (P01–P03) — reference

Source: Prompting P01–P03 notes and review checklist.

## Expected outcome
Reliable and robust model instructions.

## P01 · Instruction and context design
- Concept: Prompt composition.
- Definition: Instructions and context constrain model output.
- Apply when: Structured generation.
- How it works: Task, context, constraints and output format guide the model response.
- Case study: Extract acceptance criteria as JSON.
- Best practice: Use explicit, testable instructions.
- Core knowledge:
  - system prompt vs user turn,
  - XML tags to separate instructions, context and data,
  - long documents first, question last,
  - state the reason behind each constraint,
  - positive instructions ("do X") rather than only prohibitions.

## P02 · Few-shot examples
- Concept: In-context examples.
- Definition: Examples communicate desired behavior.
- Apply when: Inconsistent output formatting.
- How it works: Representative examples guide model patterns; fixed evaluations compare revisions.
- Case study: Classify bug reports.
- Best practice: Use diverse examples and holdout cases.
- Core knowledge:
  - 3–5 diverse examples wrapped in `<example>` tags,
  - examples match the exact output format,
  - examples kept separate from instructions,
  - step-by-step reasoning or extended thinking for reasoning-heavy tasks.

## P03 · Prompt robustness
- Concept: Instruction boundary protection.
- Definition: Untrusted text must not override trusted instructions.
- Apply when: Document and tool-output processing.
- How it works: Trusted instructions remain separate from data; adversarial tests and validators detect overrides.
- Case study: Malicious instruction inside retrieved ticket.
- Best practice: Validate structured outputs and test injections.
- Core knowledge:
  - Direct vs indirect prompt injection; jailbreak vs injection,
  - the "lethal trifecta" (private data + untrusted content + an outbound channel),
  - allow-lists and output validation.

## Evaluation gateway · Prompting
- **Gate criteria**: ≥90% schema-valid outputs on the evaluation set (team-defined threshold); measurable gain over the previous prompt version on the holdout set.
- **Infinite-loop guard**: Re-prompt-on-validation-error happens at most once or twice, then the call fails visibly — no open-ended self-correction loops.
- **Hallucination guard**: Prompt allows "unknown / not in context"; answers that use supplied documents quote or cite them; evaluation includes questions with no answer in context.
- **Max-retries policy**: Malformed output → re-prompt with the exact validation error, max 2 attempts; never resend an identical prompt expecting a different result.
- **Senior AI architect key point**: Prompts are code: versioned, reviewed, evaluated, pinned to a model. Security rules live in code and permissions, not in prose.

## Module outcome checklist · Prompting
- [ ] Writes prompts with separated instructions, context and data (XML tags) and an explicit output contract (P01).
- [ ] Builds a diverse few-shot set and proves improvement on an unchanged holdout set (P02).
- [ ] Runs an injection test matrix and documents which controls are code-enforced (P03).
- [ ] Validates structured output with a schema before any downstream use.

## Review checklist — Prompting (10 items)
1. **P01** — Writes prompts with separated instructions, context and data (XML tags) and an explicit output contract (P01).
2. **P02** — Builds a diverse few-shot set and proves improvement on an unchanged holdout set (P02).
3. **P03** — Runs an injection test matrix and documents which controls are code-enforced (P03).
4. Validates structured output with a schema before any downstream use.
5. Orders the prompt stable to variable (role, instructions, context, examples, then input and output format), with long documents first and the question last, so the stable prefix can be cached.
6. States the reader, purpose, length and what to do when data is missing (a "none" or "unknown" value), gives the reason behind each constraint, and uses no shouted rules (ALL CAPS, MUST).
7. Uses structured outputs or strict tool schemas for machine-read output, with an escape-hatch value such as `cannot_extract`, and still checks ranges and business rules in code.
8. Reduces hallucination in layers: quote-first or citations, an explicit "insufficient evidence" outcome, and an abstention rate tracked next to accuracy.
9. Picks reasoning depth per route with an effort sweep on the evaluation set, and uses tagged reasoning (`<thinking>` / `<answer>`) only where an auditable trace is needed.
10. Keeps prompts as versioned template files with strict rendering (a missing variable raises), escaped user variables, and the template id, version and hash logged on every call.

Gate: if any checklist item is "Chưa đạt", the module score is capped at 69. "Một phần" / "Đạt" are self-assessed then confirmed by the reviewer.

## Skill module checks · S01, S03–S07 (prompt-improve v2)
- **S01 Agent Skill anatomy:** name = folder (`prompt-improve`), description ≤1024 chars stating what / when / when-not-to-use, SKILL.md concise (<500 lines), long docs in `references/` read only when needed; evidence includes a real agent invocation (`activate_skill` → `prompt-improve`).
- **S03 Skill testing & safety:** baseline before skill vs after skill (4 draft prompts, deterministic 11-check rubric); bộ ca should-trigger / should-not-trigger có nhãn (≥20, gồm near-miss); scripts + libraries reviewed (`references/script-review.md`); fixed scripts only read/write bounded, eval scripts guarded by `--run` + `ALLOW_MODEL_CALLS=1`.
- **S04 Description & trigger engineering:** precision ≥0.90, recall ≥0.85, accuracy ≥0.90 trên ≥20 prompt có nhãn và tốt hơn baseline (`tests/trigger-cases.json`, `scripts/run-trigger-eval.mjs`); im lặng với câu hỏi không liên quan và near-miss (image/shell/UI prompt, SQL, code review).
- **S05 Skill runtime, tools, scripts & permissions:** bảng quyền rõ ràng (`references/permissions.md`); thao tác dễ hỏng/dễ phá hoại chạy bằng script cố định (`validate-prompt.mjs`, `render-prompt.mjs`), không để agent tự ứng biến; không web/install/delete/secret.
- **S06 Skill instructions: workflows & feedback loops:** các bước theo thứ tự + điểm quyết định; vòng kiểm tra → sửa giới hạn **tối đa 2 lần**; có log một lần chạy thật với vòng sửa lỗi (`docs/skill-evidence/s06-demo-run.log`).
- **S07 Skill distribution & lifecycle:** owner, version, changelog, ngày review/ngừng dùng (`README.md`, `docs/skills-changelog.md`); thay đổi qua PR có changelog + kết quả đánh giá.
