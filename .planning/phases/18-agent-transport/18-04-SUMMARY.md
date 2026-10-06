---
phase: 18-agent-transport
plan: 04
subsystem: agent-transport
tags: [agt-11, ws, config, trigger-filter, fail-open, drift-gate, mutation-evidence, cross-repo]
status: complete

requires:
  - phase: 08-agent-config
    provides: "đường config_request -> config, LiveConfig.apply, allow-list D-16 ở hai repo và test chéo repo ghim chúng bằng nhau; T-08-19 (service không đọc msg của config_request)"
  - phase: 18-agent-transport
    provides: "18-02 đã thêm phép kẹp session_end vào nhánh session_end của onAgentEvent; plan này chỉ ĐỌC queueService.ts"
provides:
  - "SERVER_HANDLED_EVENT_TYPES (sáu loại) và FORWARDED_EVENT_TYPES_FIELD ('forwardedEventTypes') trong mirror-request/src/agent/agentConfigContract.ts; readAgentConfigForAgent là hàm bọc ghép khoá tại đúng MỘT điểm, ba đường return cũ nằm trong readStoredAgentConfig nội bộ"
  - "Khoá dẫn xuất KHÔNG nằm trong SAFE_AGENT_CONFIG_FIELDS, DEFAULT_AGENT_CONFIG hay SafeAgentConfig: pickSafeAgentConfig tự drop nó khỏi hàng DB bị làm bẩn (Pitfall A11-3 đóng bằng cấu trúc), validateAgentConfigSubmission tự từ chối POST mang nó, cmsAgentRoutes.ts không đổi một ký tự"
  - "dslrbooth-agent/src/liveConfig.ts: SERVER_DERIVED_AGENT_CONFIG_FIELDS, ServerDerivedAgentConfigField, isServerDerivedAgentConfigField, getForwardedEventTypes() đọc lúc gọi, assignDerived() với const unhandled: never = key; fail-open với mảng rỗng / null / không phải mảng / phần tử không phải chuỗi, và một giá trị xấu tới sau một giá trị tốt giữ giá trị tốt"
  - "dslrbooth-agent/src/agent.ts: bộ lọc trong onEvent SAU bookkeeping (lastEventAt, session_start, reset display của session_end) và TRƯỚC outbox.append"
  - "mirror-request/test/agent-event-types-contract.test.ts: cổng chống lệch size-6, phép trích là hàm thuần nhận chuỗi, assert size = 6 TRƯỚC phép so tập, kèm ca rỗng / comment đầu độc / nhánh thứ bảy / loại bị đổi"
  - "dslrbooth-agent/test/agent-event-filter.test.ts (10 test): Agent thật + WebSocketServer thật + trigger HTTP thật, đếm dòng trong event-outbox.jsonl thật"
  - "18-04-MEASUREMENTS.md: dòng 18-04 BASE, MUT-A11-i..v và một mutation tham chiếu, thông điệp đỏ nguyên văn, 6 lần RESTORED_CMP_OK, mục còn chờ chuyến booth"
  - "UAT-PENDING-v1.1.md dòng A-10: tiêu chí 3 của ROADMAP đo trên instance server rời, có baseline trước"
affects: [18-05, 18-06, 19-docs, 20]

actuals:
  tokens: 13100   # chars/4 trên các dòng thêm vào của diff 9c5aed8..264497a (52448 ký tự, gồm MEASUREMENTS và test), trước commit docs của SUMMARY này; ước lượng của plan là 95000, lệch nhiều vì plan tính cả đọc ngữ cảnh
  tasks: 3
  commits: 5      # đo: git rev-list --count ${PLAN_HEAD_BEFORE}..HEAD, chưa tính commit docs của SUMMARY này
plan_head_before: 9c5aed82e628aaa9096a84b1ebfc6d33cc3d3c5f
plan_head_after: 264497aae70c07df511973dd22a2d97983048f8e

tech-stack:
  added: []
  patterns:
    - "trường do SERVER sở hữu ghép vào câu trả lời ở bước TRẢ LỜI, không lưu vào hàng DB và không vào allow-list: cấu trúc, không kỷ luật, đóng việc hàng cũ ghi đè mã"
    - "gate typecheck đặt ở nơi file thuộc src (liveConfig.ts) thay vì ở file plan không sửa: const unhandled: never = key trong một switch"
    - "chờ một frame đánh dấu (logLevel) tới SAU frame đang kiểm thay vì chờ warn của frame đó, để một warn vắng mặt là đỏ ở assertion chứ không là timeout"
    - "ca âm tính luôn có sentinel: bắn một loại được phép SAU loại bị lọc và chỉ assert khi frame của sentinel đã tới"

