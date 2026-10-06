# 18-02 MEASUREMENTS

Ghi lại theo chuẩn D-05: mọi gate dùng làm bằng chứng đều qua phá, đọc thông điệp đỏ, khôi phục bằng `git checkout --`, `cmp`.

18-02 BASE: 5373da1ca65ed567ac6dc8b92c42d8aa28fab6ae

(Dòng trên được ghi TRƯỚC khi sửa bất kỳ file nguồn nào. `git status --short` lúc đó chỉ có `.planning/state.json` bẩn và `.planning/milestone.lock` chưa theo dõi — cả hai do công cụ GSD ghi, không revert.)

## AGT-07 — xác minh (18-02)

Chạy TRƯỚC khi plan này sửa `mirror-request/src/agent/agentServer.ts`.

| Bước | Lệnh | Kết quả nguyên văn |
|---|---|---|
| (a) | `git rev-parse HEAD` | `5373da1ca65ed567ac6dc8b92c42d8aa28fab6ae` |
| (b) | `git merge-base --is-ancestor 37efbab HEAD && echo ANCESTOR_OK` | `ANCESTOR_OK` |
| (c) | `git status --short -- mirror-request/src/agent/agentServer.ts mirror-request/src/state/localStore.ts mirror-request/test/agent-event-replay.test.ts` | RỖNG — 0 dòng |
| (d) | `git show --stat 37efbab` | `fix(agent): ack event chỉ sau khi áp dụng thành công (AGT-07, P12-EVENT-APPLY-ACK)` — `mirror-request/src/agent/agentServer.ts` (27 dòng), `mirror-request/src/state/localStore.ts` (6 dòng), `mirror-request/test/agent-event-replay.test.ts` (37 dòng); 3 files changed, 61 insertions(+), 9 deletions(-) |
| (e) | `grep -c` tên test 1 (`leaves an identified event replayable when application fails`) | `1` |
| (e) | `grep -c` tên test 2 (`does not ack when replay marker persistence fails`) | `1` |
| (f) | `npm --prefix mirror-request test -- --run test/agent-event-replay.test.ts` | `Test Files  1 passed (1)`, `Tests  4 passed (4)` |

**Lưu ý về tên test.** Chuỗi của ROADMAP cho test thứ hai là `does not ack when replay marker persistence fails`, còn tên THẬT trong file (dòng 97) dài hơn: `does not ack when replay marker persistence fails after application`. Chuỗi ROADMAP là một TIỀN TỐ của tên thật, nên `grep` theo tiền tố khớp còn so khớp TOÀN TÊN thì không. Gate AGT-07 dùng `grep` tiền tố và ghi rõ điều đó ở đây.

### MUT-AGT07 — đảo thứ tự cũ (mark + `event_ack` TRƯỚC `eventHandler`)

- Bản `HEAD` lưu trước khi phá: `git show HEAD:mirror-request/src/agent/agentServer.ts > $SCRATCH/agentServer.head`.
- Đột biến: trong nhánh `type === 'event'`, chuyển khối `if (eventId) { markAgentEventSeen; ws.send(event_ack) }` lên TRƯỚC lời gọi `this.eventHandler(...)` — đúng thứ tự trước `37efbab`.
- Lệnh: `npm --prefix mirror-request test -- --run test/agent-event-replay.test.ts`
- Kết quả: `Test Files  1 failed (1)`, `Tests  2 failed | 2 passed (4)`.

Thông điệp đỏ nguyên văn:

```
× Agent event replay protection > leaves an identified event replayable when application fails 161ms
  → unexpected message: {"type":"event_ack","event_id":"evt-retry"}
× Agent event replay protection > does not ack when replay marker persistence fails after application 237ms
  → expected "spy" to be called once, but got 0 times
```

Đỏ VÌ HÀNH VI: test 1 nhận một `event_ack` mà server không được phép gửi khi handler ném; test 2 thấy handler không được gọi lần replay thứ hai vì id đã bị mark từ trước. Không phải lỗi cú pháp, bind hay timeout. Hai test còn lại (2 passed) là hai test không canh thứ tự này.

Khôi phục: `git checkout -- mirror-request/src/agent/agentServer.ts`, rồi `cmp mirror-request/src/agent/agentServer.ts $SCRATCH/agentServer.head` → `RESTORED_CMP_OK`. `git status --short` sau đó chỉ còn `.planning/state.json` (công cụ GSD) và `.planning/milestone.lock`.

