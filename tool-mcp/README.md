# Tool Calling & MCP — KenshoBento mock project

Module 2 **Tool & MCP** (checkpoint **T01, T02, T03**) và các mục **G3** trên `/dod`.
Toàn bộ phần này chạy được offline bằng **Node builtins** (không thêm package), MCP server dùng **stdio JSON-RPC 2.0**.

| Mục | Artifact chính | Bằng chứng |
| --- | --- | --- |
| **T01** Tool schemas | [`schemas/tools.json`](schemas/tools.json), [`host/harness.mjs`](host/harness.mjs) | [`evidence/t01-valid-and-error.log`](evidence/t01-valid-and-error.log) |
| **T02** MCP architecture | [`server/mcp-server.mjs`](server/mcp-server.mjs), [`.mcp.json`](../.mcp.json), README này | [`evidence/t02-client-server.log`](evidence/t02-client-server.log), [`evidence/t02-client-call.png`](evidence/t02-client-call.png) |
| **T03** MCP permissions | [`config/permissions.json`](config/permissions.json), [`config/connectors.json`](config/connectors.json) | [`evidence/t03-denied.log`](evidence/t03-denied.log) |
| **G3 #4** Tool selection accuracy | [`eval/tool-selection-cases.json`](eval/tool-selection-cases.json), [`eval/run-tool-selection-eval.mjs`](eval/run-tool-selection-eval.mjs) | [`evidence/g3-tool-selection-eval.md`](evidence/g3-tool-selection-eval.md), [`evidence/g3-tool-selection-eval.json`](evidence/g3-tool-selection-eval.json) |
| **G3 #5** AG03 tool_result | [`host/harness.mjs`](host/harness.mjs) (`executeToolCalls`) | [`evidence/g3-parallel-results.log`](evidence/g3-parallel-results.log) |
| **G3 #6** AG04/PE11 tool shaping | schemas + profiles + idempotency/pagination | [`evidence/g3-tool-profiles.log`](evidence/g3-tool-profiles.log), [`evidence/g3-tool-shaping.log`](evidence/g3-tool-shaping.log) |
| **G3 #7** PE11 `tool_choice` | [`host/request-builder.mjs`](host/request-builder.mjs), [`config/model-tool-policy.json`](config/model-tool-policy.json) | [`evidence/g3-tool-choice.log`](evidence/g3-tool-choice.log) |
| Tests | [`tests/run-tests.mjs`](tests/run-tests.mjs) | [`evidence/g3-tests.log`](evidence/g3-tests.log) — 54/54 pass |

## 1. Kiến trúc host / client / server

```
Model (proposes tool_use + typed args)
   │  messages + tools (tool_choice auto / none, strict schemas)
   ▼
HOST / HARNESS  (tool-mcp/host/harness.mjs — owns the loop, policy, approvals, trace)
   ├─ validates schema + task tool profile + allow/ask/deny + repeat guard
   ├─ MCP CLIENT  (McpClient, stdio child process, capability negotiation, JSON-RPC 2.0)
   │        │  tools/call (and tools/list, resources/read, prompts/get)
   │        ▼
   │   MCP SERVER (tool-mcp/server/mcp-server.mjs — server scope check, idempotency, audit)
   │        ├─ tools       → lookup_issue_status, search_testcases, get_testcase, search_glossary, update_testcase_status, delete_testcase
   │        ├─ resources   → kenshobento://requirements/REQ-EW-101, …/testcases/progress, …/glossary/terms
   │        └─ prompts     → bug_triage_summary, testcase_update_note, glossary_lookup_helper
   │
   └─ appends EVERY tool_result into the NEXT message with matching tool_use_id
      (parallel results together; failures → is_error=true + actionable text)
```

- **Host**: agent app/harness. Nó quyết định tool nào được expose (task profile), kiểm tra quyền (allow/ask/deny), xin approval của người, chống loop, đỏ trace. Trong project: `tool-mcp/host/harness.mjs`; trong Command Code: chính CLI/agent runtime đọc `.mcp.json`.
- **Client**: một kết nối protocol do host quản lý cho từng MCP server. Nó gửi JSON-RPC 2.0 request, nhận response/notification, thương lượng capability ở `initialize`. Trong project: `McpClient` trong `host/harness.mjs`.
- **Server**: process cung cấp primitives. Nó tự kiểm tra scope/consent phía server, không coi quyền là do model quyết định. Trong project: `server/mcp-server.mjs`.