key-files:
  created:
    - dslrbooth-agent/test/agent-event-filter.test.ts
    - mirror-request/test/agent-event-types-contract.test.ts
    - .planning/phases/18-agent-transport/18-04-MEASUREMENTS.md
  modified:
    - mirror-request/src/agent/agentConfigContract.ts
    - dslrbooth-agent/src/liveConfig.ts
    - dslrbooth-agent/src/agent.ts
    - mirror-request/test/agent-config-message.test.ts
    - mirror-request/test/agent-config-corruption.test.ts
    - mirror-request/test/phase8-cutover-readiness.test.ts
    - .planning/UAT-PENDING-v1.1.md

key-decisions:
  - "Giữ thiết kế của 18-PATTERNS thay vì đề xuất của 18-RESEARCH: khoá là field do server sở hữu, không vào SAFE_AGENT_CONFIG_FIELDS. Bốn toHaveLength(4), snapshot() toEqual bốn khoá và test bằng nhau chéo repo của allow-list đều xanh mà KHÔNG sửa; config-reload.test.ts không có một dòng diff"
  - "Danh sách là hằng của server, Agent chỉ giữ một Set nó được đưa (Hard rule 3 của mirror-request/CLAUDE.md); null = chưa nhận = gửi tất cả, nên server deploy trước được và Agent cũ nối server mới vẫn đúng"
  - "assignDerived dùng default: với const unhandled: never = key thay vì đặt never sau switch không default; cùng ngữ nghĩa, tránh mã không với tới sau một switch một case, và vẫn đỏ ở tsc khi thêm thành viên mà không thêm case"
  - "Test 15 mount createCmsAgentRoutes trực tiếp trong agent-config-message.test.ts (không cần session/IP gate, vốn do cms-agent-config.test.ts phủ) nên không phải mở rộng phạm vi sang file không nằm trong files_modified; có ca đối chứng cùng logLevel hợp lệ trả 200"
  - "Cổng chống lệch viết size = 6 là literal, không suy ra từ hằng đang kiểm; các ca fake-source dùng tên bịa (zz_*) để chỉ Test 17 đọc hằng thật"

patterns-established:
  - "Một mutation chỉ là bằng chứng khi đỏ vì hành vi VÀ chỉ ca nó nhắm tới đỏ: lần chạy đầu của MUT-A11-v đỏ bốn ca vì ba fake-source trùng tên với hằng bị đổi; sửa test rồi chạy lại, giữ cả hai lần trong MEASUREMENTS"

requirements-completed: [AGT-11]

