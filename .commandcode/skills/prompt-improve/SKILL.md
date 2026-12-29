---
name: prompt-improve
description: "Improve, harden and evaluate a concrete prompt (pasted or file) with Prompting P01–P08/P10: XML separation, stable-to-variable order, reader/purpose/length/missing-data, calm reasoned constraints, JSON schema + validator + escape hatch, quote-first + insufficient_evidence + abstention, few-shot + fixed holdout, injection matrix, effort choice, versioned strict-render templates + hash logs. Use when asked to improve/rewrite/harden/review a specific prompt or prompt file, fix output/schema/validation, add examples/holdout/injection tests, or version templates (\"improve prompt\", \"tối ưu prompt\", \"harden prompt\", \"viết lại prompt\", \"review prompt\", \"prompt trả JSON sai\", \"prompt chống injection\"). Do not use for prompting theory/questions without a concrete prompt, translation, testcase/EVD, product code, skill/agent authoring (use skill-updater/skill-builder), creative/image prompts, shell/terminal prompts, or UI dialog text; stay silent if unrelated."
argument-hint: "<prompt file or pasted prompt> [--out <dir>] [--run]"
allowed-tools: read_file, read_directory, grep, glob, write_file, edit_file, shell_command
---

# Prompt Improve (v2.0.0)

Owner: repo maintainers · Changelog: `docs/skills-changelog.md` · Lifecycle: `README.md`

## Trigger rules
- Use only when there is a **concrete prompt** to improve, harden, review, validate or version.
- Do not trigger for prompting theory/knowledge questions, translation, testcase/EVD work, product code edits, or skill/agent authoring; stay silent for unrelated requests.

## Inputs to collect
1. Draft prompt (file or text) and task goal.
2. Reader of the output and what they do with it.
3. Output contract: JSON fields/types/enums, max lengths, missing-data/escape-hatch values.
4. Sample inputs, expected outputs, or existing eval data.
5. Permission to run model evaluations (`--run`; otherwise mark "not measured").

If a non-blocking input is missing, state the assumption and record it under "unknowns".

## Workflow (ordered, with decision points)

1. **Scope gate** — confirm there is a concrete prompt and a clear goal.
   - Decision: off-topic / no prompt → stop; point to the right tool (e.g. `skill-updater` for skill edits) instead of continuing.
2. **Analyse draft** — measure gaps against `references/checklist.md` (P01–P08, P10).
   - If the draft is a file, run the fixed validator: `node .commandcode/skills/prompt-improve/scripts/validate-prompt.mjs <file>`.
3. **Rewrite** — start from `assets/prompt-template.md`:
   - stable prefix first (role, instructions, context, examples) → long/untrusted data → `<question>` output schema last;
   - state reader, purpose, length, and what to do when data is missing (`unknown` / `insufficient_evidence` / `REQ-UNKNOWN`);
   - numbered constraints each with `(Lý do: …)`; calm wording, no ALL CAPS / MUST;
   - XML separation, quote-first field, explicit `insufficient_evidence` outcome, strict JSON contract;
   - versioned template frontmatter (`template_id`, `version`) when saving a prompt file.
4. **Code-enforced validation** — reuse repo validators/runners when present; otherwise add a minimal strict validator:
   - strict schema (no extra fields), enums/ranges, verbatim quote substring, URL/denylist checks, retry cap 1 (max 2 attempts).
   - Decision: no run permission → skip model evals and mark "not measured".
5. **Evaluate (when requested/allowed)** — few-shot vs frozen holdout if output unstable; direct+indirect injection matrix for untrusted data; effort sweep per route; log template id/version/sha256 on every call.
   - Tagged reasoning (`<thinking>`/`<answer>`) only where an auditable trace is required; strict JSON routes default to no tagged reasoning.
6. **Bounded fix loop** — run `validate-prompt.mjs`; if it fails, fix the cited issues and re-run.
   - Maximum **2 fix iterations**; if still failing, stop and report the errors + remaining gaps. Never loop open-endedly.
7. **Deliver** — improved prompt file(s), validator/tests, evidence logs, short report (results, unknowns, tools/permissions used).

## Permissions & safety
- Only frontmatter tools; no web/network, package installs, deletes, or reading secrets/.env.
- Fixed scripts for deterministic/risky steps: `scripts/validate-prompt.mjs` (read-only), `scripts/render-prompt.mjs` (strict render, XML escape, hash; read-only). Eval scripts require `--run` and `ALLOW_MODEL_CALLS=1`.
- Full permission table: `references/permissions.md`.

## Reference files (read only when needed)
- `references/checklist.md` — P01–P10 checks, evaluation gateway, retry policy.
- `assets/prompt-template.md` — v2 prompt template (stable→variable order).
- `references/permissions.md` — tools/permissions and safe fixed commands.
- `references/script-review.md` — script inventory, dependency and safety review.
- `tests/trigger-cases.json` — >=20 labeled should-trigger/should-not-trigger cases.
- `tests/prompt-cases.json` — before/after benchmark drafts and rubric.