## AGT-09 — bằng chứng mutation (18-02)

Giao thức mỗi mutation: bản `HEAD` lưu vào scratchpad trước khi phá (`git show HEAD:<path> > $SCRATCH/<name>.head`); phá đúng một thứ; chạy `npm --prefix mirror-request test -- --run test/queue-stale-session-end.test.ts` (16 test); đọc thông điệp đỏ; `git checkout -- <path>` (KHÔNG `git stash`); `cmp <path> $SCRATCH/<name>.head` → `RESTORED_CMP_OK`; `git status --short` chỉ còn `.planning/state.json` (công cụ GSD) và `.planning/milestone.lock`.

Đường dẫn file bị phá là `mirror-request/src/queue/queueService.ts`, trừ khi ghi khác.

### MUT-A09-i — xoá khối kẹp

- Đột biến: xoá khối `const eventAt … if (typeof eventAt === 'number' …) { … return; }` (10 dòng) khỏi nhánh `session_end`.
- Kết quả: `Tests  3 failed | 13 passed (16)`.

```
× … Test 1: a session_end older than updated_at by 60s is dropped with a delta_ms warn; the open attempt survives
  → expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }
× … Test 7: at tolerance+1 the session_end IS dropped and delta_ms equals the constructed skew
  → expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }
× … Test 10: after a stale session_end is dropped, attempt_open is intact and the grace window never finalizes the job
  → expected { attemptOpen: false, attemptNo: +0 } to deeply equal { attemptOpen: true, attemptNo: 1 }
```

Đỏ ở assertion trên `attempt_open`: không có phép kẹp thì `sessionEnded()` đóng attempt của khách đang chụp (và ở Test 10, grace hết hạn thì nhả luôn booth: `attemptNo: +0`). Không phải lỗi bind, `TypeError` hay timeout. Test 2, 3, 4, 5, 6, 8, 9, 11 vẫn xanh. `RESTORED_CMP_OK` (i).

### MUT-A09-ii — nới phép kẹp ra mọi loại event

- Đột biến: chuyển khối kẹp lên TRƯỚC chuỗi `if (eventType === …)` (ngay sau `logAgentEvent`), nên nó áp dụng cho mọi loại event.
- Kết quả: `Tests  3 failed | 13 passed (16)`.

```
× … Test 8 (anti-over-clamping): a file_upload OLDER than updated_at still reaches onFileUpload
  → expected "onFileUpload" to be called 1 times, but got 0 times
× … Test 8b (anti-over-clamping): a printing and a processing_start OLDER than updated_at still reach onPrintComposite
  → expected "onPrintComposite" to be called 2 times, but got 0 times
× … Test 9: a session_start OLDER than updated_at is NOT clamped and still opens attempt 1
  → expected { attemptOpen: false, attemptNo: +0 } to deeply equal { attemptOpen: true, attemptNo: 1 }
```

**Test 1 vẫn XANH ở mutation này** (phép kẹp vẫn bỏ `session_end` cũ đúng như cũ), cùng Test 2, 6, 7, 10, 11. Đó là lý do Test 8, 8b và 9 tồn tại: một bộ test chỉ có ca `session_end` sẽ cho qua một phép kẹp nới ra mọi loại event và mất ảnh khách. `RESTORED_CMP_OK` (ii).

### MUT-A09-iii — đảo chiều phép so sánh (`<` thành `>`)

- Đột biến: `eventAt + AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS < boothAt` thành `… > boothAt`.
- Kết quả: `Tests  5 failed | 11 passed (16)`.

```
× … Test 1 … → expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }
× … Test 2 (control): the same frame with a FRESH timestamp reaches sessionEnded() and opens grace
  → expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }
× … Test 6 … → expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }
× … Test 7 … → expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }
× … Test 10 … → expected { attemptOpen: false, attemptNo: +0 } to deeply equal { attemptOpen: true, attemptNo: 1 }
```

**Kết quả này KHÔNG khớp với kỳ vọng của plan.** Plan viết rằng Test 1 vẫn xanh ở mutation này. Không đúng: đảo `<` thành `>` làm phép kẹp bỏ `session_end` MỚI và để lọt `session_end` CŨ, nên Test 1 (kỳ vọng bỏ ca cũ) đỏ cùng Test 2. Ghi đúng điều đã đo, không ghi theo kỳ vọng. Test 2 đỏ đúng lý do (ca đối chứng thấy một `session_end` mới bị bỏ). Ý định đằng sau kỳ vọng của plan — chứng minh Test 2 canh một thứ mà Test 1 không canh — được chứng minh bằng MUT-A09-iv bên dưới. `RESTORED_CMP_OK` (iii).