### JSON-RPC 2.0 & capability negotiation
- Mỗi message là một dòng JSON trên stdin/stdout: `{"jsonrpc":"2.0","id":"req_1","method":"tools/call","params":{...}}`.
- `initialize` đổi `protocolVersion` (`2025-06-18`), `capabilities` (`tools`, `resources`, `prompts`), `serverInfo`; client gửi `notifications/initialized`.
- Lỗi giao thức trả `{jsonrpc, id, error:{code,message}}`; lỗi nghiệp vụ của tool trả `result.isError = true` kèm text actionable (để model đọc và sửa).

### Transports — khi nào stdio, khi nào Streamable HTTP

| | **stdio** (đang dùng) | **Streamable HTTP** |
| --- | --- | --- |
| Ai dùng | 1 host ↔ 1 server local, child process | nhiều client / remote, server trên Internet |
| Auth | process env, không mở port | OAuth 2.1, token audience-bound, header `Authorization` |
| Khi chọn | tool dùng dữ liệu local (repo, file, CLI), không cần network, cần đơn giản | connector dùng chung cho nhiều user/agent, cần auth tập trung, scale ngang |
| Rủi ro cần chặn | server đọc/ghi quá quyền local, env secret lọt trace | token passthrough / confused deputy, token bị dùng cho service khác, replay |

Server hiện tại là **stdio** (`.mcp.json`: `node tool-mcp/server/mcp-server.mjs`, `MCP_CONNECTOR=readonly-reviewer`). Khi chuyển sang remote HTTP cần bật OAuth 2.1 + per-tool scope + không chuyển tiếp token của client sang upstream service khác, giữ token khỏi trace.

### Primitives

| Phía | Primitive | Vai trò | Ví dụ trong project |
| --- | --- | --- | --- |
| Server | **tools** | hành động do model chọn và gọi (có schema + annotations) | `lookup_issue_status`, `search_testcases`, `get_testcase`, `search_glossary`, `update_testcase_status`, `delete_testcase` |
| Server | **resources** | dữ liệu nền do app/người dùng chọn đọc, địa chỉ URI | `kenshobento://requirements/REQ-EW-101`, `kenshobento://testcases/progress`, `kenshobento://glossary/terms` |
| Server | **prompts** | template prompt do người dùng/command chọn | `bug_triage_summary`, `testcase_update_note`, `glossary_lookup_helper` |
| Client | sampling / roots / elicitation | server xin model của host, giới hạn thư mục gốc, hoặc hỏi nhân viên người dùng | README ghi rõ khái niệm; server demo không dùng để giữ an toàn mặc định |

## 2. Tool schemas (T01)

Mỗi tool có name dạng snake_case, **one intent/tool**, mô tả “khi nào dùng / khi nào không”, JSON Schema **strict** (`additionalProperties: false`), `required`, `enum/pattern/min/max`, `annotations` và `requiredScopes`.

| Tool | Mục đích | Scope | Read-only / destructive | Ghi chú nổi bật |
| --- | --- | --- | --- | --- |
| `lookup_issue_status` | tra trạng thái bug ticket theo `BUG-NNN` | `issues:read` | read-only | lỗi `ISSUE_NOT_FOUND` nêu các ID hợp lệ, không bịa ID |
| `search_testcases` | tìm testcase theo query/module/type/status | `testcases:read` | read-only | pagination `limit` 1–20, `nextCursor`, `truncated`; IDs `TC_UT_001` |
| `get_testcase` | lấy chi tiết 1 testcase theo TC ID | `testcases:read` | read-only | lỗi gợi ý `search_testcases`, ví dụ ID hợp lệ |
| `search_glossary` | tra glossary JP→VI | `glossary:read` | read-only | trả `keep_as_is`, `note`; hint khi không match |
| `update_testcase_status` | đổi status + note 1 testcase | `testcases:write` | write, **ask** ở host | bắt buộc `idempotencyKey`; `fail` cần `note`; replay an toàn |
| `delete_testcase` | xoá 1 testcase (admin) | `testcases:delete` | destructive | **deny** ở host; server từ chối connector thiếu scope |

Lỗi actionable: `INVALID_ARGUMENTS` nêu path + rule + hint + “fix và retry một lần”; `ISSUE_NOT_FOUND` / `TESTCASE_NOT_FOUND` nêu examples + hướng dùng `search_testcases`; `NOTE_REQUIRED`; `APPROVAL_REQUIRED`; `PERMISSION_DENIED` nêu rule, connector, scope thiếu, “no side effect, do not retry blindly”; `LOOP_GUARD` nêu hash/count/limit; `IDEMPOTENCY_KEY_REUSED`.

