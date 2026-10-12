# Phase 15: Photo Pipeline Integrity - Research

**Researched:** 2026-10-12
**Domain:** gán `file_upload` của dslrBooth cho đúng khách (Agent → server), asset store ảnh local, sweep re-resolve, allow-list host, cảnh báo "chụp được, upload không ra"
**Confidence:** HIGH cho bản đồ mã và số liệu đo trên bản copy DB; MEDIUM cho thiết kế PHO-03/04/06 (chưa có mã); **không có** độ tin cậy nào cho câu hỏi MEA-02 — nó chưa được đo.

Quy ước thẻ: `[VERIFIED: path:dòng]` = đã mở file nguồn trong phiên này và trích nguyên văn bên cạnh; `[CITED: nguồn]` = lấy từ tài liệu dự án/hãng nhưng không tự kiểm; `[ASSUMED]` = suy luận, cần xác nhận. Số dòng đo ở HEAD `e5b59f0` ngày 2026-10-12 — các số dòng trong audit/REFERENCE (ví dụ `queueService.ts:1322`) **đã cũ**, đừng dùng.

<user_constraints>
## User Constraints (from CONTEXT.md)

**Không có `15-CONTEXT.md` và không có output discuss-phase.** Phạm vi do mục `### Phase 15: Photo Pipeline Integrity` của `.planning/ROADMAP.md` quy định (dòng 992 trở đi) và là thẩm quyền duy nhất; không mở rộng. Các điểm bị khoá trong đó, nguyên văn:

### Locked Decisions (ROADMAP)
- **Hai nhánh theo MEA-02.** "Nhánh A — `param1` tới được Agent và trỏ vào `\Prints\` khi `param3='print'`: PHO-01 làm nguyên văn, gán theo `compositeStem(param1)` đối chiếu `pending_print.composite_path` ... PHO-02 không kích hoạt, Traceability ghi `N/A — MEA-02`. Nhánh B — `param1` không tồn tại: PHO-01 không làm được như đã viết, PHO-02 là đường dự phòng (Agent xoá `activeJobId` khi `session_end`, server từ chối `file_upload` không định danh được thay vì đoán), đổi "gửi sai ảnh" thành "không gửi" — yếu hơn hẳn, và verification phải nói rõ điều đó."
- "(1) PHO-03 thêm một asset store trên đĩa (~300 KB/ảnh, ~150 MB cho 500 khách); bản local phải được ghi **sau** khi dòng `event_photo` đã an toàn, trong `try/catch` riêng — cùng kỷ luật `recordPhotoHistory()` ("history fails alone"); việc xoá bản local theo sự kiện (gắn vào `deleteEventPhotos`) là một quyết định cần chốt ở plan (audit H7)."
- "(2) PHO-05: allow-list host là một khoá `.env` dạng danh sách, **không hardcode** `fotoshare.co` ... `isFetchableShareUrl()` ... và `extractDirectImageUrl()` ... đã sẵn sàng cho việc đổi nhà cung cấp — đừng siết chúng."
- "(3) PHO-06 là một suy luận (không có API nào hỏi được trạng thái upload), nên cảnh báo phải tự nhận điều đó."
- Success Criteria 1-5 (đọc nguyên văn ở ROADMAP; tóm tắt có chủ ý trong bảng Validation bên dưới).

### Claude's Discretion
Mọi thứ ROADMAP không khoá: vị trí module, tên cột/khoá `.env`, kích thước `LIMIT`/cửa sổ, cấu trúc sweep, có thêm cột `composite_stem` hay không, chính sách dọn file khi xoá.

### Deferred Ideas (OUT OF SCOPE)
- Đổi nhà cung cấp sharing (`REQUIREMENTS.md` v1.1 Out of Scope: "v1.1 chỉ giảm phụ thuộc bằng PHO-03, không rời fotoshare.co").
- L5 SSRF theo DNS (`isFetchableShareUrl()` "chỉ chặn địa chỉ literal và tự nói ra điều đó").
- Xoá mã Phase 11 (retake); Bảng user / truy vết operator.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Mô tả (REQUIREMENTS.md) | Research hỗ trợ |
|----|-------------------------|-----------------|
| PHO-01 | Gán `file_upload` theo `compositeStem(param1)` đối chiếu `pending_print.composite_path` | §Nhánh A, §Bản đồ mã mục 1-2 |
| PHO-02 | Nếu `param1` không tồn tại: Agent xoá `activeJobId` khi `session_end`, server từ chối upload không định danh được | §Nhánh B — **kèm ba điểm yếu không có trong ROADMAP** |
| PHO-03 | Bản sao local + route dùng khuôn `serveUploadedAsset()` + `image_url` ưu tiên local | §PHO-03, mục 4-6 |
| PHO-04 | Sweep re-resolve `image_url` NULL, cửa sổ `captured_at` + `LIMIT` | §PHO-04, mục 3, 7 |
| PHO-05 | Parse `photoUrl` + allow-list host đọc từ `.env` | §PHO-05, mục 3, 8 |
| PHO-06 | Cảnh báo N job liên tiếp chốt `photo_url` NULL trong khi `processing_start` vẫn tới | §PHO-06 |
</phase_requirements>

## Summary

**Trạng thái MEA-02: vẫn `CHƯA ĐO`.** `13-MEASUREMENTS.md:25-27` ghi nguyên văn `## MEA-02 — Dump trọn payload của cả 10 loại trigger` / `CHƯA ĐO — sẽ đo ở 13-03.` [VERIFIED: .planning/phases/13-operator-gate/13-MEASUREMENTS.md:25-27]; thư mục Phase 13 có 0 file `*-SUMMARY.md` (chưa plan nào chạy) và `UAT-PENDING-v1.1.md` hàng A-4 liệt kê MEA-02 là việc chờ chuyến booth, cần "máy ảnh" [VERIFIED: .planning/UAT-PENDING-v1.1.md:18]. Host này là Linux, không có booth/dslrBooth/camera, nên không thể đo ở đây, và nghiên cứu này không đoán kết quả. Plan 13-04 định nghĩa kết quả MEA-02 bằng **năm** token chứ không phải hai (`i-param1-usable`, `ii-agent-filter-drops`, `iii-not-sent`, `iv-present-but-unusable`, `v-unusable-and-dropped`) [VERIFIED: 13-04-PLAN.md:213-215]; hai nhánh A/B của ROADMAP là bản thu gọn. Planner phải đọc đúng token khi nó tồn tại (xem §Cách quyết định).

**Hai phát hiện làm thay đổi cách đọc ROADMAP** (đều rút ra từ mã/DB, không từ phỏng đoán):

1. **Nhánh B (PHO-02) không đóng được kịch bản replay của Success Criterion 1.** `commands.ts:107` đóng dấu `deps.setActiveJobId(jobId)` mỗi lần dispatch khách mới, nên lúc "khách B đang đứng ở booth" thì `activeJobId` đã là B bất kể Agent có xoá khi `session_end` của A hay không; upload muộn của A tới lúc đó vẫn được đóng dấu B (`agent.ts:253`) và server thấy một `jobId` "định danh được". Xoá khi `session_end` chỉ đóng khoảng giữa hai khách. Chi tiết và hệ quả ở §Nhánh B.
2. **Bằng chứng gián tiếp C4′ yếu hơn ROADMAP viết.** Trong 12/49 dòng `pending_print` `resolved` + `photo_url IS NULL`, **5 dòng `grace` đều có `composite_path IS NULL`** (không bao giờ có `processing_start`, nên không phải "chụp xong, upload chưa về"); chỉ 1 dòng `printing` và 6 dòng trước Phase 11 có composite. Ngoài ra 22/22 `event_photo` so sánh được có stem của `image_url` **trùng** stem `pending_print.composite_path` của cùng `jobId` (0 lệch) — tức trên mẫu 23 ảnh này không quan sát được một ca gán sai nào. Cơ chế C4′ vẫn đúng theo mã (bảng đường đi ở §Bản đồ mã mục 1); chỉ là "đúng hình dạng" không có nghĩa là đã xảy ra.

Ngoài ra: một comment mã và một fixture test trong repo **khẳng định** `file_upload` có `param1`/`param4` "captured verbatim ... 2026-08-12", trong khi `07-EVIDENCE` và REFERENCE §4 nói log đo thật không hiện `param1`. Hai nguồn trong repo mâu thuẫn nhau; theo quy ước của chính `13-MEASUREMENTS.md` ("không được suy ra từ bằng chứng 2026-08") **không nguồn nào được coi là số đo MEA-02**. Xem Pitfall 1.

**Khuyến nghị chính:** lập kế hoạch Phase 15 thành hai nhóm độc lập về dữ liệu đo — (a) PHO-03/04/05/06 không đọc số đo nào, xếp vào các wave đầu; (b) PHO-01/PHO-02 là một plan có điều kiện, đọc token `MEA02-BRANCH:` trước khi viết task. Không cần gói npm mới nào.

## Cách quyết định giữa các nhánh (không đoán, không tự đo)