coverage:
  - id: D1
    description: "Một danh sách do server sinh đi hết đường: hằng server -> một điểm ghép -> frame config -> LiveConfig.assign -> getter đọc lúc gọi -> bộ lọc trong onEvent; một loại ngoài danh sách không sinh dòng outbox và không sinh frame event, một loại trong danh sách sinh đúng một dòng và một frame"
    requirement: AGT-11
    verification:
      - kind: integration
        ref: "dslrbooth-agent/test/agent-event-filter.test.ts#Test 1, #Test 2 (Agent + ws + HTTP thật) + MUT-A11-i (câu trả lời mất khoá -> Test 6/14/7b đỏ 'expected undefined to deeply equal [ Array(6) ]')"
        status: pass
    human_judgment: false
  - id: D2
    description: "Fail-open: chưa nhận danh sách thì gửi tất cả; mảng rỗng, null, không phải mảng và mảng có phần tử không phải chuỗi bị bỏ kèm warn; một giá trị xấu tới sau một giá trị tốt giữ giá trị tốt; danh sách được đọc lúc gọi"
    requirement: AGT-11
    verification:
      - kind: integration
        ref: "dslrbooth-agent/test/agent-event-filter.test.ts#Test 3, #Test 4, #Test 9-13 + MUT-A11-ii ('expected Set{} to be null' và 'expected [] to deeply equal [ \"session_start\" ]'; Test 1/2 vẫn xanh)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Bookkeeping nằm trước bộ lọc: một session_end bị lọc vẫn reset display về idle"
    requirement: AGT-11
    verification:
      - kind: integration
        ref: "dslrbooth-agent/test/agent-event-filter.test.ts#Test 5 + MUT-A11-iii ('expected \"announcing\" to be \"idle\"'; Test 1 vẫn xanh)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Ba đường trả lời của readAgentConfigForAgent đều mang khoá, đường hàng-không-đọc-được không ghi, hàng DB không bao giờ mang khoá, một danh sách cũ trong hàng không ghi đè mã, và POST /cms/api/agent mang khoá bị 400"
    requirement: AGT-11
    verification:
      - kind: unit
        ref: "mirror-request/test/agent-config-message.test.ts#Test 6, #Test 7, #Test 7b, #Test 8, #Test 14, #Test 15"
        status: pass
    human_judgment: false
  - id: D5
    description: "Tập loại server xử lý và danh sách đẩy xuống BẰNG NHAU, và cổng không thể rỗng: size = 6 được assert trước phép so tập"
    requirement: AGT-11
    verification:
      - kind: unit
        ref: "mirror-request/test/agent-event-types-contract.test.ts#Test 17-19 + MUT-A11-iv ('expected 7 to be 6' ở assertion kích thước) + MUT-A11-v ('expected [ Array(6) ] to deeply equal [ ... ]' ở phép so tập)"
        status: pass
    human_judgment: false
  - id: D6
    description: "ROADMAP tiêu chí 3: trong một lượt chụp thật, bốn loại không sinh dòng nào trong event-outbox.jsonl và agent_event_replay, sáu loại vẫn tới đủ"
    requirement: AGT-11
    human_judgment: true
    rationale: "Cần dslrBooth thật bắn trigger; Agent không được nối service production trước QUE-06 (Phase 16) nên phải đo trên một instance server rời. Đã ghi là UAT-PENDING-v1.1.md A-10 với baseline trước/sau. Phần còn chờ là bằng chứng ở booth, không phải cài đặt mã."
---

# Phase 18 Plan 04: AGT-11 — danh sách trigger do server đẩy xuống, Agent lọc fail-open

**Server đẩy sáu loại trigger nó thực sự xử lý xuống Agent qua `config`; Agent bỏ bốn loại còn lại (`countdown`, `countdown_start`, `file_download`, `sharing_screen`) trước outbox, trước dây và trước `agent_event_replay`, và rơi về "gửi tất cả" với mọi danh sách không đáng tin.**

## Việc đã làm

- **Task 1 (tracer, `94e207d`)** — hằng server `SERVER_HANDLED_EVENT_TYPES` + `FORWARDED_EVENT_TYPES_FIELD`; `readAgentConfigForAgent` thành hàm bọc ghép khoá tại một điểm; `LiveConfig` nhận trường dẫn xuất qua `assignDerived` và lộ getter đọc lúc gọi; bộ lọc trong `onEvent` giữa bookkeeping và `outbox.append`. Test 1-5 chạy một Agent thật, Test 6-8 chạy ở server.
- **Task 2 (`cbb5dc9`)** — ma trận fail-open (Test 9-13), ba đường trả lời (Test 14), CMS từ chối (Test 15), và các assertion đổi vì hình dạng câu trả lời đổi. `MUT-A11-i/ii/iii`.
- **Task 3 (`db9ba94`, `8674b81`, `264497a`)** — cổng chống lệch size-6, `MUT-A11-iv/v` cộng một mutation tham chiếu trên `cmsAgentRoutes.ts`, bản ghi chuyến booth và dòng UAT A-10.

## Kết quả đo

| Suite | Baseline (đo đầu plan) | Sau plan |
|---|---|---|
| `dslrbooth-agent` | 19 file / 280 test | **20 file / 290 test** |
| `mirror-request` | 114 file / 1334 test | **115 file / 1345 test** |

`tsc --noEmit` exit 0 ở cả hai repo; `npm run build` chạy sạch ở cả hai; `git diff --check` sạch. Sáu cổng `<automated>` dạng `node -e` của plan (server, Agent, assertion hygiene, drift gate, scope+mutation, UAT) đều xanh. Mười ba file ngoài phạm vi không đổi so với `18-04 BASE`, kể cả `cmsAgentRoutes.ts`, `queueService.ts`, `agentServer.ts`, `PROJECT.md`.

