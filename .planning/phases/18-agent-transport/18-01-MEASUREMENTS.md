# 18-01 — Measurements (OBS-04)

## OBS-04 — bằng chứng mutation (18-01)

18-01 BASE: 30ef3f504eab311007e02631874dc6f8a97a392c

Dòng trên được ghi TRƯỚC khi sửa bất kỳ file mã nào của plan này. Nó là mốc duy nhất
làm cho cổng phạm-vi-file ở Task 3 kiểm được thứ gì đó đã đổi TRONG plan.

### Chưa đo trên production

KHONG do tren production — chưa quan sát trên production. Service production PHẢI DOWN
tới QUE-06 (Phase 16, D-03), nên `/health` của production không được gọi trong plan này
và `mirror-request/data/extension-service.sqlite` không bị mở. Mọi bằng chứng bên dưới là
test trên `LocalStore` ở `fs.mkdtempSync` cộng với `createPool` đã spy (`createRequire` +
`vi.spyOn`), không phải một lần quan sát một poller thật nói chuyện với MySQL thật.

### Giao thức (D-05)

Mỗi mutation: (1) `git show HEAD:<path> > $SCRATCH/<name>.head` TRƯỚC khi phá; (2) phá đúng
một thứ; (3) chạy test, đọc thông điệp đỏ; (4) khôi phục bằng `git checkout -- <path>`
(không `git stash`); (5) `cmp <path> $SCRATCH/<name>.head` rồi `git status --short`.
Runner: `$SCRATCH/mut.sh` (một script, cùng năm bước cho cả chín mutation). Dòng
`git status --short` sau mỗi mutation chỉ còn ba mục có sẵn từ trước plan —
`.planning/STATE.md`, `.planning/state.json`, `.planning/milestone.lock` (do công cụ GSD
ghi, D-04) — cộng các file của chính plan này đang chờ commit; KHÔNG có `M` nào trên `src/`.

### Phía poller — `test/db-poller-status.test.ts` (Task 2)

Lệnh: `cd mirror-request && npx vitest run test/db-poller-status.test.ts`.
Baseline xanh: 9/9.

**MUT-OBS-i** — lời gọi đóng dấu thứ nhất bị đưa xuống SAU `return` của nhánh `records.length === 0`
(`dbPoller.ts`, trong `doPoll()`). Đây là Pitfall OBS-2: `degraded` suốt đêm.
Đỏ 4/9, đều ở assertion (không `TypeError`, không timeout):
- `Test 1: every zero-row cycle moves lastSuccessAt forward...` → `expected null to be 1791244800000 // Object.is equality`
- `Test 2: a failed FIRST cycle ...` → `expected 1 to be +0 // Object.is equality` (chu kỳ hồi phục là chu kỳ 0 dòng nên không còn xoá được số đếm thất bại)
- `Test 2b: a failure after a success keeps the old stamp and counts` → `expected null to be 1791244800000 // Object.is equality`
- `Test 6: a cursor that does not move over five empty cycles is NOT an alarm` → `expected null to be 1791244812000 // Object.is equality`
Vẫn xanh: Test 3, 4, 5, 5b, 7. RESTORED_CMP_OK (`cmp` im lặng; `git status --short` không có `M` trên `src/`).

**MUT-OBS-ii** — thêm một `this.recordPollOk()` vào `.then()` của `start()` (giữ nguyên hai điểm trong `doPoll()`),
tức là đúng cái bẫy: `doPoll()` tự bắt mọi lỗi nên `.then` chạy cả khi chu kỳ đầu thất bại.
Đỏ 3/9, đều ở assertion:
- `Test 2: a failed FIRST cycle is not a success...` → `expected 1791244800000 to be null` (poller báo thành công khi MySQL chết)
- `Test 5: an ingest that throws is a failed cycle, not a success` → `expected +0 to be 1 // Object.is equality`
- `Test 7 (control): the status carries four scalars...` → `expected +0 to be 1 // Object.is equality`
Vẫn xanh: Test 1, 2b, 3, 4, 5b, 6. RESTORED_CMP_OK.

**MUT-OBS-ii-move** (biến thể nguyên văn "chuyển" của plan): bỏ cả hai điểm trong `doPoll()` và chỉ đóng dấu trong `.then()`.
Đỏ 6/9, đều ở assertion; thông điệp then chốt vẫn là `Test 2 ... → expected 1791244800000 to be null`
cùng `Test 1 → expected 1791244800000 to be 1791244803000` (dấu không tiến qua các chu kỳ).
Ghi lại như biến thể thứ hai vì nó đỏ nhiều test hơn mức cần để chứng minh một điều — biến thể thêm-một-dòng
ở trên mới cô lập đúng thứ gate canh. RESTORED_CMP_OK.

**MUT-OBS-iii** — bỏ `this.consecutiveFailures += 1;` trong `catch` của `doPoll()`.
Đỏ 4/9, đều ở số đếm:
- `Test 2` → `expected +0 to be 1 // Object.is equality`
- `Test 2b` → `expected +0 to be 1 // Object.is equality`
- `Test 5` → `expected +0 to be 1 // Object.is equality`
- `Test 7 (control)` → `expected +0 to be 1 // Object.is equality`
RESTORED_CMP_OK.

Hai mutation bổ sung (không nằm trong sáu của plan, chạy vì hai thứ này chưa có mutation nào canh):