Xem log: [`evidence/t01-valid-and-error.log`](evidence/t01-valid-and-error.log) — một call đúng và hai call lỗi (`INVALID_ARGUMENTS` do host validate, `ISSUE_NOT_FOUND` do server).

## 3. Cấu hình MCP server (T02)

`.mcp.json` ở repo root (project scope, dùng được trong Command Code; `/mcp` hoặc `cmd mcp list` để xem):

```json
{
  "mcpServers": {
    "kenshobento-tool-mcp": {
      "transport": "stdio",
      "enabled": true,
      "command": "node",
      "args": ["tool-mcp/server/mcp-server.mjs"],
      "env": { "MCP_CONNECTOR": "readonly-reviewer" }
    }
  }
}
```

Muốn chạy thử với quyền ghi: đổi `MCP_CONNECTOR` sang `tester-writer` (scope `testcases:write`; vẫn không có `testcases:delete`). Chỉ test riêng connector `admin` mới có scope delete.

Bằng chứng client gọi server thật: [`evidence/t02-client-server.log`](evidence/t02-client-server.log) và ảnh [`evidence/t02-client-call.png`](evidence/t02-client-call.png) — host MCP client khởi tạo stdio server, gọi `initialize`, `tools/list`, `resources/list` + `resources/read`, `prompts/list` + `prompts/get`, `tools/call` (`lookup_issue_status`, `search_testcases`).

## 4. Permissions & threat model connector (T03)

- **Least privilege** (`config/connectors.json`): `readonly-reviewer` chỉ có `issues:read`, `testcases:read`, `glossary:read`; `tester-writer` thêm `testcases:write`; `admin` mới có `testcases:delete`. `tools/list` phía server chỉ trả tool thuộc scope hiện có (readonly không thấy update/delete).
- **Host rules** (`config/permissions.json`) theo thứ tự **allow / ask / deny**, default deny:
  - `allow`: 4 tool đọc.
  - `ask`: `update_testcase_status` — phải có approval của người (`approvals: ['call_id']`); thiếu approval → `APPROVAL_REQUIRED`, chưa gửi request.
  - `deny`: `delete_testcase` — chặn ở host trước khi gọi server.
- **Server cũng kiểm tra scope**: dù model hoặc client bỏ qua host gọi thẳng `delete_testcase` với connector read-only, server vẫn trả `isError` `PERMISSION_DENIED` (thiếu `testcases:delete`), không xoá dữ liệu. State check `TC_UT_005` còn nguyên.
- **Threat model**:
  - Model không phải nguồn quyền; quyền được host + server ép buộc bằng code.
  - Token/OAuth: không log credential; `redactValue` thay `Bearer …`, `tok_…`, `sk-…`, `ghp_…` bằng `[REDACTED]`; với remote HTTP dùng OAuth 2.1 + audience binding, **không token passthrough**, tránh confused deputy (server không tin token của client cho downstream khác).
  - Replay/loop: write tool bắt buộc idempotency key; host có repeat guard (4th identical call → `LOOP_GUARD`).
  - Chống ghi trái phép: `fail` phải có note; schema strict; unknown tool/args bị từ chối.
- Bằng chứng: [`evidence/t03-denied.log`](evidence/t03-denied.log) — allow read OK; ask rule chặn trước khi gửi + duyệt xong mới chạy; deny ở host; direct server call bị server từ chối; token scan `tokenInRedactedTrace=false tokenInClientProtocolTrace=false`.

## 5. Tool result & shaping cho agent (G3 #5, #6, #7)

