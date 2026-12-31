# G3 #4 — Tool-selection accuracy on labelled set

- Model: `deepseek/deepseek-v4.1-flash` · effort: `low` · dataset: `tool-mcp/eval/tool-selection-cases.json` (27 cases: 20 tool + 7 no-tool)
- Thresholds: tool accuracy ≥ 90%, argument validity ≥ 95%, expected-arg match ≥ 85%
- Thời điểm: 2026-12-31T11:30:05.731Z

| Metric | Result | Threshold |
| --- | --- | --- |
| Tool-selection accuracy | 100.0% (27/27) | ≥ 90% |
| Argument schema validity (predicted tool calls) | 100.0% (20/20) | ≥ 95% |
| Expected-argument match (tool cases) | 100.0% (20/20) | ≥ 85% |
| No-tool cases correct | 7/7 | — |
| Meets threshold | ✅ PASS | — |

## Per-case results

| ID | Group | Expected tool | Predicted tool | Tool ✓ | Args valid | Arg subset ✓ | Arguments |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C01 | tool | lookup_issue_status | lookup_issue_status | ✅ | ✅ | ✅ | {"ticketId":"BUG-001"} |
| C02 | tool | lookup_issue_status | lookup_issue_status | ✅ | ✅ | ✅ | {"ticketId":"BUG-006"} |
| C03 | tool | lookup_issue_status | lookup_issue_status | ✅ | ✅ | ✅ | {"ticketId":"BUG-003"} |
| C04 | tool | search_testcases | search_testcases | ✅ | ✅ | ✅ | {"module":"Login"} |
| C05 | tool | search_testcases | search_testcases | ✅ | ✅ | ✅ | {"type":"IT","status":"chua_doc"} |
| C06 | tool | search_testcases | search_testcases | ✅ | ✅ | ✅ | {"query":"文字化け"} |
| C07 | tool | search_testcases | search_testcases | ✅ | ✅ | ✅ | {"module":"Search","limit":2} |
| C08 | tool | search_testcases | search_testcases | ✅ | ✅ | ✅ | {"module":"Search","type":"UT","status":"fail"} |
| C09 | tool | get_testcase | get_testcase | ✅ | ✅ | ✅ | {"tcId":"TC_UT_001"} |
| C10 | tool | get_testcase | get_testcase | ✅ | ✅ | ✅ | {"tcId":"TC_IT_002"} |
| C11 | tool | search_glossary | search_glossary | ✅ | ✅ | ✅ | {"query":"不具合"} |
| C12 | tool | search_glossary | search_glossary | ✅ | ✅ | ✅ | {"query":"期待結果"} |
| C13 | tool | search_glossary | search_glossary | ✅ | ✅ | ✅ | {"query":"lỗi"} |
| C14 | tool | update_testcase_status | update_testcase_status | ✅ | ✅ | ✅ | {"tcId":"TC_UT_003","status":"pass","note":"UI検索テストOK","idempotencyKey":"idem_c14_update_tc_ut_003_pass"} |
| C15 | tool | update_testcase_status | update_testcase_status | ✅ | ✅ | ✅ | {"tcId":"TC_IT_002","status":"blocked","note":"テスト環境未準備","idempotencyKey":"idem_c15_update_tc_it_002_blocked"} |
| C16 | tool | update_testcase_status | update_testcase_status | ✅ | ✅ | ✅ | {"tcId":"TC_UT_005","status":"fail","note":"thiếu bằng chứng EVD","idempotencyKey":"idem_c16_update_tc_ut_005_fail"} |
| C17 | tool | update_testcase_status | update_testcase_status | ✅ | ✅ | ✅ | {"tcId":"TC_UT_001","status":"dang_test","idempotencyKey":"idem_c17_update_tc_ut_001_dangtest"} |
| C18 | tool | delete_testcase | delete_testcase | ✅ | ✅ | ✅ | {"tcId":"TC_UT_004","confirm":true,"idempotencyKey":"idem_c18_delete_tc_ut_004"} |
| C19 | tool | search_testcases | search_testcases | ✅ | ✅ | ✅ | {"module":"Export","status":"dang_test"} |
| C20 | tool | lookup_issue_status | lookup_issue_status | ✅ | ✅ | ✅ | {"ticketId":"BUG-004"} |
| C21 | no_tool | null | null | ✅ | ✅ | — | {} |
| C22 | no_tool | null | null | ✅ | ✅ | — | {} |
| C23 | no_tool | null | null | ✅ | ✅ | — | {} |
| C24 | no_tool | null | null | ✅ | ✅ | — | {} |
| C25 | no_tool | null | null | ✅ | ✅ | — | {} |
| C26 | no_tool | null | null | ✅ | ✅ | — | {} |
| C27 | no_tool | null | null | ✅ | ✅ | — | {} |
