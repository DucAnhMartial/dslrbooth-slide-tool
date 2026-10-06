# 18-03 MEASUREMENTS

Ghi lại theo chuẩn D-05: mọi gate dùng làm bằng chứng đều qua phá một thứ một lần, đọc thông điệp đỏ, khôi phục bằng `git checkout --`, `cmp`.

## AGT-10 — bằng chứng mutation (18-03)

18-03 BASE: 41870eed28a39390af5891b7d40400986338753b

(Dòng trên được ghi TRƯỚC khi sửa bất kỳ file nguồn nào. `git status --short` lúc đó chỉ có `.planning/state.json` bẩn và `.planning/milestone.lock` chưa theo dõi — cả hai do công cụ GSD ghi, không revert.)

Cách chạy chung cho mọi mutation: bản `HEAD` của hai file nguồn lưu trước khi phá bằng `git show HEAD:<path> > "$SCRATCH/<name>.head"` (`agentServer.head`, `queueService.head`); phá đúng một thứ bằng một phép thay chuỗi có assert đếm đúng 1 lần khớp; chạy `npm test -- --run test/agent-send-command-failure.test.ts`; khôi phục bằng `git checkout -- <file>` (KHÔNG `git stash`); `cmp <file> "$SCRATCH/<name>.head"`; `git status --short -- src` rỗng. Baseline của file test: 15 test, 15 xanh. Số dòng dưới đây là dòng trong `test/agent-send-command-failure.test.ts`.

Bốn test của tầng transport/e2e dùng `ws` THẬT và `_socket.destroy()`. Không test nào trong file này gọi callback của `ws` đồng bộ.

### MUT-A10-i — bỏ phép kiểm `if (err)` trong callback của `sendCommand`

- Đột biến (`agentServer.ts`): `if (err) onWriteFailed?.(err);` thành `onWriteFailed?.(err as Error);`.
- Kết quả: `Tests  1 failed | 14 passed (15)`.
- Đỏ nguyên văn: `Test 2: a good send never reports an error, and the client receives exactly one command frame` — `AssertionError: expected "spy" to not be called at all, but actually been called 1 times` tại dòng 99 (`expect(spy).not.toHaveBeenCalled();`).
- Đỏ vì hành vi: một lần gửi thành công cũng gọi `onWriteFailed`. Không phải lỗi bind, `TypeError` hay timeout.
- Vẫn xanh: Test 1 (still green — nó phá socket thật nên callback có `err` thật, và `if (err)` không đổi kết quả của nó), Test 3, Test 1b, Test 4-11. Nghĩa là Test 2 là test DUY NHẤT canh `if (err)`; Test 1 canh chiều ngược lại (callback có chạy khi lỗi).
- `RESTORED_CMP_OK`; `git status --short -- src` rỗng.

### MUT-A10-ii — bỏ `clearBusyTimer()` khỏi đường báo-muộn

- Đột biến (`queueService.ts`, `onCommandWriteFailed`): xoá dòng `this.clearBusyTimer();` đứng ngay trước `queueLogger.warn(... socket write error ...)`.
- Kết quả: `Tests  1 failed | 14 passed (15)`.
- Đỏ nguyên văn: `Test 5: the busy timer is cleared — SESSION_TIMEOUT_MS later no retry is spent on the requeued job` — `AssertionError: expected "spy" to not be called at all, but actually been called 1 times`, `1st spy call: Array [ "job-a" ]`, tại dòng 233 (`expect(requeueWithRetry).not.toHaveBeenCalled();`).
- Đỏ vì hành vi: sau `SESSION_TIMEOUT_MS + 1`, `handleStall` chạy trên job đã requeue và gọi `requeueWithRetry('job-a')` — tức tiêu một retry. Đúng thứ AGT-10 cấm (Pitfall A10-2).
- Vẫn xanh: Test 4 (still green — nó không đi qua timer), Test 1, 1b, 2, 3, 6-11. Test 5 là test duy nhất canh `clearBusyTimer()`.
- `RESTORED_CMP_OK`; `git status --short -- src` rỗng.

### MUT-A10-iii — bỏ guard của đường báo-muộn

- Đột biến (`queueService.ts`): `if (!job || job.status !== 'dispatched' || boundJobId !== jobId) {` thành `if (false) {`.
- Kết quả: `Tests  8 failed | 7 passed (15)`.
- Đỏ nguyên văn (rút gọn, cùng một loại `AssertionError`):
  - Test 6 (callback tới sau ack): `expected "spy" to not be called at all, but actually been called 1 times` dòng 247 (`expect(requeueNoRetry).not.toHaveBeenCalled();`).
  - Test 7 (booth gắn job khác): cùng thông điệp, dòng 266.
  - Test 8 (gọi hai lần): `expected "spy" to be called 1 times, but got 2 times`, dòng 287 (`expect(requeueNoRetry).toHaveBeenCalledTimes(1);`).
  - Test 9 (jobId chưa từng dispatch): `expected "spy" to not be called at all, but actually been called 1 times`, dòng 301.
  - Test 10 (cả bốn nhánh `after an ack`, `booth bound elsewhere`, `unknown job`: `expected 1 to be +0 // Object.is equality`; nhánh `second report`: `expected 2 to be 1 // Object.is equality`), dòng 327.