| Token MEA-02 (13-04) | Nghĩa | Phase 15 đi đường nào | Chi phí chính |
|---|---|---|---|
| `i-param1-usable` | `param1` tới Agent, dùng được, trỏ `\Prints\` | Nhánh A nguyên văn; PHO-02 ghi `N/A — MEA-02` | Chỉ phía server |
| `ii-agent-filter-drops` | raw có `param1` nhưng Agent bỏ | Nhánh A **sau một sửa nhỏ phía Agent** (`triggers/server.ts:60`) | Server + build lại exe booth |
| `iii-not-sent` | dslrBooth không gửi `param1` | Nhánh B | Agent + server, và mất ảnh lộ ra thay vì gửi sai (yếu hơn) |
| `iv-present-but-unusable` / `v-unusable-and-dropped` | `param1` có nhưng không gán được | **Quyết định mở** — Phase 13 ghi rõ "đừng quyết hộ Phase 15"; planner chọn quy tắc gán hẹp hơn hoặc Nhánh B sau khi thấy giá trị `param1` đo được | Tuỳ |
| (chưa có token — `CHƯA ĐO`) | — | Planner chỉ được lên kế hoạch **có điều kiện**, hoặc dừng PHO-01/02 ở gate | — |

Bằng chứng quyết định duy nhất: dòng `MEA02-BRANCH: <token>` + dòng `**Quyết định:**` trong `13-MEASUREMENTS.md` mục `## MEA-02`, kèm các khối A/B/C/D mô tả layout, máy và lượt chụp [CITED: 13-04-PLAN.md:205-290]. Một lượt chụp, một layout, một máy: Phase 13 tự dặn dòng quyết định "không được viết như một tính chất phổ quát của dslrBooth" [CITED: 13-04-PLAN.md:47]. Một nhánh chỉ dựa trên một layout nên được ghi như vậy trong verification.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Đóng dấu / xoá `activeJobId` (PHO-02) | Agent (booth PC) | — | Biến duy nhất nằm trong Agent (`agent.ts:98`); nhưng CLAUDE.md "All business logic lives HERE. Agent is a dumb relay only" — chỉ xoá một nhãn là bookkeeping, mọi quyết định "từ chối" vẫn ở server |
| Gán upload ↔ khách (PHO-01) | API / Backend (QueueService + LocalStore) | — | Chỉ server có `pending_print.composite_path` |
| Parse + allow-list `photoUrl` (PHO-05) | API / Backend | — | Cổng vào `onFileUpload`/`recordWalkInUpload`; khoá cấu hình ở `config.ts` |
| Tải bytes + ghi file (PHO-03) | API / Backend (module fs mới, ngoài `LocalStore`) | Database (cột `image_url`) | `LocalStore` giữ mọi SQL; fs là module riêng |
| Phục vụ ảnh local (PHO-03) | API / Backend (route Express) | CDN/Static — **không dùng** | `express.static` bị cấm, khuôn `serveUploadedAsset()` |
| Sweep re-resolve (PHO-04) | API / Backend (timer trong process) | Database (đọc cửa sổ có LIMIT) | Cùng khuôn `NotificationService.start()/sweep()` |
| Cảnh báo streak (PHO-06) | API / Backend (`/health`) | Database (đọc N dòng cuối) | `/health.warnings` là bề mặt cảnh báo đã có (Phase 17) |

## Standard Stack

### Core
Không thêm gói nào. Mọi thứ dựng trên cái đã có [VERIFIED: mirror-request/package.json — dependencies `better-sqlite3`, `dotenv`, `express`, `mysql2`, `winston`, `winston-daily-rotate-file`, `ws`].

| Thành phần | Nguồn | Mục đích | Vì sao |
|---|---|---|---|
| `fetch` toàn cục của Node | runtime | tải share page + bytes ảnh | Đã là cách `imageUrlResolver.ts` làm; không cần `node-fetch` |
| `sniffImageKind()` | `src/cms/uploadHandler.ts:106` (đã export) | magic-byte sniff 4 kiểu | Dùng lại, **không** thêm gói `file-type` |
| `serveUploadedAsset(dir)` | `src/cms/uploadHandler.ts:309` (đã export) | route phục vụ | Nhận `uploadDir` làm tham số nên dùng được với thư mục khác |
| `better-sqlite3` prepared statements | LocalStore | SQL mới | Mọi SQL ở `LocalStore` (PROJECT.md Key Decisions) |
| `vitest` ^2.1.4 + `supertest` | devDependencies | test | Đã chạy xanh ở phiên này (42 test, 4 file) |

**Installation:** không có. **Version verification:** không áp dụng (không gói mới).

### Alternatives Considered
| Thay vì | Có thể dùng | Đánh đổi |
|---|---|---|
| Hand-rolled `sniffImageKind` | `file-type` (npm) | Thêm phụ thuộc cho 4 hằng số; header `uploadHandler.ts` đã quyết "deliberately hand-rolled" — giữ |
| Cột `composite_stem` + index (PHO-01) | Quét `pending_print` trong JS | Xem §PHO-01 — bảng bị chặn bởi retention nên quét là đủ; cột là chi phí migration |

## Package Legitimacy Audit

Phase này không cài gói ngoài nào → không có gì để kiểm `gsd-tools query package-legitimacy`. Không có gói nào bị `[SLOP]`/`[SUS]`.

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Architecture Patterns

### Sơ đồ luồng `file_upload` hôm nay (C4′ nằm ở bước 3-4)

```
dslrBooth (booth PC) --HTTP GET /dslrbooth-event?event_type=file_upload&param1..4--> Agent trigger server
   triggers/server.ts:56-66  params = mọi query key có giá trị `string` (key lặp -> array -> BỊ BỎ, :60)
        |
        v  agent.ts:205 onEvent -> :244-256 message{ event_id: UUID, jobId: activeJobId (:253), payload:{...params} }
        |            outbox.append(:257) ; ws.send(:258)          <- jobId đóng dấu TẠI LÚC EVENT TỚI
        v  (WS, replay từ outbox khi reconnect: object đã lưu, jobId giữ nguyên)
Server agentServer.ts:~185-207  hasSeenAgentEvent -> eventHandler(event, jobId, payload, {timestamp})
        v
QueueService.onAgentEvent (queueService.ts:1056)  -> logAgentEvent (log 1 dòng, CHỈ param3 cho file_upload)
        v  :1188-1193
   jobId truthy ? ----yes----> onFileUpload(jobId,payload) (:1506)
        |                         kind != print -> bỏ (:1507-1511)
        |                         photoUrl = payload.photoUrl ?? param2 (:1512)  <- chỉ kiểm không rỗng (:1513)
        |                         pending = getPendingPrint(jobId) (:1527)  -- khoá theo jobId ĐÃ ĐÓNG DẤU
        |                         pending undefined -> warn + DROP (:1528-1537)
        |                         setPendingPrintPhotoUrl(jobId,url) (:1553)  <- GHI, C4' khi jobId = B ≠ chủ ảnh
        |                           false -> (booth rảnh & URL khác) recordWalkInPhoto (:1555-1558)
        |                           true & pending.status='resolved' -> promoteNoPhotoToCompleted + recordPhotoHistory + sendNotification (:1563-1575)
        |                           true & awaiting/expired -> chỉ ghi slot, chờ finalizePendingPrint
        no --> booth không gắn job ? --yes--> recordWalkInUpload (:1582) -> recordWalkInPhoto (:1589) -> WALKIN-<sha1[0:8]>
                                      --no---> (không gì cả, KHÔNG log riêng)

finalizePendingPrint (:782) [cửa printing/grace/operator]: markPendingPrintFinalized -> photoUrl ?
   completeJob + recordPhotoHistory(:804) + sendNotification(:805)   |   closeJobNoPhoto
recordPhotoHistory (:1632, try/catch) -> writePhotoHistory (:1648) -> recordEventPhoto (:1658)
   -> `void this.resolvePhotoImageUrl(jobId, photoUrl)` (:1682, không await)
resolvePhotoImageUrl (:1702): resolveImageUrl(shareUrl) 4 s, MỘT lần, nuốt lỗi -> setEventPhotoImageUrl (:1706)
```

### Bảng đường đi của một `file_upload param3=print` (để viết replay test)

`S` = `jobId` do Agent đóng dấu, `C` = `booth_state.current_job_id`. [VERIFIED: queueService.ts:1188-1193 và 1506-1578, đọc ở HEAD]

| # | S | C | Slot của S | Hôm nay | Ghi chú |
|---|---|---|---|---|---|
| 1 | undefined | undefined | — | `recordWalkInUpload` → dòng `WALKIN-*` dưới "Khách vãng lai", không notification | Phase 12, user-approved |
| 2 | undefined | có job | — | **Bỏ im lặng** (chỉ dòng log chung của `logAgentEvent`) | Không có log lý do |
| 3 | có | bất kỳ | không có | warn + DROP (`:1528-1537`) | D-04 |
| 4 | có | = S | `awaiting`/`expired` | **Ghi URL vào slot của S** (`:1553`); finalize sau gửi cho S | **C4′ khi S = B nhưng ảnh là của A** |
| 5 | có | khác/idle | `resolved` + `photo_url` NULL | Giao muộn cho S (`promoteNoPhotoToCompleted` `:1569`) | Đúng nếu S đúng là chủ ảnh |
| 6 | có | idle | `resolved` + đã có ảnh, URL khác | Cứu thành walk-in (`:1555-1558`) | Đây mới là "biến thể IDLE → Khách vãng lai" ở HEAD |

Hai điều rút ra: (a) kịch bản headline của Success Criterion 1 là **dòng 4**; (b) mô tả "biến thể IDLE" trong REFERENCE §4 (`recordWalkInUpload()` khi `activeJobId` còn trỏ A) **không khớp mã HEAD** — `recordWalkInUpload` chỉ chạy khi `jobId` rỗng; với dấu cũ A và booth rảnh, ảnh của A rơi vào dòng 5 (giao đúng cho A) hoặc dòng 6. Replay test phải nhắm đúng dòng nào nó nói là đang kiểm.