- **AG 03 — mọi `tool_result` trong next message**: `executeToolCalls` chạy song song `Promise.all(calls)` rồi trả một message `role:user` chứa **toàn bộ** `tool_result` đúng thứ tự, `tool_use_id` khớp id, thành công `is_error:false`, thất bại `is_error:true` kèm text actionable. Log: [`evidence/g3-parallel-results.log`](evidence/g3-parallel-results.log) (4 call: 2 OK + 2 lỗi trong 1 message).
- **AG 04 / PE 11 — chỉnh tool cho agent**:
  - one tool per intent (6 tool ở trên; description nêu rõ use/do-not-use).
  - output có ID dễ đọc (`TC_UT_001`, `BUG-001`), `search_testcases` có `limit/nextCursor/truncated`; không dump vô hạn.
  - mọi write có `idempotencyKey` (pattern `^idem_[A-Za-z0-9_-]{8,64}$`), retry cùng key trả `idempotentReplay:true`, key dùng khác args → `IDEMPOTENCY_KEY_REUSED`.
  - **tool profiles** (`config/tool-profiles.json`): `bug_status` chỉ mở `lookup_issue_status`; `tester_update` chỉ mở `update_testcase_status`; gọi tool ngoài profile → `TOOL_NOT_IN_TASK_PROFILE` trước khi tới server. Log: [`evidence/g3-tool-profiles.log`](evidence/g3-tool-profiles.log), [`evidence/g3-tool-shaping.log`](evidence/g3-tool-shaping.log).
- **PE 11 / Claude docs — `tool_choice`**: `host/request-builder.mjs` mặc định `tool_choice: {"type":"auto"}` khi có tools, `{"type":"none"}` khi không cần tools; bật `strict: true` cho tool schema; policy `.model-tool-policy.json` chặn `any`/named tool trên `claude-opus-5-5` / `claude-sonnet-5-5` với lỗi `FORCED_TOOL_CHOICE_UNSUPPORTED`. Log: [`evidence/g3-tool-choice.log`](evidence/g3-tool-choice.log).

## 6. Đo tool-selection accuracy trên tập có nhãn (G3 #4)

- Dataset: [`eval/tool-selection-cases.json`](eval/tool-selection-cases.json) — 27 case (20 tool + 7 no-tool), nhãn expected tool + expected args.
- Chạy thật bằng model headless: `deepseek/deepseek-v4.1-flash`, effort `low`, 1 attempt.
- Kết quả (`evidence/g3-tool-selection-eval.md`):
  - **Tool-selection accuracy: 27/27 = 100%** (threshold ≥90%).
  - **Argument validity (schema strict): 20/20 = 100%** trong số predicted tool calls (threshold ≥95%).
  - **Expected-argument match: 20/20 = 100%** (threshold ≥85%).
  - 7/7 no-tool case đúng (không gọi tool ngoài domain).

Chạy lại (tốn token):
```powershell
$env:ALLOW_MODEL_CALLS='1'
node tool-mcp/eval/run-tool-selection-eval.mjs --run
```

## 7. Chạy lại toàn bộ kiểm chứng

```powershell
node tool-mcp/tests/run-tests.mjs --write-evidence   # 54 passed, 0 failed
node tool-mcp/host/demo-t01.mjs                      # ghi evidence/t01-valid-and-error.log
node tool-mcp/host/demo-t02.mjs                      # ghi evidence/t02-client-server.log
node tool-mcp/host/demo-t03.mjs                      # ghi evidence/t03-denied.log
node tool-mcp/host/demo-g3.mjs                       # ghi log g3-parallel / profiles / shaping / tool-choice
```

Tests include: schema strict + actionable errors, initialize capabilities, tools/resources/prompts, pagination/cursor, unknown tool/invalid args, parallel results in one message, repeat guard, tool profile rejection, host deny, server scope deny + state unchanged, ask approval, idempotency replay & key reuse rejection, `NOTE_REQUIRED`, token redaction, tool_choice policy, dataset integrity.

## 8. Cấu trúc thư mục

```
tool-mcp/
├── README.md
├── config/
│   ├── permissions.json        # host allow/ask/deny + repeat guard + redaction
│   ├── connectors.json         # connector scopes (least privilege)
│   ├── tool-profiles.json      # task-scoped tool subsets
│   └── model-tool-policy.json  # tool_choice auto/none + strict tool policy
├── schemas/tools.json          # 6 tool definitions (strict JSON Schema)
├── data/{testcases,issues,glossary}.json
├── lib/{config,validate,safety}.mjs
├── server/mcp-server.mjs       # stdio MCP server (JSON-RPC 2.0; tools/resources/prompts)
├── host/
│   ├── harness.mjs             # MCP client + permission gate + parallel tool_result
│   ├── request-builder.mjs     # tool_choice + strict tool schema mapping
│   └── demo-t01|t02|t03|g3.mjs
├── eval/{tool-selection-cases.json,run-tool-selection-eval.mjs}
├── tests/run-tests.mjs
└── evidence/                   # logs, eval JSON/MD, t02 screenshot
```