**Bất biến "không sửa test":** `config-reload.test.ts` không có một dòng diff; bốn `toHaveLength(4)` và cả hai `snapshot()` `toEqual` bốn khoá xanh nguyên văn. Trong ba file server, các dòng bị XOÁ chỉ là chính các assertion về hình dạng câu trả lời (`Object.keys(...)`, `toEqual(DEFAULT_AGENT_CONFIG)`, `toEqual(GOOD_B)`, vòng `for ... toContain(key)`) cùng hai dòng import; mọi `store.getAgentConfig()`, mọi `not.toHaveProperty(forbidden)` và `not.toContain('leaked-token')` còn nguyên. Mỗi assertion đổi có một comment một dòng nói vì sao.

## Mutation (chi tiết và thông điệp đỏ nguyên văn ở `18-04-MEASUREMENTS.md`)

| Mutation | Phá gì | Đỏ vì | Vẫn xanh (và nên xanh) |
|---|---|---|---|
| MUT-A11-i | bỏ phép ghép trong `readAgentConfigForAgent` | `expected undefined to deeply equal [ Array(6) ]` (Test 6, 7b, 14) | Test 7, 8, 15; `tsc` xanh |
| MUT-A11-ii | bỏ `length === 0` trong `assignDerived` | `expected Set{} to be null` (Test 9); Test 13 `expected [] to deeply equal [ 'session_start' ]` | Test 1, 2, 3, 4, 5, 10-12 |
| MUT-A11-iii | đưa bộ lọc lên đầu `onEvent` | `expected 'announcing' to be 'idle'` (Test 5) | Test 1, 2, 3, 4, 9-13 |
| MUT-A11-iv | thêm nhánh `else if (eventType === 'countdown')` vào `queueService.ts` | `expected 7 to be 6` ở assertion KÍCH THƯỚC (Test 17) | bốn ca còn lại của file gate, `queue-event-coverage` |
| MUT-A11-v | đổi một phần tử của hằng | `expected [ Array(6) ] to deeply equal [ ... ]` ở phép SO TẬP (Test 17) | Test 8 (chỉ ghim TÊN field), Test 6, 14, 15 |
| MUT-A11-ref | xoá nhánh từ chối đầu tiên ở `cmsAgentRoutes.ts` | `tsc` đỏ `TS2322: Type 'string' is not assignable to type 'never'` | **toàn bộ 32 test xanh** |

Cả sáu đều được khôi phục bằng `git checkout --` và `cmp` sạch (`RESTORED_CMP_OK`), kể cả `queueService.ts` mà plan này không sở hữu.

## Deviations from Plan

### Điều đo được khác kỳ vọng của plan (ghi nhận, không uốn gate)

**1. [Đo được khác kỳ vọng] Sáu assertion đổi chứ không phải năm, tám test đỏ chứ không phải bảy**
- **Phát hiện ở:** Task 1, lần chạy suite đầu sau khi đổi mã nguồn.
- **Thực tế:** `agent-config-corruption.test.ts` có BA assertion về câu trả lời đổi hình dạng (câu trả lời cho hàng hỏng, hàng chưa có và hàng khoẻ `toEqual(GOOD_B)`), plan nêu hai (94 và 138). Ca thứ ba là cùng lý do (câu trả lời thật sự mang thêm một khoá), nên được đổi theo cùng cách; dòng `store.getAgentConfig()` ở 139 và ca "reading a corrupt row writes nothing" giữ nguyên.
- **Commit:** `cbb5dc9`.

**2. [Đo được khác kỳ vọng] Nhánh từ chối của `cmsAgentRoutes.ts` chỉ được bảo vệ ở compile time**
- **Phát hiện ở:** Task 3, mutation tham chiếu (yêu cầu của orchestrator, ngoài năm mutation của plan).
- **Thực tế:** xoá nhánh từ chối đầu tiên làm `tsc` đỏ tại dòng `never`, nhưng KHÔNG test nào đỏ — không Test 15, không `cms-agent-config.test.ts` — vì khoá rơi xuyên mọi nhánh xuống `unhandled` runtime vốn cũng trả `{ ok: false }` → 400. Test 15 chứng minh "khoá bị từ chối", không chứng minh "nhánh đầu tiên là bên từ chối". Typecheck là gate duy nhất cho dòng đó, và đó là lý do gate AGT-11 của plan này nằm ở `liveConfig.ts`.

**3. [Đo được khác kỳ vọng] Lần chạy đầu của MUT-A11-v đỏ bốn ca**
- Ba ca fake-source của cổng chống lệch dùng tên `countdown` trùng với hằng bị đổi. Đó là một đỏ do trùng tên, không phải bằng chứng. [Rule 1 — Bug trong test của chính plan này] Đã đổi fake sang tên bịa `zz_*` (`8674b81`) và chạy lại: chỉ Test 17 đỏ. Cả hai lần chạy nằm trong MEASUREMENTS.