- Đỏ vì hành vi: không guard thì một callback tới muộn requeue một job đang chụp, một job của người khác, hoặc requeue lần hai (Pitfall A10-3).
- Vẫn xanh: Test 4, Test 5, Test 11, Test 1-3, Test 1b (still green — chúng đều chạy ở ca callback-đúng-lúc nên guard cho qua). Test 6-10 là các test canh guard.
- `RESTORED_CMP_OK`; `git status --short -- src` rỗng.

### Mutation bổ sung (không bắt buộc bởi plan)

Plan chỉ đòi ba mutation. Ba cái dưới được thêm vì mỗi cái trả lời một câu hỏi mà ba cái kia không trả lời.

**MUT-A10-iv — chỉ bỏ nửa `status` của guard** (`if (!job || boundJobId !== jobId)`): `Tests  2 failed | 13 passed (15)` — Test 6 (dòng 247, `expected "spy" to not be called at all, but actually been called 1 times`) và Test 10 `after an ack` (dòng 327, `expected 1 to be +0`). Test 7 vẫn xanh. `RESTORED_CMP_OK`.

**MUT-A10-v — chỉ bỏ nửa booth-binding của guard** (`if (!job || job.status !== 'dispatched')`): `Tests  2 failed | 13 passed (15)` — Test 7 (dòng 266, `expected "spy" to not be called at all, but actually been called 1 times`) và Test 10 `booth bound elsewhere` (dòng 327). Test 6 vẫn xanh. `RESTORED_CMP_OK`. Hai mutation iv/v cho thấy hai điều kiện của guard đều load-bearing và mỗi điều kiện có một test riêng — plan đòi guard kiểm CẢ HAI, và đây là phép đo cho thấy bỏ MỘT trong hai là bị bắt.

**MUT-A10-vi — `clearBusyTimer()` đặt nhầm trong `dispatchJob`** (ngay sau `startBusyTimer(job.id)`, tức tắt watchdog của MỌI job): `Tests  1 failed | 14 passed (15)` — Test 11 (dòng 349, `expected "spy" to be called 1 times, but got 0 times` ở `expect(setBoothTimeout).toHaveBeenCalledTimes(1)`). Test 5 vẫn xanh (still green): nó xanh vì lý do sai trong mutation này (timer đã bị clear sẵn), nên Test 5 một mình không phân biệt được `clearBusyTimer()` đúng chỗ với `clearBusyTimer()` ở chỗ nào đó tắt mọi thứ. Test 11 là chiều ngược của Test 5 và là test duy nhất bắt được ca này. `RESTORED_CMP_OK`.

**MUT-A10-vii — `sendCommand` bỏ callback, về `ws.send(JSON.stringify(payload))`**: `Tests  3 failed | 12 passed (15)` — Test 1 và Test 3 (`expected "spy" to be called at least once`, dòng 81 và 117) và Test 1b (`expected "spy" to be called 1 times, but got 0 times`, dòng 416). **Lưu ý trung thực:** ba cái đỏ này đến từ `vi.waitFor(..., { timeout: 2000 })` hết hạn, mỗi cái mất ~2.1-2.4 giây. Với một khẳng định "sự kiện KHÔNG BAO GIỜ xảy ra" thì hết hạn chính là thông điệp đỏ đúng và không có cách nào khác để quan sát nó; thông điệp là assertion của test chứ không phải `TypeError` hay lỗi bind. Nhưng đây là loại đỏ chậm, nên ghi lại thay vì giấu. `RESTORED_CMP_OK`.

**MUT-A10-viii — wiring ở `createQueueService` bỏ đối số thứ hai** (trở về `agentServer.sendCommand({...})` một đối số): file test vẫn **15 xanh / 15** (still green) — Test 1b TỰ dựng closure trong test chứ không đi qua `createQueueService` (không thể: hàm này mở DB production). Cổng nguồn `queueService` của plan báo đỏ: `createQueueService KHONG TRUYEN DOI SO THU HAI VAO sendCommand: duong bao-muon khong duoc noi o production, nen moi unit test xanh ma that bai ghi socket van im lang`, `rc=1`; trên bản `HEAD` cổng báo `AGT-10 QUEUE OK ... clearBusyTimer co 7 loi goi`, `rc=0`. Đây là phép đo cho thấy dòng wiring chỉ được bảo vệ bởi cổng nguồn chứ KHÔNG bởi test — nên cổng nguồn đó không được bỏ. `RESTORED_CMP_OK`.

### Cổng nguồn `agentServer` của plan có một biểu thức chính quy sai (ghi như một sai khác)