### Cấu trúc đề xuất
```
mirror-request/src/
├── queue/compositeStem.ts        # hàm thuần được export (tách từ QueueService.compositeStem :675) — Nhánh A cần dùng ở ngoài lớp
├── photos/photoUrlPolicy.ts      # PHO-05: parse + allow-list host (nhận danh sách qua tham số, không đọc config ở đây)
├── photos/photoAssetStore.ts     # PHO-03: tải/ghi/xoá file (fs thuần, không SQL)
├── photos/photoImageSweeper.ts   # PHO-04: start()/stop()/sweep() theo khuôn NotificationService
└── state/localStore.ts           # thêm đọc có cửa sổ + LIMIT; mọi SQL mới ở đây
```
Tên thư mục là gợi ý (Claude's Discretion); ràng buộc cứng là: không SQL ngoài `LocalStore`, fs ngoài `LocalStore`.

### Anti-Patterns to Avoid
- **`express.static` cho `data/photos/`** — bị cấm (SC2); content-type phải đến từ bytes.
- **Đặt tên file theo `jobId` thô trong đường dẫn mà không kiểm ký tự** — `jobId` lấy từ DB/ticket nhưng walk-in là `WALKIN-<hex>`; kiểm `^[A-Za-z0-9_-]{1,64}$` trước khi dùng làm tên file, bỏ qua bản local (log) nếu không khớp.
- **Ghi log URL ở mức `info`** — D-13 của Phase 7: "It does **not** carry the fotoshare URL at `info`" [VERIFIED: 07-CONTEXT.md:204-208]. Dòng từ chối của PHO-05 chỉ ghi lý do + hostname, không ghi URL.
- **Awaiting mạng trong đường sự kiện** — `writePhotoHistory` gọi `void this.resolvePhotoImageUrl` có chủ đích (`:1665-1682`); download phải cùng khuôn.

## Bản đồ file:line cho mục 1-8 (đo ở HEAD)

### 1. `file_upload` end-to-end (đường C4′)
- Agent parse: `dslrbooth-agent/src/triggers/server.ts:56` (route `/dslrbooth-event`), `:60` `if (key !== 'event_type' && typeof value === 'string')` — một key lặp thành array và bị bỏ; `:66` `logger.info(\`Trigger received: ${eventType} ${JSON.stringify(params)}\`)` — log Agent in **trọn** params ở mức `info` [VERIFIED: các dòng đó].
- Đóng dấu: `agent.ts:98` `let activeJobId: string | undefined`; `agent.ts:171` `setActiveJobId: (jobId) => { activeJobId = jobId }`; `agent.ts:253` `jobId: activeJobId,`; `agent.ts:254` `payload: { ...params, ...(photoUrl ? { photoUrl } : {}) },` — Agent chuyển **mọi** param nguyên vẹn nên `param1` nếu dslrBooth gửi sẽ tới server (trừ key lặp). `agent.ts:211-213`: `session_end` chỉ reset display, **không** động tới `activeJobId`.
- Đặt/xoá `activeJobId`: `commands.ts:107` `deps.setActiveJobId(jobId)` (đóng dấu TRƯỚC `startSession`); `commands.ts:89` và `:139` `deps.setActiveJobId(undefined)` (huỷ vì phiên cục bộ / start thất bại). Không có đường xoá nào khi `session_end`.
- Server nhận: `agentServer.ts:~185-207` → `queueService.ts:1847` `agentServer.registerEventHandler(... qs.onAgentEvent(...))` → `onAgentEvent` `:1056` → nhánh `:1188-1193`.
- Ghi `pending_print`: `LocalStore.setPendingPrintPhotoUrl` (`localStore.ts:2155`) với predicate `WHERE jobId = ? AND (status IN ('awaiting','expired') OR (status = 'resolved' AND photo_url IS NULL))`.
- Ghi `event_photo`: `recordEventPhoto` `localStore.ts:2395` (`INSERT OR IGNORE`), gọi từ `queueService.ts:1658` (khách) và `:1596` (walk-in).
- Ghi `notification_record`: `finalizePendingPrint` `:805` / late-arrival `:1575` → `sendNotification` → `NotificationService.sendPhotoLink` → `store.enqueueNotification` (`notificationService.ts:71`).
- Trích nguyên văn nhánh dispatch [VERIFIED: queueService.ts:1188-1193]:
  `} else if (eventType === 'file_upload' && payload) {` / `if (jobId) {` / `this.onFileUpload(jobId, payload);` / `} else if (this.store.getBoothCurrentJobId() === undefined) {` / `this.recordWalkInUpload(payload);`
- Gợi ý harness replay (SC1): `test/queue-file-upload-print.test.ts` dựng `QueueService` với store giả + `createPendingPrintRegistry` (`test/helpers/pendingPrintRegistry.ts`); `test/queue-walkin-photo.test.ts` cho walk-in; `test/event-photo-image-url.test.ts` dùng `new LocalStore(tmp)` thật. Kịch bản SC1 cần **hai** slot (A `resolved` + `photo_url` NULL, B `awaiting`), `booth_state.current_job_id = B`, rồi `onAgentEvent('file_upload', 'B', { param2: <URL của A>, param3: 'print', ... })`; khẳng định `getPendingPrint('B').photoUrl` vẫn `undefined` và `sendPhotoLink` không được gọi với URL của A. Dùng `LocalStore` thật (đã có mẫu) thay vì store giả để predicate SQL thực sự chạy.

### 2. `compositeStem()`
- Định nghĩa: `queueService.ts:675` — `private compositeStem(compositePath: string): string` (**private**, không export) [VERIFIED]: chuẩn hoá `\`→`/`, lấy basename, bỏ đuôi file, bỏ hậu tố `_Nx` bằng `/_\d+x$/i`.
- `printing` dùng nó ở `:760` — `if (this.compositeStem(compositePath) !== this.compositeStem(heldPath)) {` rồi `printing ignored: composite ... is not this attempt's ...` (`:761`). Đây là kỷ luật D11-03 mà Nhánh A mở rộng.
- `extractCompositePath` `:639`: với `printing` đọc `param1`; với `processing_start` quét mọi `paramN`, lấy giá trị cuối khớp `\\Prints\\`. **Không** dùng được cho `file_upload` (nó quét cả `param2` là URL) — Nhánh A phải đọc `payload.param1` trực tiếp.
- Không test nào gọi `compositeStem` trực tiếp (grep `test/`), nên tách thành hàm export là an toàn.
- Dữ liệu thật: 43/43 `composite_path` khác NULL cho 43 stem khác nhau, 43/43 khớp `^\d{8}_\d{6}_\d{3}$` (xem §Số đo) — khoá stem duy nhất trên mẫu này.

### 3. Đường resolve ảnh
- `isFetchableShareUrl()` — `display/imageUrlResolver.ts:54`: chỉ chặn scheme ngoài http(s), `localhost`, `::1`, `0.0.0.0`, dải v4 `127/0/10/169.254/172.16-31/192.168`; **không** allow-list host. (Đừng siết — ROADMAP.)
- `extractDirectImageUrl()` — `:90`: bốn regex `og:image` và `twitter:image`; chỉ nhận `^https?://`.
- Timeout 4 s — `:37` `export const RESOLVE_TIMEOUT_MS = 4_000;`; `resolveDirectImageUrl(shareUrl, opts)` `:114` có seam `opts.timeoutMs` và `opts.fetchImpl`. `redirect: 'follow'` ở `:127`.
- Nơi gọi: `queueService.ts:204-205` mặc định `(shareUrl) => resolveDirectImageUrl(shareUrl)` (không truyền timeout), seam `bindImageUrlResolver` `:413`.
- `photoUrl` chỉ kiểm không rỗng: `queueService.ts:1512` và `:1585` — cùng một biểu thức `const photoUrl = String(payload.photoUrl ?? payload.param2 ?? '');` lặp hai chỗ → PHO-05 phải sửa **cả hai** (hoặc gom về một hàm). Sau đó chuỗi đi vào `pending_print.photo_url`, `event_photo.photo_url`, WS `/display` và webhook khách.
- Còn một resolver thứ hai, `notifications/resolveImageUrl.ts` (`resolveDisplayableImageUrl`, timeout 5 s, import ở `notificationService.ts:4`) — **không** thuộc đường `image_url`; đừng nhầm hai file.

### 4. `serveUploadedAsset()`
- `cms/uploadHandler.ts:309` `export function serveUploadedAsset(uploadDir: string): RequestHandler`. Thứ tự: `path.basename` → kiểm `path.dirname(resolved) !== root` → `statSync`/`openSync` → đọc `SNIFF_LENGTH` (12) byte → `sniffImageKind` → `Content-Type` từ bảng `ALLOWED_TYPES` cứng + `X-Content-Type-Options: nosniff`. Mọi lỗi → `genericNotFound` (404 cùng một hình dạng).
- `ALLOWED_TYPES` (`:44`) = `png`, `jpeg`, `gif`, `webp`; `EXTENSION_FOR_KIND` (`:64`) **không export** — PHO-03 cần export nó (hoặc một helper) để đặt đuôi file theo kind đã sniff; `data/photos/<jobId>.jpg` trong ROADMAP chỉ đúng với JPEG.
- Mount: `app.ts:266-275` — `app.get('/uploads/:filename', <cổng IP>, serveUploadedAsset(config.CMS_UPLOAD_DIR))`, cổng IP là hợp `DISPLAY_IP_WHITELIST ∪ CMS_IP_WHITELIST`, không có session (TV không có). Route ảnh nên đặt `/photos/:filename` cùng cổng.
- CMS đã chấp nhận đường dẫn gốc-tương-đối: `cmsPhotoPages.ts:112-116` `isRenderableImageUrl` → `if (url.startsWith('/')) return true;` — thumbnail CMS sẽ hiện được `image_url` dạng `/photos/...` mà không sửa.
- Đừng dùng `STORED_ASSET_URL_RE` (`:93`) cho ảnh khách: nó chỉ chấp nhận tên UUID; ảnh cần regex riêng.

### 5. `recordPhotoHistory()` — "history fails alone"
- `queueService.ts:1632` bọc `writePhotoHistory` (`:1648`) trong `try/catch`, comment nguyên văn: `History is the strictly less important of the two; it fails alone.` [VERIFIED: queueService.ts:1632-1646].
- Thứ tự "an toàn rồi mới đi hỏi bên thứ ba": `recordEventPhoto` (`:1658`) → sau đó `void this.resolvePhotoImageUrl(jobId, photoUrl)` (`:1682`), comment `The row is now safe. ONLY THEN do we go and ask a third party`. PHO-03 gắn vào **cuối `resolvePhotoImageUrl`** (sau khi có `direct`, `:1704`), không phải trước `recordEventPhoto`. Ghi file trong `try/catch` **lồng riêng** để lỗi đĩa không ngăn việc đặt `image_url` = URL CDN như hôm nay.
- Walk-in cũng đi qua `resolvePhotoImageUrl` (`:1604`) nên được hưởng bản local.

### 6. `deleteEventPhotos` — nơi xoá
Ba đường xoá hàng `event_photo`, **bản local phải theo cả ba**:
- `deleteEventPhotos(eventId): number` — `localStore.ts:2496` (chỉ trả số dòng, không trả `jobId`) ← `cmsPhotoRoutes.ts:196` (`POST /api/photos/clear`, gõ lại tên sự kiện để xác nhận).
- `deleteEventPhoto(jobId): boolean` — `localStore.ts:2548` ← `cmsPhotoRoutes.ts:259` (`POST /api/photos/delete`).
- `deleteEvent(id)` — `localStore.ts:2572`, một transaction gọi `deleteEventPhotos` rồi xoá `event` ← `cmsEventRoutes.ts:528`.
Quyết định H7 (ROADMAP giao cho plan): **khuyến nghị xoá file đi cùng hàng, chỉ do thao tác tay đã xác nhận, sau khi transaction DB commit, best-effort + log**. Lý do: D-11 (Phase 8) chỉ cho xoá bằng tay và câu xác nhận hứa "Toàn bộ cấu hình và lịch sử ảnh sẽ mất" (`localStore.ts:2556-2562`); để lại bytes sau câu đó là sai sự thật với người vận hành, và route ảnh phục vụ theo tên file chứ không theo hàng DB nên file mồ côi vẫn **truy cập được**. Không có quét dọn file mồ côi theo timer (D-11: "No auto-expiry ... no scheduled cleanup"). Cần `listEventPhotoJobIds(eventId)` (hoặc đọc trong cùng transaction) *trước* khi xoá vì `deleteEventPhotos` không trả id. Đây vẫn là **quyết định của người dùng**; xem Open Question 4.

### 7. Hạ tầng sweep/retry đã có
- `NotificationService` (`notifications/notificationService.ts`): `start()` `setInterval` (`:76-78`), `stop()` (`:81`), cờ re-entrancy `private sweeping = false` (`:22`, kiểm `:97-98`, `finally` thả `:123`), `sweepLimit` từ `config.NOTIFY_SWEEP_LIMIT` (`:44`; `config.ts:265` `NOTIFY_SWEEP_LIMIT: toNum('NOTIFY_SWEEP_LIMIT', 5),`), `NOTIFY_SWEEP_INTERVAL_MS` mặc định `3_000` (`config.ts:253`).
- SQL có `LIMIT`: `LocalStore.getDueNotifications(now, limit)` `localStore.ts:1953` — `LIMIT ?` nằm trong chuỗi SQL vô điều kiện, `safeLimit = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 1` (giá trị vô nghĩa bị kẹp về 1, không bị bỏ). Comment `:1937-1951` giải thích "x NOTIFY_FETCH_TIMEOUT_MS".
- Cửa sổ có cả hai cận bắt buộc: `countCompletedWithoutNotification(fromMs, toMs)` v.v. `localStore.ts:1769-1801`, header `:1745-1766` ("The window [fromMs, toMs] is REQUIRED and lives INSIDE the WHERE") và `/health` tính cửa sổ một lần, **fail-closed** khi `windowTo <= windowFrom` (`healthRoute.ts:263-281`).
- Timer có `unref()` + dọn trong `stop()`: `agentServer.ts:335-353` (purge `agent_event_replay` mỗi `REPLAY_PURGE_INTERVAL_MS = 60 * 60 * 1000`).
- Đăng ký vòng đời: `index.ts:71-72` `queue.start(); notifier.start();` và `:81-82` `queue.stop(); notifier.stop();`.
- Khuôn cho PHO-04: sweeper riêng (`start/stop/sweep`) + cờ `sweeping` + một hàm `LocalStore` có `WHERE image_url IS NULL AND captured_at >= ? AND captured_at <= ? ... ORDER BY captured_at DESC LIMIT ?`. Cận **trên** (tuổi tối thiểu ≥ `RESOLVE_TIMEOUT_MS` + biên) để sweep không đua với lần resolve đầu đang bay; cận **dưới** (1-2 giờ) để dòng NULL cũ 3 ngày không bao giờ bị quét. Thêm tập `inFlight` theo `jobId` để hai chu kỳ chồng nhau không resolve trùng. Chỉ mục `idx_event_photo_event_captured (event_id, captured_at DESC)` mở đầu bằng `event_id` — đặt thêm `event_id = ?` (sự kiện đang active) vào predicate hoặc chấp nhận quét bảng nhỏ; bảng chỉ dài ra (D-11) nên ưu tiên thêm `event_id`.

### 8. Khoá `.env` dạng danh sách
- `config.ts:88-92`: `const toCSV = (key: string, fallback: string[]): string[] => { const val = get(key); if (!val) return fallback; return val.split(',').map(s => s.trim()).filter(Boolean); };` Dùng ở `:127` `toCSV('PROXY_IP_WHITELIST', ['127.0.0.1'])`, `:132` `toCSV('DISPLAY_IP_WHITELIST', [])`, `:139` `toCSV('CMS_IP_WHITELIST', [])`; kiểu khai báo ở `types.ts` cạnh `CMS_UPLOAD_DIR` (`:296`).
- Tiền lệ fail-fast production: `config.ts:149-153` đẩy lỗi nếu `DISPLAY_IP_WHITELIST` rỗng khi `isProduction`. Một khoá allow-list host rỗng mà **không** fail-fast sẽ làm mọi ảnh bị từ chối im lặng — đúng thảm hoạ ROADMAP cảnh báo. Khuyến nghị: danh sách rỗng ở production = lỗi khởi động (cùng tiền lệ), ở dev/test = cho phép mọi host https (cùng "dev escape hatch" của `DISPLAY_IP_WHITELIST`), và ghi giá trị thật vào `.env.example` (literal `fotoshare.co` nằm ở file cấu hình, **không** ở mã).
- Hiện không có literal `fotoshare.co` nào trong mã thực thi của `mirror-request/src` — chỉ trong comment và comment SQL (grep: `localStore.ts:858,863` và comment ở 4 file khác). Gate tĩnh của SC4 phải quét **module allow-list** (và `config.ts`), không phải toàn `src/`, nếu không comment sẽ làm nó đỏ.
- Tiêm cấu hình: `vitest.config.ts` pin sẵn các khoá env cho test; thêm khoá mới có mặc định an toàn ở đó (hoặc tiêm qua tham số) để suite không phụ thuộc `.env` của máy (bài học đã ghi ở chính file đó).

## Số đo hiện trạng (bản copy DB, chỉ đọc)

Quy trình: copy `mirror-request/data/extension-service.sqlite` (+`-wal` 0 byte, `-shm`) sang thư mục scratchpad, mở bằng `better-sqlite3` với `readonly: true` (host không có CLI `sqlite3`). Chỉ in số đếm và hostname — không URL, email, số điện thoại. File live sửa lần cuối `Oct 4 08:08`; copy không có bảng `schema_version` (DB này chưa chạy migration Phase 14 — lần boot kế tiếp sẽ áp toàn bộ danh sách).

| Đại lượng | Giá trị đo | ROADMAP viết | Khớp? |
|---|---|---|---|
| `pending_print` tổng | 49, tất cả `resolved` | 49 | ✓ |
| `resolved` + `photo_url IS NULL` | **12** | 12/49 | ✓ |
| ...theo `approved_by` | `grace` 5, `printing` 1, `NULL` 6 | "5 qua grace, 1 qua printing, 6 trước Phase 11" | ✓ |
| ...trong 12 đó có `composite_path` | **7** (6 `NULL`-approved + 1 `printing`) ; 5 dòng `grace` đều **không** có composite | (không nêu) | **chi tiết mới** |
| `event_photo` tổng / `image_url` NULL / `WALKIN-*` | 23 / 0 / 0 | 23 / 0 / 0 | ✓ |
| `event_photo.photo_url` host | `fotoshare.co` 23/23 (https 23/23) | 23/23 | ✓ |
| `event_photo.image_url` host | `cdn-bz-op.fotoshare.co` 23/23 (4 segment, đuôi `.jpg` 23/23) | 23/23 | ✓ |
| `captured_at` | toàn bộ trong 1 giờ, một ngày (2026-08-21 10:16-11:17 UTC) | — | — |
| stem(`image_url`) = stem(`composite_path`) cùng `jobId` | **22/22** so sánh được, 0 lệch (1 dòng không có composite) | — | **mới** |
| `composite_path` có `_Nx` | 5/43; còn lại không hậu tố | — | — |
| Chuỗi NULL liên tiếp dài nhất (dòng có composite, theo thời gian) | 6 nếu tính cả trước Phase 11; **1** nếu chỉ tính dòng có `approved_by` | — | — |
| `queue_job` | `completed` 42, `failed` 30, `no_photo` 12, `queued` 136 | 136 queued | ✓ |
| `notification_record` | `delivered` 5, `failed` 6 | 5 / 6 | ✓ |

Ý nghĩa cho planner: (i) "5 qua grace" **không** phải chữ ký "ảnh về muộn" vì thiếu composite — chữ ký thật chỉ còn 1 dòng `printing`; (ii) 22/22 trùng stem nghĩa là tên file CDN của `og:image` mang stem của composite — một kênh định danh **không cần `param1`** (xem Open Question 2) — nhưng cũng nghĩa là trên mẫu này không có ca gán sai nào; (iii) chuỗi NULL dài nhất của dòng Phase 11+ là 1, nên ngưỡng N=3 của PHO-06 không kích hoạt trên lịch sử này; (iv) 43/43 stem duy nhất → khoá tra cứu theo stem không va chạm trong mẫu.

Bố cục đĩa: `data/uploads` 5.0 MB (5 file), `data/backups` 1.4 MB; ổ chứa `/dev/mapper/ubuntu--vg-ubuntu--lv` 96 GB, dùng 78 %, trống 21 GB [VERIFIED: du/df ở phiên này]. ~150 MB cho 500 khách không phải vấn đề dung lượng.

## Nhánh A (PHO-01 nguyên văn) — chi phí và thiết kế

Chỉ áp dụng khi token là `i-param1-usable` (hoặc `ii-...` sau sửa Agent).

- **Phạm vi mã:** server. Tách `compositeStem` thành hàm export; thêm đọc theo stem vào `LocalStore` (SQL mới nằm đó); đổi `onFileUpload` để khoá tra cứu là `payload.param1` → stem → slot, **thay cho** `jobId` đóng dấu. `jobId` đóng dấu giữ vai trò log (`event_job=`), như `onPrintComposite` đã làm với D-06 ("the event's own jobId is never trusted as the source of truth", `queueService.ts:716-718`).
- **Truy vấn:** `pending_print` chỉ có `composite_path` (đường dẫn đầy đủ), không có cột stem; REFERENCE §4 nói "cần một index hoặc một cột stem". Bảng này bị chặn bởi retention theo cặp (STO-05; schema comment `localStore.ts:743-748`, đo 49 dòng) nên **quét các dòng `composite_path IS NOT NULL` và so stem trong JS** là đủ và không cần migration; cột `composite_stem` + backfill chỉ đáng khi chịu thêm một `MIGRATIONS` entry (version kế tiếp sau 20, `localStore.ts:617`). Luật khớp: 0 dòng → "không định danh" ; 1 dòng → gán; >1 dòng → từ chối + log (không đoán).
- **Không lọc theo `status`** khi tra cứu — cùng cảnh báo của `getPendingPrint` (`localStore.ts:2060-2065`): lọc dòng `expired`/`resolved` sẽ làm ảnh muộn hợp lệ bị coi là "không có phiên nào chờ".
- **Hệ quả tích cực ngoài C4′:** upload của lần chụp bị loại (retake) tới sau khi slot bị ghi đè bằng composite lần 2 sẽ không khớp stem → bị từ chối, thay vì ghi đè ảnh được giữ (hôm nay "last upload wins", comment `:1539-1552`). Cần test riêng.
- **Quyết định mở (không có trong ROADMAP):** upload `print` không khớp slot nào — (a) booth rảnh → vẫn thành `WALKIN-*` (giữ Phase 12), (b) booth đang gắn khách → từ chối + log (khác hôm nay, vốn bỏ im lặng ở dòng 2 của bảng), (c) `param1` vắng hẳn → từ chối hay quay về `jobId` đóng dấu? Quay về đóng dấu mở lại C4′; khuyến nghị từ chối + log và để verification nêu rõ.
- **Test hiện có sẽ đỏ:** `queue-file-upload-print.test.ts` và các test cùng họ gửi `file_upload` chỉ có `param2/param3` (ví dụ `queue-walkin-photo.test.ts:~40`). Fixture `test/helpers/realSessionUploads.ts` đã có `param1` cho cả năm upload, nhưng **chính file đó là nguồn tranh cãi** (Pitfall 1) — đừng coi nó là số đo.
- **Log:** dòng gán/từ chối ghi `jobId` + stem, **không** ghi URL (D-13) và theo `agentEventDetail` (`queueService.ts:969-972`) hiện cố ý *không* log `param1`/`param2` ở `info` — giữ nguyên, hoặc quyết định tường minh nếu muốn log stem.
- **Sub-case `ii`:** nếu Agent bỏ `param1` do bộ lọc `typeof value === 'string'` (`triggers/server.ts:60`), phải sửa Agent và build lại exe Windows (`package.json` của agent: `build:exe` = `pkg dist/index.js --targets node18-win-x64`); commit `1131153` ghi "a server fix needs no rebuild+redeploy of the 43MB booth binary" [CITED: git show 1131153]. Đó là chi phí thật của nhánh này.

## Nhánh B (PHO-02 dự phòng) — chi phí, điểm yếu, bằng chứng cần

Chỉ áp dụng khi token là `iii-not-sent` (hoặc `iv`/`v` mà planner chọn bỏ PHO-01).

**Việc phải làm:** Agent xoá `activeJobId` khi `session_end` (chỉnh `agent.ts` quanh `:211`); server từ chối `file_upload` không định danh được kèm một dòng log lý do. Cần build lại và cài lại exe booth (cùng chi phí sub-case `ii`).

**Ba điểm yếu mà ROADMAP/REFERENCE không nêu — verification phải nói thẳng:**

1. **Không đóng được kịch bản headline của SC1.** Dispatch khách B chạy `commands.ts:107` `deps.setActiveJobId(jobId)`, ghi đè nhãn ngay cả khi `session_end` của A đã xoá nó. Từ lúc B được dispatch tới lúc B được dispatch tiếp theo, mọi upload tới Agent mang `jobId = B` — kể cả upload muộn của A — và server không có gì để phân biệt (dòng 4 của bảng đường đi). Xoá khi `session_end` chỉ vô hiệu hoá nhãn cũ trong khoảng **giữa hai khách** (grace `RETAKE_GRACE_MS` 20 s + countdown `NEXT_GUEST_COUNTDOWN_MS` 7000 ms trong cấu hình mẫu [CITED: queue-file-upload-print.test.ts CONFIG; config.ts]) và ở nhánh booth rảnh. Với hàng chờ liên tục, khoảng đó là phần nhỏ của thời gian. Nghĩa là: replay đúng "A đóng `no_photo`, B đang đứng ở booth, upload của A tới muộn" **sẽ vẫn ghi ảnh A vào B** ở Nhánh B, và SC1 chỉ đạt được ở phần "biến thể booth rảnh". Cần người dùng/planner quyết: thu hẹp SC1 cho Nhánh B và ghi phần dư rõ ràng, hoặc thêm một cơ chế định danh khác (Open Question 2).
2. **Va chạm với walk-in đã được user duyệt ở Phase 12.** "Server từ chối upload không định danh được" mâu thuẫn với dòng 1 của bảng (`recordWalkInUpload`, `WALK_IN_GUEST_NAME = 'Khách vãng lai'`, `queueService.ts:82-83`). Phase 12 được ghi là user-approved và có số đo: "38 of 71 real composites were discarded because no job was bound" [VERIFIED: 07-CONTEXT.md:88-96]. Sau khi Agent xoá nhãn, một khách vãng lai thật và một upload muộn của A khi booth rảnh trông **y hệt nhau** (`jobId` rỗng, booth rảnh). Nhánh B buộc chọn: giữ walk-in (và ảnh muộn của A lên tường dưới "Khách vãng lai" — đúng điều SC1 cấm) hoặc bỏ walk-in (mất lại 38/71 composite của sự kiện 2026-08-21). Đây là xung đột với quyết định đã khoá, không phải chi tiết cài đặt.
3. **Từ chối nhầm upload hợp lệ của chính khách hiện tại.** Upload `print` có thứ tự không cố định so với `session_end`: đo thấy tới **sau** `session_end` 0.5 s (07-EVIDENCE điểm 14) và ~1 s (job `BZWCWFN6`, `sessionEnded()` comment) [VERIFIED: queueService.ts:465-467 (comment trong `sessionEnded()`); 07-EVIDENCE-dslrbooth-triggers.md:208]. Nếu Agent xoá nhãn *ngay* tại `session_end`, upload hợp lệ đó mang `jobId` rỗng, và trong lúc booth còn gắn khách (grace) server sẽ bỏ nó (dòng 2) — biến một lần giao đúng hôm nay thành "không gửi". Giảm nhẹ khả thi: Agent xoá **trễ** N giây và theo kiểu compare-and-clear (chỉ xoá nếu nhãn vẫn bằng id lúc `session_end`, để không xoá nhãn của B vừa được dispatch). Đây là lựa chọn thiết kế mở, chưa có số đo cho N.

**Điều phải nói trong verification Nhánh B (ROADMAP yêu cầu "nói rõ"):** PHO-02 đổi "gửi sai ảnh" thành "không gửi" **chỉ cho phần dòng 5/6 và khoảng giữa hai khách**; dòng 4 vẫn gửi sai; và một số upload hợp lệ sau `session_end` có thể thành "không gửi". Nó yếu hơn PHO-01 hẳn.

**Bằng chứng quyết định:** token MEA-02 (`iii`) — và nếu muốn thử cứu SC1 ở Nhánh B, một số đo mới ngoài ROADMAP (xem Open Question 2).

## PHO-03 — asset store local

- **Vị trí:** thư mục mới, khoá `.env` riêng cùng khuôn `CMS_UPLOAD_DIR` (`config.ts:175` `CMS_UPLOAD_DIR: get('CMS_UPLOAD_DIR') ?? './data/uploads',`) — gợi ý `PHOTO_STORE_DIR` mặc định `./data/photos`, nằm **ngoài cây mã** như D-15. Tên khoá là Claude's Discretion; ROADMAP chỉ nêu `data/photos/<jobId>.jpg`.
- **`.gitignore` hiện chỉ có `data/uploads/`** (`mirror-request/.gitignore`) — **chưa có `data/photos/`**. Ảnh khách là dữ liệu cá nhân; thêm `data/photos/` vào `.gitignore` **trong cùng commit** tạo thư mục, theo đúng lập luận đã ghi ở chính file đó cho `data/uploads/`.
- **Sao lưu:** `scripts/backupDatabase.ts` không nhắc `uploads` hay `photos` (grep rỗng). Bản local nằm cùng đĩa với DB nên PHO-03 chống "fotoshare chết" nhưng **không** chống "đĩa chết" (OPS-04 chỉ sao lưu SQLite). Nêu rõ trong runbook; không mở rộng phạm vi.
- **Quyền file:** OPS-03 (Phase 13) vừa vá world-readable cho `.env`/DB/`data/backups`/`logs`; `data/photos` là thư mục thứ năm cần cùng bước đặt quyền trong checklist `DEPLOYMENT.md` §12.
- **Tải bytes (mặt SSRF mới):** hôm nay server chỉ fetch *trang* share (≤256 KB, `MAX_BODY_BYTES` `imageUrlResolver.ts:33`); PHO-03 fetch URL `og:image` do trang bên thứ ba quyết định. Bắt buộc: (1) `isFetchableShareUrl(imageUrl)` + allow-list host của PHO-05 áp cho **URL ảnh** (host CDN khác host trang: `cdn-bz-op.fotoshare.co` vs `fotoshare.co` — khớp theo "host trùng **hoặc** là tên miền con của mục trong danh sách" để một mục `fotoshare.co` phủ cả hai); (2) `redirect: 'manual'` và kiểm lại từng bước nhảy — `redirect: 'follow'` đã gửi request tới host đích *trước khi* `res.url` cho phép kiểm; (3) trần dung lượng đo theo luồng, huỷ khi vượt; (4) sniff bằng `sniffImageKind` trên 12 byte đầu **trước khi ghi**; (5) timeout dài hơn 4 s (không nằm trên đường chụp); (6) ghi `flag: 'wx'` hoặc ghi tạm + `rename` để không để lại file dở. Đã kiểm trên Node v24.15.0 ở phiên này: `fetch(..., { redirect: 'manual' })` trả đúng `302` có header `location`, và đọc luồng rồi `reader.cancel()` dừng được sau khi vượt trần [VERIFIED: chạy script loopback ở phiên này; engines của dự án là Node 20.x — chưa chạy trên 20].
- **Kích thước:** ví dụ đo trong mã: 314 KB (`imageUrlResolver.ts` header), 522164 bytes (`resolveImageUrl.ts` header). Trần gợi ý ≥ 5 MB theo `CMS_UPLOAD_MAX_BYTES` mặc định 5242880 (`config.ts:176`) hoặc khoá riêng.
- **`image_url` sau khi có bản local:** ROADMAP SC2 đòi `event_photo.image_url` trỏ vào route local, nghĩa là URL CDN đã resolve bị ghi đè (mất thông tin). Nếu tải lỗi thì đặt `image_url` = URL CDN như hôm nay. Hệ quả cần chốt: một dòng `image_url` là CDN (tải lỗi) sẽ **không bao giờ** được thử tải lại nếu predicate sweep PHO-04 chỉ là `image_url IS NULL`; muốn thử lại phải mở rộng predicate thành "NULL hoặc không bắt đầu bằng tiền tố route local". Và 23 ảnh đã có (CDN, 2026-08-21) nằm ngoài cửa sổ 1-2 giờ nên **không bao giờ** có bản local nếu không có một lần backfill riêng — ngoài tiêu chí SC2 ("Sau mỗi lượt chụp"), cần người dùng quyết có làm không.
- **Đảo ngược D-10 (Phase 8).** D-10 ghi: "Photos are stored as a **URL row in SQLite**, not downloaded ... No disk quota, no garbage collection, no second copy of real guests' photographs to secure." [VERIFIED: 08-CONTEXT.md:97-102]. PHO-03 phủ định đúng vế đó. PROJECT.md đã đưa "lưu bản sao bytes local" vào phạm vi v1.1, nên đây là **quyết định bị thay thế có chủ ý**, nhưng plan phải ghi nó như một quyết định thay thế D-10 (cộng comment đầu `imageUrlResolver.ts` và comment `localStore.ts:840-852` đang nói ngược), kèm hệ quả "bản sao thứ hai cần bảo vệ" ở trên. D-11 (không xoá tự động) giữ nguyên — xem mục 6.

## PHO-04 — sweep re-resolve

Khuôn: mục 7. Khuyến nghị cụ thể (đều là Claude's Discretion):
- Chu kỳ 30 s (audit), `LIMIT` nhỏ (≈5), cận dưới 1-2 giờ, cận trên ≥ `RESOLVE_TIMEOUT_MS` + biên; tất cả là khoá `.env` có mặc định (khuôn `NOTIFY_SWEEP_*`), không hằng số chôn trong mã.
- Truyền `timeoutMs` dài hơn qua seam `resolveDirectImageUrl(shareUrl, { timeoutMs })` — sweep không nằm trên đường chụp nên 4 s không còn lý do.
- Chuỗi hai bước (resolve → tải → ghi file → đặt `image_url`) nên là **một** hàm dùng chung cho lần gọi đầu (`resolvePhotoImageUrl`) và sweep, để hai đường không lệch nhau.
- SC3 kiểm: một `event_photo` có `image_url` NULL do lần đầu timeout được điền sau ≤ một chu kỳ mà không ai can thiệp; dòng NULL 3 ngày tuổi không bao giờ bị chọn (test bằng `captured_at` giả); `LIMIT` thực sự cắt (như `notification-sweep-limit.test.ts`). Có helper `test/helpers/loopbackOnlyFetch.ts` để không chạm mạng thật.
- Hôm nay `image_url IS NULL` = 0/23; sweep sẽ không có việc thật trên DB hiện tại — SC3 chỉ chứng minh được bằng dữ liệu dựng.

## PHO-05 — parse + allow-list `photoUrl`

- Một hàm duy nhất (tên gợi ý `parseAllowedPhotoUrl`) nhận `(raw, allowedHosts)` và trả `{ ok: true, url } | { ok: false, reason }`; gọi ở **cả** `onFileUpload` (`:1512`) và `recordWalkInUpload` (`:1585`). Đường từ chối: `return` trước `setPendingPrintPhotoUrl` → slot không có `photo_url` → hết grace thì `closeJobNoPhoto` — chính là "đường `no_photo` thật" của SC4 (`finalizePendingPrint` `:807`).
- Luật tối thiểu: `new URL()` parse được; scheme `https:` (khuyến nghị; `isFetchableShareUrl` cho phép cả `http:` — hai việc khác nhau); từ chối `username`/`password` không rỗng (`https://allowed@evil/` đánh lừa người đọc); `hostname` hạ chữ thường, bỏ dấu chấm cuối; khớp host = bằng hoặc đuôi `.host` của một mục. Lý do tồn tại: M9 của audit, vì chuỗi này sẽ được email cho khách và `notification_record` vẫn `delivered` khi receiver trả 2xx.
- **Dòng log từ chối:** một dòng `warn` có lý do (`unparseable` | `scheme` | `host_not_allowed`) và **hostname** nếu có — không URL (D-13 + `mask()` chỉ che dãy ≥7 chữ số, không che URL). Lý do này là thứ SC4 đòi ("kèm một dòng log nói lý do").
- Không đụng `isFetchableShareUrl`/`extractDirectImageUrl` (ROADMAP). Allow-list *thêm* một cổng ở cửa vào, không thay hai hàm đó.
- Gate tĩnh SC4: không có literal `fotoshare.co` trong module allow-list/`config.ts` (grep), cộng test hành vi hai chiều: URL host ngoài danh sách → không persist, không `sendPhotoLink`; đổi danh sách `.env` → cùng URL được nhận (chứng minh không có hardcode).
- Cấu hình: khoá danh sách qua `toCSV`; rỗng ở production = lỗi khởi động (tiền lệ `config.ts:149-153`). **Triển khai phải thêm khoá vào `.env` thật trước khi khởi động lại**, nếu không dịch vụ không lên.

## PHO-06 — cảnh báo "chụp được, upload không ra"

- **Tín hiệu từ dữ liệu có sẵn, không bảng/cột mới:** N dòng `pending_print` `status = 'resolved'` **gần nhất** (theo `resolved_at`) trong cửa sổ có hai cận, **tất cả** có `composite_path IS NOT NULL` (nghĩa là `processing_start` đã tới) và `photo_url IS NULL`. Dòng `composite_path IS NULL` là "chưa từng có slot" (`markPendingPrintFinalized` chèn dòng `resolved` composite NULL, `localStore.ts:2207`) — **không** đếm. N cấu hình được, mặc định 3 (REFERENCE H10; SC5: "ba job ... đúng một cảnh báo (hai job thì chưa)").
- **Cần cửa sổ bắt buộc** như OBS-01/02 (header `localStore.ts:1745-1766`): cận trên = thời gian lắng (tái dùng `HEALTH_RECONCILE_GRACE_MS` 300 s) để một upload sắp về (auto-print BẬT làm `printing` đóng job trước upload — 07-EVIDENCE điểm 10) không bị tính; cận dưới = lookback, nếu không thì N dòng cuối của một sự kiện cũ làm `/health` `degraded` mãi. Fail-closed khi cửa sổ rỗng/không hợp lệ (khuôn `healthRoute.ts:263-281`).
- **Va chạm với cảnh báo đã có (Phase 17, OBS-02):** `healthRoute.ts:295-301` đã cảnh báo ngay khi `countResolvedPendingPrintsWithoutPhotoUrl > 0` trong cửa sổ, câu chữ "`... the signature of an upload that arrived late and was attributed to the wrong customer.`" Hệ quả: (i) SC5 "hai job thì chưa" **không thể đúng ở mức toàn `/health.warnings`** — hai dòng NULL trong 24 h đã sinh cảnh báo OBS-02 từ job đầu tiên; test SC5 phải khẳng định theo **chuỗi cảnh báo riêng của PHO-06**, không theo `warnings.length`/`status`; (ii) sau PHO-01 (Nhánh A) câu "attributed to the wrong customer" của OBS-02 không còn là nguyên nhân khả dĩ — cân nhắc sửa chữ ở chung commit; (iii) hai cảnh báo trùng dữ liệu, cần quyết định có gộp không.
- **"Operator nhận cảnh báo":** `/health.warnings` là bề mặt đã có và được watchdog OPS-02 poll mỗi phút; kênh đẩy duy nhất hiện có là `ALERT_WEBHOOK_URL` của `viewHealthProbe` (NOT-05). Khuyến nghị `/health` (kéo), nhất quán với Phase 17; đẩy qua `ALERT_WEBHOOK_URL` là mở rộng cần người dùng duyệt.
- **Văn bản cảnh báo (hằng, không nội suy, không URL/tên/id):** phải tự nhận là suy luận và chỉ đường kiểm chứng. Gợi ý nội dung: "N job liên tiếp đã chốt không có link ảnh trong khi booth vẫn chụp bình thường. Đây là SUY LUẬN từ dữ liệu phía server, không phải trạng thái đọc được từ dslrBooth (không có API nào hỏi được); có thể là khách thật sự bỏ đi liên tiếp. Hãy mở `Settings → Sharing Status → Uploads` trên máy booth để xác nhận." Đường dẫn menu này lấy từ tài liệu hãng qua REFERENCE §3 [CITED: REFERENCE-dslrbooth-lumabooth-2026-10-02.md §3] và **chưa được đo** — MEA-03 cũng `CHƯA ĐO` (`13-MEASUREMENTS.md`, mục MEA-03), nên cảnh báo không thể nói "0 pending trông như thế nào"; nó chỉ trỏ tới màn hình. ROADMAP viết "PHO-06 dùng baseline của MEA-03": baseline đó chưa tồn tại, plan phải ghi PHO-06 không phụ thuộc nó để chạy được.
- **Tiền đề vận hành:** tín hiệu giả định auto-print TẮT (DEPLOYMENT §7d, "điều kiện vận hành bắt buộc" theo REFERENCE §2.3). Auto-print BẬT làm mọi job qua `printing` với `photo_url` NULL tạm thời; cửa sổ lắng ở trên là giảm nhẹ, không phải đảm bảo.

## Don't Hand-Roll

| Vấn đề | Đừng tự viết | Dùng | Vì sao |
|---|---|---|---|
| Nhận dạng kiểu ảnh | parser ảnh / thư viện mới | `sniffImageKind` (`uploadHandler.ts:106`) | 4 hằng số, một nguồn sự thật cho cả ghi và phục vụ |
| Phục vụ file ảnh | `express.static` hoặc route mới | `serveUploadedAsset(dir)` | chống CMS-05; Content-Type từ bytes; 404 đồng dạng |
| Quy tắc "cùng một composite" | so chuỗi đường dẫn thô | `compositeStem` | `_1x` vs `_2x` đã đo (07-EVIDENCE điểm 15) |
| Parse URL | regex tự viết | `new URL()` | đã là cách `isFetchableShareUrl` làm |
| Danh sách `.env` | tách chuỗi tại chỗ | `toCSV` (`config.ts:88`) | một cách cấu hình cho một ý tưởng |
| Sweep có giới hạn | vòng lặp không `LIMIT` | khuôn `getDueNotifications` + cờ `sweeping` | `LIMIT` trong SQL vô điều kiện |
| Idempotency "chỉ gán/giao một lần" | cờ ở tầng ứng dụng | predicate SQL (PROJECT.md Key Decisions) | một `WHERE` không bị xoá nhầm như một `if` |

## Common Pitfalls

### Pitfall 1: Coi comment mã hoặc fixture là số đo MEA-02
**What goes wrong:** `queueService.ts:1477-1486` (comment trên `onFileUpload`) nói: "dslrBooth does NOT send a `photoUrl` field. Its trigger carries positional parameters, measured against a real booth on 2026-08-12: param1 = local file path ... param4 = event name"; commit `1131153` ("Found by running a real dslrBooth session (2026-08-12), not by reading code") và `test/helpers/realSessionUploads.ts` ("captured verbatim from the booth PC's Agent log on 2026-08-12 — measured data") nói như nhau, với `param1: 'C:\\dslrBooth\\Test_event\\Prints\\20260812_131547_837_1x.jpg'` cho upload `print`. Ngược lại `07-EVIDENCE-dslrbooth-triggers.md:20-24` ghi `file_upload` chỉ `{param3: "print", param2: https://...}`, REFERENCE §4 viết "log đo thật của dự án **không** hiện `param1` cho `file_upload`", và 13-CONTEXT D-03 viết "bằng chứng hiện có đã nghiêng về 'không có `param1`'". Hai nhóm nguồn trong repo **mâu thuẫn**, cùng ngày 2026-08-12, có thể là hai phiên khác nhau (MQNE2885 vs phiên của 07-EVIDENCE).
**Why it happens:** log Agent in trọn params (`triggers/server.ts:66`), còn 07-EVIDENCE là bản chép tay có thể đã lược; hoặc ngược lại — không phân biệt được từ đây.
**How to avoid:** không dùng bên nào để chọn nhánh. Quy ước của `13-MEASUREMENTS.md` ("không được suy ra từ bằng chứng 2026-08 hay từ tài liệu vendor") là luật. Dùng fixture `REAL_SESSION_UPLOADS` chỉ như **hình dạng giả định** trong test Nhánh A, gắn nhãn đó. Nếu MEA-02 ra `i`, bình luận mã sai/đúng thì sửa theo số đo.
**Warning signs:** plan nào viết "param1 đã được xác nhận" mà không dẫn token MEA-02.

### Pitfall 2: Tin rằng PHO-02 sửa SC1
Xem §Nhánh B điểm 1. Test SC1 viết đúng kịch bản (B đã dispatch) sẽ **đỏ** ở Nhánh B — đó là phát hiện, không phải lỗi test.

### Pitfall 3: SC5 "hai job thì chưa" va OBS-02
Xem §PHO-06. Khẳng định theo chuỗi cảnh báo riêng, không theo `status`.

### Pitfall 4: Allow-list rỗng khiến mọi ảnh bị từ chối im lặng
Mặc định rỗng + từ chối = thảm hoạ ROADMAP cảnh báo. Fail-fast ở production; test pin khoá trong `vitest.config.ts`.

### Pitfall 5: Bản local không được xoá cùng hàng, hoặc bị commit vào git
`data/photos/` chưa ở `.gitignore`; route phục vụ theo tên file nên file mồ côi vẫn truy cập được. Xem mục 6 và PHO-03.

### Pitfall 6: Log lộ URL / chuỗi số
D-13: không URL ở `info`. Ngoài ra `mask()` biến dãy ≥7 chữ số trong tên file (stem timestamp `20260812_131547_837` có dãy 8 và 6 chữ số) thành `*` — dùng kỹ thuật `safeId()` (`uploadHandler.ts:144`) khi log tên file/stem. `resolveDirectImageUrl` hiện log **nguyên URL** ở `warn` (`imageUrlResolver.ts:119`, `:130`, `:136`, `:143`; ví dụ `Refusing to resolve a share URL this service will not fetch: ${shareUrl}`) — một lỗ D-13 có sẵn; PHO-03/04 gọi lại hàm này nhiều lần hơn nên khuếch đại nó; cân nhắc sửa chữ khi chạm cùng vùng.

### Pitfall 7: Hai nơi đọc `pending_print` không qua `getPendingPrint(jobId)`
`UAT-PENDING-v1.1.md:50` (hàng B-3) giao Phase 15 một việc cụ thể: "Phase 15 sở hữu ngữ nghĩa gán ảnh về muộn (PHO-01..06) và phải xác nhận lại lập luận này khi nó chạm cùng vùng mã" — lập luận retention-theo-cặp (STO-05) dựa vào việc mọi reader đi qua `getPendingPrint(jobId)`; comment `localStore.ts:743-745` ghi "Every reader reaches this table only through getPendingPrint(jobId) -- see its three call sites". Đọc theo stem của Nhánh A thêm một reader khoá theo thứ khác. Lập luận vẫn đứng được (retention xoá `pending_print` cùng `queue_job` trong một transaction nên bằng chứng biến mất theo job) nhưng plan phải **xác nhận lại rõ ràng và sửa comment đó**, ba call site nay ở `queueService.ts:481, 758, 1527` (số dòng trong hàng B-3 đã cũ).

### Pitfall 8: `sweep` đua với lần resolve đầu / hai chu kỳ chồng
Cờ `sweeping` + tập `inFlight` + cận trên tuổi tối thiểu.

### Pitfall 9: Node host khác `engines`
Host chạy Node v24.15.0; `package.json` `engines.node` là `20.x`. Hành vi `fetch`/`AbortSignal` đã kiểm trên 24 — kiểm lại trên 20 trước khi tin các chi tiết về luồng/redirect.

## Code Examples

Chỉ khung tối thiểu; mọi giá trị dưới đây đã xuất hiện trong trích nguyên văn ở trên.

### Khuôn danh sách `.env` (nguồn: `config.ts:88-92`, `:139`)
```typescript
// toCSV đã có; thêm một khoá cùng khuôn (tên khoá là gợi ý)
const photoHostAllowlist = toCSV('PHOTO_URL_ALLOWED_HOSTS', []);
// production: rỗng -> errors.push(...)  (tiền lệ config.ts:149-153)
```

### Khung dispatch Nhánh A (không phải mã cuối)
```typescript
// thay cho: if (jobId) this.onFileUpload(jobId, payload)   (queueService.ts:1189-1190)
const stem = compositeStem(String(payload.param1 ?? ''));      // hàm thuần được export
const owner = this.store.findPendingPrintJobIdsByStem(stem);   // SQL mới ở LocalStore; không lọc status
// 0 kết quả -> không định danh (walk-in nếu booth rảnh, ngược lại từ chối + log)
// 1 kết quả -> this.onFileUpload(owner[0], payload)  // jobId đóng dấu chỉ còn để log
// >1        -> từ chối + log, không đoán
```

### Khung PHO-03 trong `resolvePhotoImageUrl` (nguồn vị trí: `queueService.ts:1702-1711`)
```typescript
const direct = await this.resolveImageUrl(shareUrl);
if (!direct) return;
let finalUrl = direct;
try {
  finalUrl = await this.photoAssets.fetchAndStore(jobId, direct); // allow-list + sniff + trần + wx; trả '/photos/<tên>'
} catch (err) { /* "history fails alone": giữ finalUrl = direct, log warn không URL */ }
this.store.setEventPhotoImageUrl(jobId, finalUrl);
```

## State of the Art

| Cách cũ | Cách hiện tại | Khi nào | Tác động |
|---|---|---|---|
| Tham chiếu URL fotoshare, không tải bytes (D-10) | Bản sao local (PHO-03) | v1.1 | fotoshare bị hãng gọi "legacy" từ v8.1.10 (2026-04-03) [CITED: REFERENCE §7.4 mục 2] |
| `jobId` do Agent đóng dấu làm khoá gán ảnh | Khoá theo stem composite (Nhánh A) | v1.1 | Khớp kỷ luật `printing` D11-03 |
| Một lần resolve 4 s rồi bỏ | Sweep bị chặn cửa sổ | v1.1 | H8 |

**Deprecated/outdated:** các số dòng của audit/REFERENCE/UAT-PENDING B-3 (`queueService.ts:1322`, `:443,720,1358`); mô tả "biến thể IDLE" ở REFERENCE §4; câu "attributed to the wrong customer" của cảnh báo OBS-02 sau PHO-01.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Tên file CDN của `og:image` luôn mang stem của file dslrBooth đã upload (đo 22/22 trên một sự kiện, một layout, một ngày) | Open Question 2 | Kênh định danh B′ vô dụng nếu fotoshare đổi cách đặt tên |
| A2 | Xoá `activeJobId` trễ N giây kiểu compare-and-clear giữ được upload hợp lệ sau `session_end` (đo +0.5 s và ~+1 s) | §Nhánh B điểm 3 | N chọn sai: vẫn từ chối nhầm hoặc vẫn để dấu cũ |
| A3 | Trần dung lượng ≥ 5 MB đủ cho ảnh dslrBooth (đo 314 KB và 522164 bytes) | PHO-03 | Từ chối ảnh hợp lệ nếu layout/độ phân giải khác |
| A4 | Ngưỡng N=3 (REFERENCE H10 đề nghị) và cửa sổ lắng 300 s hợp lý | PHO-06 | Báo động giả hoặc bỏ sót |
| A5 | Retention-theo-cặp vẫn đảm bảo reader theo stem không thấy bằng chứng mồ côi | Pitfall 7 | Ảnh muộn rơi nhầm nhánh D-04/D-11 |
| A6 | `fetch` `redirect:'manual'` + huỷ luồng hành xử giống trên Node 20.x như đã kiểm trên 24.15 | PHO-03 | Hở SSRF-qua-redirect trên runtime thật |
| A7 | Auto-print TẮT là điều kiện vận hành thật tại booth hôm nay | PHO-06 | Báo động giả hàng loạt |

## Open Questions

1. **MEA-02 là token nào?**
   - Biết: `CHƯA ĐO`; cần chuyến booth (UAT A-4); repo có nguồn mâu thuẫn (Pitfall 1).
   - Chưa rõ: cả `param1` lẫn layout/phiên bản.
   - Khuyến nghị: planner xếp PHO-03/04/05/06 trước, đặt PHO-01/02 sau một gate đọc token; nếu chưa có token thì plan PHO-01/02 là có điều kiện, không phải bản mặc định.

2. **Nhánh B (và `iv`/`v`) có cần một kênh định danh khác để SC1 đạt được không?**
   - Biết: PHO-02 không đóng dòng 4. Dữ liệu cho thấy stem của URL `og:image` trùng stem composite 22/22 (A1) — tức một kênh định danh không cần `param1` có thể tồn tại: sau khi resolve share page, so stem của `og:image` với `pending_print.composite_path` của slot đang nhận.
   - Chưa rõ: nó **không nằm trong ROADMAP**, buộc resolve (mạng, ≤4 s) trước hoặc song song với finalize (grace 20 s nên khả thi nhưng đổi hình dạng "không chặn đường sự kiện"), và dựa trên cách fotoshare đặt tên (A1).
   - Khuyến nghị: không đưa vào plan nếu chưa được người dùng duyệt; chỉ ghi lại như phương án để người dùng chọn giữa "thu hẹp SC1 ở Nhánh B và ghi phần dư" và "thêm kênh B′".

3. **Upload không khớp slot nào ở Nhánh A: walk-in, từ chối, hay quay về `jobId` đóng dấu?** (xem §Nhánh A). Khuyến nghị: booth rảnh → walk-in (giữ Phase 12); booth bận → từ chối + log; không bao giờ quay về dấu cũ.

4. **H7: xoá bản local theo sự kiện — có, như khuyến nghị ở mục 6?** Quyết định của người dùng, ROADMAP giao cho plan. Kèm: có backfill 23 ảnh hiện có không.

5. **Gộp hay giữ riêng cảnh báo OBS-02 và PHO-06?** (xem §PHO-06).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | mọi thứ | ✓ | v24.15.0 (`engines` ghi 20.x) | — |
| `vitest` | test | ✓ | 2.1.9 (42 test pass trên 4 file ở phiên này) | — |
| `better-sqlite3` (qua node) | đo DB | ✓ | trong `node_modules` | thay cho CLI `sqlite3` |
| CLI `sqlite3` | đo DB | ✗ | — | `better-sqlite3` readonly trên bản copy |
| Máy booth / dslrBooth / máy ảnh / Agent đang chạy | MEA-02, UAT A-4 | ✗ (host Linux) | — | **Không có** — chặn PHO-01/02 ở gate |
| Mạng ra `fotoshare.co` | thử tải thật | không kiểm | — | `test/helpers/loopbackOnlyFetch.ts` |
| Đĩa | `data/photos` | ✓ | 21 GB trống / 96 GB | — |

**Missing dependencies with no fallback:** quan sát MEA-02 (cần người đứng tại booth).
**Missing dependencies with fallback:** CLI `sqlite3`.

## Validation Architecture

(`workflow.nyquist_validation` không có trong `.planning/config.json` → bật.)

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^2.1.4 (đã chạy: 2.1.9) |
| Config file | `mirror-request/vitest.config.ts` (pin env; `globalSetup: ['./test/global-teardown.ts']`) |
| Quick run command | `cd /opt/mirror_request_dslrobooth/mirror-request && npx vitest run test/queue-file-upload-print.test.ts test/queue-walkin-photo.test.ts` |
| Full suite command | `cd /opt/mirror_request_dslrobooth/mirror-request && npx vitest run` |

### Phase Requirements → Test Map
| Req ID | Hành vi | Loại | Lệnh | File tồn tại? |
|--------|---------|------|------|---------------|
| PHO-01 (A) | upload của A (stem khớp slot A) không bao giờ vào slot B; `getPendingPrint('B').photoUrl` undefined; `sendPhotoLink` không nhận URL của A | unit/integration (LocalStore thật) | `npx vitest run test/queue-photo-attribution.test.ts` | ❌ Wave 0 |
| PHO-01 (A) | upload retake bị loại không ghi đè ảnh được giữ | unit | cùng file | ❌ Wave 0 |
| PHO-02 (B) | Agent xoá nhãn khi `session_end` (+ compare-and-clear nếu chọn trễ) | unit (agent) | `cd ../dslrbooth-agent && npx vitest run test/<mới>` | ❌ Wave 0 |
| PHO-02 (B) | server từ chối upload không định danh + 1 dòng log; **đồng thời** test ghi lại rằng kịch bản B-đã-dispatch vẫn bị gán sai (phần dư có chủ ý) | unit | `npx vitest run test/queue-unattributed-upload.test.ts` | ❌ Wave 0 |
| PHO-03 | sau lượt chụp có file; `image_url` = route local; route sniff + 404 đồng dạng; không `express.static` (gate tĩnh) | integration (supertest + loopback fetch) | `npx vitest run test/photo-asset-store.test.ts test/photo-asset-route.test.ts` | ❌ Wave 0 |
| PHO-03 | lỗi ghi file không chặn `event_photo` và `sendNotification` | unit | cùng file | ❌ Wave 0 |
| PHO-03 | xoá một / xoá cả sự kiện / xoá sự kiện đều xoá file | integration | `npx vitest run test/photo-asset-delete.test.ts` | ❌ Wave 0 |
| PHO-04 | NULL do timeout → được điền trong một chu kỳ; dòng 3 ngày không bị chọn; `LIMIT` cắt | unit (LocalStore thật + đồng hồ giả) | `npx vitest run test/photo-image-sweeper.test.ts` | ❌ Wave 0 |
| PHO-05 | host ngoài danh sách / URL hỏng → không persist, không gửi, 1 dòng log lý do, không URL trong log; đổi `.env` đổi kết quả; gate tĩnh không có `fotoshare.co` | unit + gate | `npx vitest run test/photo-url-policy.test.ts` | ❌ Wave 0 |
| PHO-06 | 3 dòng liên tiếp → đúng một cảnh báo PHO-06; 2 dòng → chưa (theo chuỗi riêng); cửa sổ fail-closed; chuỗi tự nhận là suy luận | unit | `npx vitest run test/health-photo-streak.test.ts` | ❌ Wave 0 |

### Sampling Rate
- **Per task commit:** lệnh quick run của file test vừa động tới.
- **Per wave merge:** `npx vitest run` (full) + `npm run typecheck`.
- **Phase gate:** full suite xanh trước `/gsd-verify-work`; PHO-01/02 còn cần UAT booth (A-4) — ghi `human_needed` đúng như Phase 18 đã làm.

### Wave 0 Gaps
- [ ] các file test ở trên (tất cả chưa tồn tại)
- [ ] fixture `file_upload` có `param1` cho test Nhánh A (dùng `REAL_SESSION_UPLOADS` nhưng gắn nhãn "hình dạng giả định")
- [ ] pin khoá `.env` mới trong `vitest.config.ts`
- Không cần cài framework.

## Security Domain

(`security_enforcement` không có trong config → bật.)

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | không (route ảnh theo mạng như `/uploads`; cổng IP) | — |
| V4 Access Control | có | Cổng IP `DISPLAY ∪ CMS` cho `/photos/:filename`; ảnh khách là dữ liệu cá nhân |
| V5 Input Validation | có | `new URL()` + allow-list host; `sniffImageKind`; kiểm ký tự `jobId` trước khi làm tên file |
| V12 Files and Resources | có | trần dung lượng, ghi `wx`/tạm+rename, thư mục ngoài cây mã, không `express.static`, đuôi file từ bytes |
| V7 Logging | có | không URL/tên/email/SĐT trong log; D-13 |
| V10 Malicious Code / SSRF | có | `isFetchableShareUrl` + allow-list + `redirect:'manual'` cho URL ảnh |

### Known Threat Patterns
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Ảnh của người này gửi cho người khác (C4′) | Information disclosure | Gán theo stem composite (A) / giảm thiểu hạn chế (B) |
| `photoUrl` rác/độc hại được email cho khách | Tampering | Parse + allow-list (PHO-05) |
| SSRF qua `og:image` trỏ nội bộ / redirect | Tampering / Info disclosure | allow-list + `isFetchableShareUrl` + kiểm từng bước nhảy |
| Path traversal qua `jobId` làm tên file | Tampering | regex ký tự + `path.basename` + kiểm `dirname === root` (khuôn có sẵn) |
| SVG/HTML phục vụ như tài liệu | Tampering | sniff 4 kiểu, Content-Type cứng, `nosniff` |
| File ảnh còn lại sau khi operator đã "xoá" | Information disclosure | xoá file cùng hàng (mục 6) |
| Ảnh khách vào git | Information disclosure | `data/photos/` trong `.gitignore` |
| Trigger giả vào Agent (không xác thực) | Spoofing | đã đóng một phần bởi AGT-12 (bind `127.0.0.1`, `triggers/server.ts`) — không thuộc Phase 15 |

## Sources

### Primary (HIGH — đã mở file ở phiên này)
- `.planning/ROADMAP.md` (Phase 15, dòng 992+), `.planning/REQUIREMENTS.md` (PHO-01..06, MEA-02, Traceability), `.planning/PROJECT.md`
- `.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §2, §3, §4 (C4′, H10), §6, §7.4
- `.planning/AUDIT-2026-10-02-architecture.md` H7, H8, H9, M9
- `.planning/phases/13-operator-gate/13-MEASUREMENTS.md`, `13-CONTEXT.md` D-01..D-04, `13-03-PLAN.md`, `13-04-PLAN.md`
- `.planning/UAT-PENDING-v1.1.md` (A-4, B-3); `.planning/milestones/v1.0-phases/07-*/07-EVIDENCE-dslrbooth-triggers.md`, `07-CONTEXT.md` D-04/D-13, `08-*/08-CONTEXT.md` D-10/D-11, `12-*/12-02-PLAN.md`, `12-VERIFICATION.md`
- `dslrbooth-agent/src/agent.ts`, `commands.ts`, `triggers/server.ts`
- `mirror-request/src/queue/queueService.ts`, `state/localStore.ts`, `display/imageUrlResolver.ts`, `notifications/{resolveImageUrl,notificationService}.ts`, `cms/{uploadHandler,cmsPhotoRoutes,cmsPhotoPages}.ts`, `app.ts`, `config.ts`, `ops/healthRoute.ts`, `index.ts`, `agent/{agentServer,agentConfigContract}.ts`
- `mirror-request/test/{queue-file-upload-print,queue-walkin-photo}.test.ts`, `test/helpers/realSessionUploads.ts`, `vitest.config.ts`, `.gitignore`
- Bản copy DB (readonly, scratchpad) — các script đo là `measure*.cjs` trong scratchpad của phiên, không nằm trong repo

### Secondary (MEDIUM)
- git `1131153` (message) cho chi phí build lại exe booth và nguồn gốc mô tả `param1`.

### Tertiary (LOW)
- Không có tìm kiếm web nào được dùng; không có nguồn bên ngoài repo.

## Metadata

**Confidence breakdown:**
- Stack: HIGH — không gói mới; mọi thành phần đã mở và đọc.
- Architecture / bản đồ mã: HIGH — số dòng đo ở HEAD.
- Số đo dữ liệu: HIGH cho bản copy này (khớp ROADMAP trừ chi tiết composite); không đại diện cho sự kiện khác.
- Nhánh A/B: HIGH về cơ chế mã, **không có** về dữ kiện MEA-02.
- Pitfalls: HIGH (rút từ mã) / MEDIUM (A2, A4, A7).

**Research date:** 2026-10-12
**Valid until:** đến khi `queueService.ts`/`localStore.ts` đổi (số dòng) hoặc MEA-02 được đo — cái nào đến trước.