**MUT-OBS-x1** — bỏ điểm đóng dấu thứ HAI (cuối thân `try`, sau `setCursor`). Đỏ 1/9:
`Test 5b: a cycle that ingests rows stamps lastSuccessAt (the second success point)` → `expected null to be 1791244800000 // Object.is equality`.
Không có Test 5b thì điểm thứ hai có thể bị xoá mà cả bộ vẫn xanh. RESTORED_CMP_OK.

**MUT-OBS-x2** — bỏ cả hai phép gán `pollerState = 'disabled'` / `'unavailable'`. Đỏ 2/9:
`Test 3` → `expected 'running' to be 'unavailable' // Object.is equality`; `Test 4` → `expected 'running' to be 'disabled' // Object.is equality`. RESTORED_CMP_OK.

### Phía /health và wiring — `test/health-ingestion.test.ts` (Task 3)

Lệnh test: `cd mirror-request && npx vitest run test/health-ingestion.test.ts` (baseline xanh 13/13;
cùng với `test/health-endpoint.test.ts` là 44/44). Lệnh typecheck: `npm --prefix mirror-request run typecheck` (baseline rc 0).

**MUT-OBS-iv** — `status` được tính TRƯỚC lệnh push của nhánh ingestion
(`const statusEarly = warnings.length === 0 ? 'ok' : 'degraded'` đặt trên nhánh, và khối `return` đọc `statusEarly`).
Đây là hệ quả của một push đặt sau khối `return`: warning có trong danh sách mà `status` vẫn `ok`
(T-18-02, D-07). Đỏ 6/13, đều ở assertion `status`, KHÔNG chỉ ở `warnings`:
- `Test 2: warns, and goes degraded, when the last completed poll is older than ten cycles` → `expected 'ok' to be 'degraded' // Object.is equality`
- `Test 9: one millisecond past ten cycles warns once and goes degraded` → `expected 'ok' to be 'degraded' // Object.is equality`
- `Test 10: the threshold is read from the seam...` → `expected 'ok' to be 'degraded' // Object.is equality`
- `Test 11: a poller that has never succeeded is graced by uptime, then reported` → `expected 'ok' to be 'degraded' // Object.is equality`
- `Test 12: unavailable is reported at once, with no start-up grace` → `expected 'ok' to be 'degraded' // Object.is equality`
- `Test 13: disabled is a warning in production...` → `expected 'ok' to be 'degraded' // Object.is equality`
Vẫn xanh, và đây là điều cần biết: `Test 5` (đi qua `createApp`) KHÔNG đỏ ở mutation này, vì `NODE_ENV=test` đã khiến
`status` là `degraded` từ cảnh báo "not production" trước khi nhánh ingestion chạy. Nó chỉ canh wiring (số warning), không canh vị trí
nhánh; Test 2/9/12 mới là cổng của vị trí. RESTORED_CMP_OK.

**MUT-OBS-v** — xoá `ingestion` khỏi lời gọi `createHealthRouter({ store, agent: agentServer, config, ingestion })` ở `app.ts`.
Đây là Pitfall OBS-5. Lệnh: `npx vitest run test/health-ingestion.test.ts test/health-endpoint.test.ts` rồi `npm run typecheck`.
Đỏ 2/44 — CHỈ hai ca đi qua `createApp` THẬT, mọi ca chỉ dùng `buildHealthReport` và toàn bộ `health-endpoint.test.ts` (31 ca) vẫn xanh:
- `Test 5: GET /health is 200 and degraded, with one ingestion warning, when the poller is stale` → `expected [] to have a length of 1 but got +0`
- `Test 6 (control): the body carries no host, user, address or error text` → `expected [] to have a length of 1 but got +0`
`npm run typecheck` dưới cùng mutation này: rc=0 — `tsc` KHÔNG thấy dòng truyền bị xoá, vì `HealthDeps.ingestion` là tuỳ chọn.
Đó là lý do lớp thứ hai (Test 5 qua `createApp` thật) tồn tại và là lớp duy nhất bắt được nó. RESTORED_CMP_OK.

**MUT-OBS-vi** — xoá `poller` khỏi lời gọi `createApp({ config, store, queue, agentServer, poller })` ở `src/index.ts`.
Lệnh: `npm --prefix mirror-request run typecheck`. Đỏ, rc=2, thông điệp nguyên văn:
`src/index.ts(52,23): error TS2345: Argument of type '{ config: EnvConfig; store: LocalStore; queue: QueueService; agentServer: AgentServer; }' is not assignable to parameter of type 'ServiceDeps'.`
`  Property 'poller' is missing in type '{ config: EnvConfig; store: LocalStore; queue: QueueService; agentServer: AgentServer; }' but required in type 'ServiceDeps'.`
Typecheck là gate HỢP LỆ ở đây — và chỉ ở đây trong plan — vì `src/index.ts` và `src/app.ts` thuộc `src/**`, mà `tsconfig.json`
chỉ include `src/**` (không `test/`, không `scripts/`). Một gate typecheck trên file test hay script sẽ xanh mà vô nghĩa (D-04). RESTORED_CMP_OK.

### Ghi chú về gate tĩnh của Task 1

Hai `node -e` tĩnh (poller, health) đều pass lần chạy đầu trên mã thật. Gate poller có regex `.then(...)[\s\S]{0,400}recordPollOk`
chạy trên đoạn mã TRƯỚC `doPoll`; nó không kích hoạt nhầm bởi định nghĩa `recordPollOk()` đặt phía sau `start()` vì cách nhau 971 ký tự (đo) sau khi
lọc comment. MUT-OBS-ii cho thấy gate hành vi (Test 2) bắt đúng ca đó, nên gate tĩnh chỉ là lớp phụ, không phải bằng chứng duy nhất.