### MUT-A09-iv — bỏ MỌI `session_end` có timestamp (điều kiện so sánh thành hằng)

- Đột biến bổ sung (không có trong plan): `if (Number.isFinite(boothAt) && eventAt + … < boothAt)` thành `if (Number.isFinite(boothAt))`.
- Kết quả: `Tests  2 failed | 14 passed (16)`.

```
× … Test 2 (control): the same frame with a FRESH timestamp reaches sessionEnded() and opens grace
  → expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }
× … Test 6: at tolerance-1 and at exactly the tolerance the session_end is NOT dropped (strict <)
  → expected { attemptOpen: true, attemptNo: 1 } to deeply equal { attemptOpen: false, attemptNo: 1 }
```

**Test 1 vẫn xanh** (một phép kẹp bỏ mọi thứ thì chắc chắn bỏ ca cũ). Chỉ Test 2 và Test 6 đỏ. Đó là lý do ca đối chứng `timestamp` mới tồn tại: không có nó thì Test 1 chỉ chứng minh `sessionEnded()` không bao giờ chạy. `RESTORED_CMP_OK` (iv).

### MUT-A09-v — `<` thành `<=` (biên dung sai lệch một đơn vị)

- Đột biến: `eventAt + TOL < boothAt` thành `eventAt + TOL <= boothAt`.
- Kết quả: `Tests  1 failed | 15 passed (16)`.

```
× … Test 6: at tolerance-1 and at exactly the tolerance the session_end is NOT dropped (strict <)
  → expected true to be false // Object.is equality
```

Test 1 vẫn xanh. Chỉ ca "đúng bằng dung sai" của Test 6 bắt được biên. `RESTORED_CMP_OK` (v).

### MUT-A09-vi — đọc store TRƯỚC phép kiểm `typeof timestamp`

- Đột biến: `Date.parse(this.store.getBoothStateDetailed().updated_at)` đưa lên trước `if (typeof eventAt === 'number' …)`.
- Kết quả: `Tests  7 failed | 9 passed (16)`.

```
× … Test 3 (backward compatible): … the store is not read for it
  → expected "getBoothStateDetailed" to not be called at all, but actually been called 1 times
× … Test 4 … → expected [Function] to not throw an error but 'TypeError: this.store.getBoothStateDe…' was thrown
× … Test 4b … → expected [Function] to not throw an error but 'TypeError: this.store.getBoothStateDe…' was thrown
× … Test 5: timestamp = NaN / Infinity / -Infinity / a string … → expected [Function] to not throw an error but 'TypeError: this.store.getBoothStateDe…' was thrown
```

Ở đây `TypeError` LÀ hành vi cần canh (store giả thiếu phương thức), và test khẳng định `not.toThrow` nên `TypeError` là đúng lý do đỏ, không phải một lỗi hạ tầng. Test 1, 2, 6, 7, 8, 9, 10, 11 vẫn xanh. `RESTORED_CMP_OK` (vi).

### MUT-A09-vii — `agentServer.ts` thôi truyền `timestamp`

- Tệp: `mirror-request/src/agent/agentServer.ts` (bản `HEAD` lưu vào `$SCRATCH/agentServer.head2` sau Task 1).
- Đột biến: xoá dòng đối số thứ tư `{ timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : undefined },`.
- Kết quả: `Tests  1 failed | 15 passed (16)`.

```
× … Test 1: a session_end older than updated_at by 60s is dropped with a delta_ms warn; the open attempt survives
  → expected { attemptOpen: false, attemptNo: 1 } to deeply equal { attemptOpen: true, attemptNo: 1 }
```

Chỉ Test 1 (qua dây WS thật) bắt được dây `timestamp` đứt; mọi test tầng queue vẫn xanh vì chúng gọi `onAgentEvent` thẳng. Đó là lý do slice dọc phải đi qua `agentServer.ts` chứ không dừng ở tầng queue. `RESTORED_CMP_OK` (vii).

### MUT-A09-viii — giả thiết `updated_at` sai (`openBoothAttempt()` ghi `updated_at`)

