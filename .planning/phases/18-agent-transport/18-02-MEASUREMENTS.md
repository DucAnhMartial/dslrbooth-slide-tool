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

<!-- gsd:write-continue -->