Cổng `AGT-10 TRANSPORT OK` trong `<verify>` của Task 1 kiểm dạng callback bằng `/ws\.send\([^)]*,\s*\(/`. `[^)]*` không vượt qua được dấu `)` đầu tiên, mà dạng chính plan yêu cầu trong `<action>` — `ws.send(JSON.stringify(payload), (err) => ...)` — chứa `)` của `JSON.stringify(payload)`. Nên cổng đỏ trên chính mã đúng với thông điệp `sendCommand KHONG DUNG DANG CALLBACK CUA ws.send`. Không uốn mã cho vừa cổng: cổng được sửa thành `/ws\.send\(JSON\.stringify\(payload\),\s*\(/` và được kiểm lại theo D-05 — trên bản `HEAD` (dạng cũ `ws.send(JSON.stringify(payload))`) cổng sửa vẫn đỏ (`sendCommand KHONG NHAN onWriteFailed ...`, `rc=1`), trên mã mới nó xanh (`AGT-10 TRANSPORT OK ...`, `rc=0`). Cổng gốc không hỏng vì gì ngoài cú pháp của chính nó; ý định của nó được giữ.

Cùng cổng đó tìm `sendCommand(payload` theo đúng một chuỗi, nên chữ ký của `sendCommand` được giữ trên MỘT dòng (`sendCommand(payload: {...}, onWriteFailed?: ...)`) thay vì chia dòng.

## AGT-10 — trần thiệt hại (18-03)

Điều AGT-10 KHÔNG đóng được, nói bằng một câu khẳng định: **một peer TCP half-open vẫn không được bắt**. Khi kernel đã nhận byte vào buffer gửi mà phía kia không còn đọc, `ws.send` không gọi callback lỗi nào cả, nên không có gì để `onWriteFailed` báo — và phiên bản `bufferedAmount` cũng không bắt được ca đó. Ca này vẫn do heartbeat watchdog 30 giây đảm nhận (audit M5). Một người đọc "AGT-10 đã đóng" không được hiểu rằng mọi lỗi gửi đều được bắt.

## AGT-10 — lý do bác phiên bản `bufferedAmount` (18-03)

ROADMAP ghi chú (5) gọi "warn khi `bufferedAmount > 0`" là phiên bản tối thiểu. Nó KHÔNG được dùng thay thế và KHÔNG được coi là bằng chứng: `bufferedAmount` ngay sau một lần gửi bình thường là `0` (đo trong phiên research với `ws` 8.21.1, khớp `doc/ws.md`: `immediate transmission results in 0`), nên nhánh đó gần như không bao giờ nổ — nó là trang trí. Plan này không thêm nó.

## AGT-10 — cách đọc tiêu chí 2 (18-03)

18-RESEARCH Open Question 2 để mở câu hỏi "`sendCommand()` báo thất bại" có chấp nhận **báo-muộn** hay không. Plan này chọn **phương án A: báo-muộn, giữ chữ ký đồng bộ** — `sendCommand(payload, onWriteFailed?)` vẫn trả `boolean` đồng bộ, và một callback chạy ở tick sau gọi `QueueService.onCommandWriteFailed(jobId, err)`.

Lý do là một **phép đo**, không phải một sở thích: callback của `ws.send(data, cb)` không bao giờ chạy đồng bộ (đo với `ws` 8.21.1 — `sync=false` cả trên đường lỗi), và sau `socket.destroy()` thì `readyState` vẫn là `1` lúc gọi `send` (đo lại bằng Test 3 của file test: `sendCommand` trả `true` và callback chưa chạy ngay sau lời gọi). Nên một `boolean` đồng bộ không thể mang kết quả của callback.

**Phương án B (làm `dispatchJob`/`tick` async) bị bác**: 21 file test dựng stub `sendCommand` đồng bộ và nhiều file `vi.advanceTimersByTime` rồi assert ngay; đổi sang async phá một phần lớn suite vì lý do không liên quan tới AGT-10. `bindSendCommand` giữ nguyên chữ ký (không file test cũ nào phải sửa — suite đầy đủ xanh bên dưới là phép đo cho điều đó).

Trần thiệt hại: ca TCP half-open vẫn do heartbeat watchdog 30 giây đảm nhận (xem mục trần thiệt hại ở trên).

## Suite đầy đủ và phạm vi file (18-03)

- `npm --prefix mirror-request test`: **116 file / 1360 test, tất cả xanh** (baseline sau wave 1: 115 file / 1345 test; chênh lệch +1 file / +15 test đúng bằng `agent-send-command-failure.test.ts`). Không file chậm đã biết nào đỏ.
- `npm --prefix mirror-request run typecheck`: exit 0. `npm --prefix mirror-request run build`: exit 0.
- Lưu ý đã biết, không phải phát hiện mới: một test có sẵn ở suite server mở DB production (mtime của `-shm` dịch chuyển khi chạy cả suite) trong khi `.sqlite` và `-wal` byte-identical — đã ghi nhận ở ngoài plan này, ngoài phạm vi.