- Tệp: `mirror-request/src/state/localStore.ts` (bản `HEAD` lưu vào `$SCRATCH/localStore.head`; khôi phục ngay, file không nằm trong diff cuối).
- Đột biến: `UPDATE booth_state SET attempt_open = 1, attempt_no = attempt_no + 1, updated_at = ? …`.
- Kết quả: `Tests  1 failed | 15 passed (16)`.

```
× … Test 11 (premise, REAL LocalStore): setBoothCurrentJob moves updated_at; openBoothAttempt/closeBoothAttempt do not
  → expected '2026-10-06T10:00:30.000Z' to be '2026-10-06T10:00:00.000Z' // Object.is equality
```

Test 1, 7, 10 vẫn xanh dưới mutation này vì chúng tính `timestamp` tương đối từ `updated_at` đọc SAU khi attempt mở, nên chúng không thấy giả thiết đổi. Chỉ Test 11 trên `LocalStore` THẬT đo giả thiết nền (`setBoothCurrentJob` đổi `updated_at`, `openBoothAttempt`/`closeBoothAttempt` thì không). `RESTORED_CMP_OK` (viii).

Tổng: 8 mutation (3 do plan chỉ định, 5 bổ sung), 8 lần `RESTORED_CMP_OK`. Không mutation nào đỏ vì lỗi bind, cú pháp hay timeout.

Vệ sinh bộ test (hygiene): Test 1 still green (vẫn xanh) dưới MUT-A09-ii, MUT-A09-iv, MUT-A09-v và MUT-A09-vi; nó chỉ đỏ dưới MUT-A09-i, MUT-A09-iii và MUT-A09-vii. Mỗi ca còn lại (Test 2, 6, 8/8b/9, 11) tồn tại vì có ít nhất một mutation chỉ riêng nó bắt được.

## Rủi ro lệch đồng hồ chưa đo (18-02)

`timestamp` trên frame `event` là `Date.now()` trên MÁY BOOTH (đặt ở `dslrbooth-agent/src/agent.ts:216`); `booth_state.updated_at` là `new Date().toISOString()` trên SERVER. Phép kẹp của AGT-09 là phép so sánh duy nhất giữa hai đồng hồ này, và KHÔNG có số đo lệch đồng hồ nào trong repo (18-RESEARCH Open Question 3, Assumption A5). `AGENT_EVENT_CLOCK_SKEW_TOLERANCE_MS = 5000` là `[ASSUMED]`.

Hậu quả nếu sai: đồng hồ booth chậm hơn server quá dung sai thì mọi `session_end` hợp lệ bị bỏ, job chỉ chốt qua cửa `printing` hoặc busy-timer, và busy-timer TIÊU một retry. Giảm thiểu đã có: chỉ kẹp `session_end`, có dung sai, và dòng `warn` mang `delta_ms` để lệch lớn tự lộ ra trong log. Cách đo: `timestamp` của frame `heartbeat` (15 giây một lần, `dslrbooth-agent/src/websocket/connection.ts:158`) — chỉ làm được khi service sống và Agent nối vào, tức sau QUE-06. Đã thêm dòng UAT ở `.planning/UAT-PENDING-v1.1.md` § A.

## Quan sát ngoài phạm vi (18-02)

Phát hiện của 18-RESEARCH Open Question 8, đã đối chiếu lại với mã ngày 2026-10-06:

- `dslrbooth-agent/src/commands.ts:86` gửi `ack` với `ok: false` và `errorMessage = 'a local session started while waiting for the start screen'` khi một phiên cục bộ (người đi ngang bấm start trên màn hình booth) bắt đầu trong lúc Agent chờ màn hình start.
- `QueueService.onAgentAck` (`mirror-request/src/queue/queueService.ts:818`) chỉ phân loại "booth bận" bằng `/not on the start screen/i`. Chuỗi trên KHÔNG khớp regex đó (nó chứa `waiting for the start screen`, không chứa `not on the start screen`), nên rơi vào nhánh `else`: `this.handleStall(jobId, 'agent_nak', reason)`.
- Hệ quả: một khách bị huỷ vì người khác bấm start trên booth **bị tính một retry** (`handleStall`), trong khi cũng là một dạng "booth bận" mà nhánh `requeueNoRetry` + backoff được xây để KHÔNG tính retry.
- Phát hiện này KHÔNG thuộc AGT-08 (đó là so sánh `>` thay vì `>=` ở `commands.ts`, 18-05), KHÔNG thuộc AGT-09, và plan 18-02 KHÔNG sửa nó. Ghi lại để người dùng quyết có nhận nó vào một plan hay vào Backlog.