**4. [Đường dẫn trong plan sai] `event_type=test` không nằm trong `.planning/PROJECT.md` gốc**
- Chuỗi nằm ở `dslrbooth-agent/.planning/PROJECT.md` (M2-P2.3) và `dslrbooth-agent/.planning/PLAN.md`. Lưu ý smoke test được ghi vào MEASUREMENTS và UAT A-10 với đường dẫn đúng; không sửa file nào trong hai file đó. M2-P2.3 chỉ khẳng định `200 OK`, vẫn đúng.

### Auto-fixed Issues

**5. [Rule 3 - Blocking] Chờ warn thay vì chờ frame đánh dấu sẽ biến một warn vắng mặt thành timeout**
- **Found during:** Task 2, trước khi chạy MUT-A11-ii.
- **Fix:** Test 9-13 chờ một frame `logLevel` tới SAU frame đang kiểm rồi mới assert, nên mutation đỏ ở `expected Set{} to be null` chứ không ở `timed out waiting`. **Commit:** `cbb5dc9` (đưa vào trước khi chạy mutation).

### Lựa chọn thiết kế nhỏ so với chữ của plan

- `assignDerived` dùng `default:` mang `const unhandled: never = key` thay vì đặt dòng đó sau một `switch` một-case không default. Cùng ngữ nghĩa và cùng hiệu ứng tsc; tránh mã không với tới.
- Test 15 mount `createCmsAgentRoutes` trực tiếp (không cookie phiên) để khỏi mở rộng sang `cms-agent-config.test.ts`; nó có ca đối chứng `{ logLevel: 'debug' }` → 200.
- Tests 9-12 nằm trong `agent-event-filter.test.ts` (không phải `config-reload.test.ts`) vì chúng cần Agent đầy đủ để chứng minh "gửi tất cả" thay vì chỉ `getForwardedEventTypes() === null`.
- Commit của Task 1 để lại ba file test đỏ có dự kiến (`agent-config-corruption`, `phase8-cutover-readiness`) cho tới `cbb5dc9`, đúng như plan cho phép.

**Total deviations:** 1 auto-fix (Rule 3) cộng 1 bug test tự gây ra (Rule 1) và ba phát hiện đo được khác chữ của plan. **Impact:** không đổi phạm vi; mọi chỗ khác đều được ghi lại thay vì uốn mã hay test.

## Known Stubs

Không có.

## Threat Flags

Không có bề mặt mới ngoài threat model. T-18-10..12 mitigate (Test 9-13, Test 7/7b/14, Test 15 và gate nguồn); T-18-13 accept, ghi ở MEASUREMENTS: server không còn dòng log `Agent event <loại>` cho bốn loại bị lọc, chẩn đoán cục bộ trên máy booth còn nguyên (`Trigger received:` ở `triggers/server.ts`).

## Còn chờ

- **UAT A-10** (`.planning/UAT-PENDING-v1.1.md`): ROADMAP tiêu chí 3 ở chuyến booth, trên một instance server rời, đo `event-outbox.jsonl` và `agent_event_replay` trước và sau một lượt chụp. Phần cài đặt mã đã xong; phần còn chờ là bằng chứng.
- **18-05 phải đọc `onEvent` như nó đang là** (bộ lọc chen giữa bookkeeping và `outbox.append`) vì AGT-06 đổi cách sinh `event_id` ở cùng khối.
- Không cài hay build lại Agent trên máy booth nào; không nối Agent vào service production; không `pm2`, không `state.sync`.

Ready for 18-03 / 18-05.

## Self-Check: PASSED

- File tồn tại: `agent-event-filter.test.ts`, `agent-event-types-contract.test.ts`, `18-04-MEASUREMENTS.md`, và các file nguồn đã sửa — đã kiểm bằng `git diff --stat 9c5aed8..HEAD`.
- Commit tồn tại: `94e207d`, `cbb5dc9`, `db9ba94`, `8674b81`, `264497a` (`git log 9c5aed8..HEAD`).
- Hai suite đầy đủ xanh (20/290 và 115/1345), hai `tsc --noEmit` exit 0, hai `build` sạch, `git diff --check` sạch, sáu cổng `node -e` của plan xanh.
