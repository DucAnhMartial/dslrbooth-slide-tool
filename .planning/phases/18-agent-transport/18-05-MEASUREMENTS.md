# 18-05 — Measurements (AGT-06 và AGT-08, nửa Agent)

18-05 BASE: 047fc9472a42cbc662784044f032063fefa0a633

Baseline đo trước khi sửa mã (2026-10-06): Agent `20 files / 290 tests`, `npm --prefix dslrbooth-agent run typecheck` rc 0.
Đây là sàn để so, không phải con số 19/280 của D-03 (18-03 và 18-04 đã thêm file).

## Đính chính D-01 (18-05)

Bảng của D-01 trong `18-CONTEXT.md` xếp AGT-08 vào `mirror-request/src/queue/queueService.ts`, tức nửa server. **Sai.**

Lệnh và kết quả nguyên văn, chạy ở gốc repo trước khi sửa bất kỳ dòng mã nào (HEAD = 047fc94):

```
$ grep -rn localStartAt --include=*.ts mirror-request/src dslrbooth-agent/src
dslrbooth-agent/src/commands.ts:83:      const localStartAt = deps.getLastLocalSessionStartAt()
dslrbooth-agent/src/commands.ts:84:      if (localStartAt !== null && localStartAt > arrivedAt) {
```

Đúng hai dòng, cả hai ở `dslrbooth-agent/src/commands.ts` (83 và 84). Không có dòng nào dưới `mirror-request/src`,
nên `queueService.ts` không có biến hay phép so sánh nào tương ứng.

Hai nguồn độc lập tới cùng kết luận:

- `.planning/milestones/v1.0-phases/12-event-resilience/12-VERIFICATION.md` — § Independent Review Findings mục 3 và
  § Structured Gaps `P12-LOCAL-START-EQUALITY` (dòng 105-107: *Replace timestamp ordering with an explicit
  local-session generation/counter ...*). Đó cũng là nguồn của khuyến nghị bộ đếm thế hệ.
- `18-RESEARCH.md` Phát hiện 1.

D-01 nói rõ một D-xx tìm ra là sai thì đổi nó. Bản ghi này đổi nó: **AGT-08 là nửa AGENT.** Nửa server thật sự của phase
là AGT-09, AGT-10, OBS-04 và nửa server của AGT-11 (D-01, D-06). `18-CONTEXT.md` giữ nguyên chữ cũ; đính chính nằm ở đây
và ở truth đầu tiên của `18-05-PLAN.md`.

## AGT-06/AGT-08 — bằng chứng mutation (18-05)

18-05 BASE: 047fc9472a42cbc662784044f032063fefa0a633

### Vì sao `mockReturnValueOnce` là sai cho Date.now trong test AGT-06 (D-05, ca 17-04)

Hai lần chạy, cả hai trên MÃ LỖI (agent.ts ở HEAD 047fc94, `eventSequence` còn nguyên), chỉ khác cách cố định đồng hồ.

**(a) `mockReturnValue(FIXED)` (test được giữ).** Trên mã lỗi, Test 1 đỏ ở assertion, đúng lý do:

```
AssertionError: expected '1780000000000-0' not to be '1780000000000-0' // Object.is equality
 ❯ test/agent-event-id.test.ts:259:34
     expect(a.frame.event_id).not.toBe(b.frame.event_id)
```

Test 2 và Test 6 cũng đỏ cùng lý do (`expected '1780000000000-0' to match /^[0-9a-f]{8}-...`). Test 3, 4, 5 XANH trên mã lỗi
(chúng không đo tính duy nhất mà đo "id trong outbox = id trên dây", "replay không sinh id mới" và "timestamp còn nguyên",
những thứ mã cũ cũng thoả).

**(b) `mockReturnValueOnce(FIXED)`, cùng Test 1, cũng trên mã lỗi.** Bỏ hai assertion `timestamp === FIXED`, test XANH:

```
IDS 1791258957312-0 1791258957370-0
 ✓ Tests  1 passed
IDS 1791258960860-0 1791258960940-0
 ✓ Tests  1 passed
```

Hai id khác nhau vì đồng hồ THẬT đã tiến 58-80 ms giữa hai lifetime; giá trị cố định "một lần" bị một lệnh gọi `Date.now()`
khác (không phải dòng 203/209 của `onEvent`) nuốt trước khi event tới. Tức một test dùng `Once` xanh trên đúng cái lỗi mà nó
sinh ra để bắt. Giữ nguyên hai assertion `timestamp === FIXED` thì nó đỏ nhưng ở một lý do khác
(`expected 1791258941937 to be 1780000000000`) — cũng không phải tính chất cần đo. Chỉ `mockReturnValue` cố định đồng hồ cho cả hai lifetime.

Ghi chú về gate nguồn của plan: gate "TEST SHAPE" đếm số lần xuất hiện CHỮ `mkdtempSync` trong file test (yêu cầu >= 2).
Test này gọi `mkdtempSync` ở một chỗ duy nhất trong helper `startLifetime()`, được gọi hai lần, nên gate đo số call site chứ không
số lần gọi và báo 1. Đây là một gate sai (đo văn bản, không đo hành vi); `PLAN.md` vẫn mang phép đếm đó. Bằng chứng thật cho "hai
lifetime có logDir riêng" là assertion chạy lúc test (`expect(a.lifetime.logDir).not.toBe(b.lifetime.logDir)` trong Test 1).

<!-- gsd:mutations-continue -->
