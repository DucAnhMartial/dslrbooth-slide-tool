# Phase 15: Photo Pipeline Integrity - Context

**Gathered:** 2026-10-13
**Status:** Ready for planning

<domain>
## Phase Boundary

Ảnh của một khách chỉ đến đúng khách đó — hoặc không đến ai, và không bao giờ
đến người khác — và bytes của ảnh nằm trên đĩa của mình thay vì chỉ là một URL
của bên thứ ba.

Sáu REQ: `PHO-01`..`PHO-06`. Nguồn: `.planning/ROADMAP.md` § Phase 15; audit
C4′, H7, H8, M9, H10.

**Không thuộc phase này:** đổi nhà cung cấp sharing (PROJECT.md Out of Scope —
v1.1 chỉ giảm phụ thuộc bằng PHO-03); sửa `isFetchableShareUrl()` hay
`extractDirectImageUrl()` (ROADMAP cấm — chúng là đường rời nhà cung cấp sau
này); một bề mặt CMS mới để duyệt ảnh không định danh (đã cân nhắc và loại ở
D-03).

</domain>

<decisions>
## Implementation Decisions

**Bốn quyết định dưới đây là lựa chọn của người dùng, đã chốt trong phiên
discuss 2026-10-13.** Chúng khác với `14-CONTEXT.md`/`17-CONTEXT.md`/`18-CONTEXT.md`,
nơi mọi D-xx là Claude's discretion vì người dùng chưa thảo luận các phase đó.
Phần `### Claude's Discretion` ở cuối mới là phần chưa được duyệt.

### Hình dạng phase quanh cổng MEA-02

- **D-01 — Chia wave trong cùng phase, không tách thành 15a/15b.** `PHO-03`,
  `PHO-04`, `PHO-05`, `PHO-06` không đọc số đo nào (ROADMAP: *"PHO-03, PHO-04,
  PHO-05 không đọc số đo nào"*) — chúng thành các wave chạy ngay. `PHO-01`/`PHO-02`
  thành một wave cuối `autonomous: false`, có gate đọc token `MEA-02` từ
  `.planning/phases/13-operator-gate/13-MEASUREMENTS.md`. Một phase, một
  `15-VERIFICATION.md`, nửa booth ghi `human_needed` — đúng tiền lệ
  `18-CONTEXT.md` D-01 đã dùng cho Phase 18.
  — **Reversibility:** reversible — chỉ là cách nhóm plan; đổi lại không chạm mã.

- **D-02 — Viết CẢ plan Nhánh A và plan Nhánh B ngay bây giờ.** Gate đọc token
  `MEA-02` chọn nhánh lúc execute, không lúc plan. Người dùng chọn trả giá viết
  thừa một nhánh để không phải replan sau chuyến booth.
  **Hệ quả bắt buộc:** plan Nhánh B phải chốt trước xung đột walk-in (D-03) và
  cách vô hiệu hoá nhãn (D-04) — hai thứ research cố ý để treo vì "có thể không
  bao giờ cần tới". Giờ chúng cần.
  **Lưu ý cho planner:** `PROJECT.md` Key Decisions đã khoá Nhánh A
  (*"Gán upload ảnh theo `compositeStem(param1)`, không theo jobId Agent đóng
  dấu"*). Nhánh B là đường dự phòng, không phải lựa chọn ngang hàng; verification
  phải nói rõ nó yếu hơn hẳn.
  — **Reversibility:** reversible — bỏ một plan chưa execute không tốn gì.

### Nhánh B — hai quyết định bị D-02 ép phải chốt

- **D-03 — Nhánh B BỎ walk-in: upload không định danh được bị từ chối kèm một
  dòng log.** Không ghi `event_photo`, không lên tường.
  **Đây là đảo một quyết định Phase 12 đã được người dùng duyệt**, và cái giá đã
  được đo: sự kiện 2026-08-21 có **38/71 composite thật** không gắn được job nào
  [`.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-CONTEXT.md:88-96`].
  Người dùng chọn như vậy sau khi được cho biết sự thật đọc ở mã:
  `recordWalkInPhoto` (`mirror-request/src/queue/queueService.ts:1589-1605`) chỉ
  ghi `event_photo` và gọi `resolvePhotoImageUrl` — **nó không gọi
  `sendNotification`**, nên "giữ walk-in" không bao giờ là gửi nhầm cho một khách
  có tên; nó là ảnh của A hiện trên tường cho cả phòng dưới tên
  `Khách vãng lai` — đúng câu ROADMAP SC1 cấm.
  Phương án thứ ba (ghi với cờ `unattributed`, operator duyệt sau trong CMS) đã
  được nêu kèm cảnh báo scope creep và **bị loại**.
  — **Reversibility:** one-way — một upload bị từ chối không có đường khôi phục:
  không có hàng nào, không có bytes nào, dslrBooth không gửi lại. Mỗi sự kiện
  chạy với luật này mất vĩnh viễn những composite không gắn được job, ở tỉ lệ đã
  đo là 38/71. Khôi phục walk-in sau đó chỉ cứu được các sự kiện về sau.
  `gsd-planner` phải đặt `checkpoint:decision` trước task thực thi điều này.

- **D-04 — Nhánh B vô hiệu hoá nhãn cũ ở CẢ HAI lớp.**
  1. **Agent** (`dslrbooth-agent/src/agent.ts`, quanh `:211`): đặt hẹn N giây sau
     `session_end` rồi xoá `activeJobId` theo kiểu **compare-and-clear** — chỉ xoá
     nếu nhãn vẫn bằng id đã ghi lúc `session_end`, để không xoá nhãn của khách B
     vừa được dispatch qua `dslrbooth-agent/src/commands.ts:107`
     (`deps.setActiveJobId(jobId)`).
  2. **Server**: từ chối một `file_upload` mang `jobId` của một phiên đã
     `session_end` quá N giây.
  **Ràng buộc:** hai ngưỡng N phải đọc từ **một** nguồn cấu hình, không được lệch
  nhau. Lệch nhau tạo một cửa sổ mà một lớp nhận còn lớp kia từ chối.
  **Lý do có lớp server:** nếu một máy booth chưa kịp cài exe mới thì server vẫn
  chặn. Commit `1131153` ghi *"a server fix needs no rebuild+redeploy of the 43MB
  booth binary"* — lớp server là lớp triển khai được ngay.
  **N chưa có số đo.** Dữ liệu duy nhất đang có: upload `print` hợp lệ đã được đo
  tới **sau** `session_end` **0,5 giây**
  [`.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md:208`,
  điểm 14] và **~1 giây** (job `BZWCWFN6`, comment trong `sessionEnded()`,
  `mirror-request/src/queue/queueService.ts:465-467`). Planner chọn mặc định và
  **ghi rõ nó là suy luận từ hai điểm đo, không phải một phép đo của N**; N phải
  là khoá `.env` chỉnh được mà không cần tới booth.
  — **Reversibility:** costly — nửa Agent phải build lại exe 43MB
  (`pkg dist/index.js --targets node18-win-x64`) và cài lại tại máy booth để gỡ;
  hai ngưỡng nằm ở hai repo và phải gỡ đồng thời để không mở lại cửa sổ lệch.

### Claude's Discretion

**Ba vùng này người dùng CHỦ ĐỘNG chọn không bàn** và giao cho planner. Chúng
**không phải** lựa chọn đã chốt của người dùng — nếu một quyết định sai thì đổi
nó, đừng bảo vệ nó vì nó đã được viết ra (cùng khuôn `14-CONTEXT.md`).

1. **Upload không khớp slot nào ở Nhánh A.** Ba nhánh con, research ở
   `15-RESEARCH.md` § Nhánh A: (a) booth rảnh → vẫn thành `WALKIN-*`, giữ Phase 12;
   (b) booth đang gắn khách → từ chối + log; (c) `param1` vắng hẳn → từ chối, hay
   quay về `jobId` đóng dấu. **Quay về dấu đóng là mở lại C4′** — research khuyến
   nghị từ chối + log và để verification nêu rõ. Chú ý D-03 chỉ ràng buộc Nhánh B;
   Nhánh A vẫn có stem để phân biệt walk-in thật với ảnh muộn, nên giữ walk-in ở
   Nhánh A không mâu thuẫn với D-03.
2. **Vòng đời bản local (PHO-03).** Xoá file khi operator xoá hàng
   (`deleteEventPhotos`, audit H7 đề nghị có); backfill 23 ảnh cũ nằm ngoài cửa sổ
   sweep; và khi tải bytes lỗi thì `image_url` = URL CDN — lúc đó predicate sweep
   `PHO-04` phải mở rộng từ `image_url IS NULL` thành "NULL **hoặc** không bắt đầu
   bằng tiền tố route local", nếu không dòng đó không bao giờ được thử lại.
3. **Cảnh báo PHO-06 vs OBS-02.** `mirror-request/src/ops/healthRoute.ts:295-300`
   (Phase 17) đã cảnh báo trên cùng dữ liệu ngay từ job đầu tiên, nên SC5
   *"hai job thì chưa"* **không thể đúng ở mức `/health.warnings`** — test phải
   khẳng định theo chuỗi cảnh báo riêng của PHO-06. Và câu
   *"the signature of an upload that arrived late and was attributed to the wrong
   customer"* của OBS-02 **hết đúng sau PHO-01 Nhánh A** — cân nhắc sửa chữ ở
   cùng commit.

**Một câu research cố ý để treo, nay bị D-02 mở lại và CHƯA ĐƯỢC DUYỆT:**
kênh định danh **B′** cho Nhánh B — resolve share page rồi so stem của `og:image`
với `pending_print.composite_path` (đo được **22/22** trùng, `15-RESEARCH.md`
§ Open Questions 2). Nó **không nằm trong ROADMAP**, buộc gọi mạng (≤4 s) trước
hoặc song song finalize, và dựa vào cách fotoshare đặt tên file.
`15-RESEARCH.md` ghi: *"không đưa vào plan nếu chưa được người dùng duyệt"*.
**Planner KHÔNG được đưa B′ vào plan.** Nếu không có B′ thì Nhánh B không đóng
được vế headline của SC1 — ghi phần dư đó trong `15-VERIFICATION.md`, đừng tự
thêm cơ chế để lấp.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Phạm vi và yêu cầu của phase
- `.planning/ROADMAP.md` § Phase 15 — goal, hai nhánh theo MEA-02, năm Success Criteria, ba ghi chú cho plan
- `.planning/REQUIREMENTS.md` — `PHO-01`..`PHO-06` (dòng 173-178), `MEA-02` (dòng 149)
- `.planning/phases/15-photo-pipeline-integrity/15-RESEARCH.md` — bản đồ file:line đo ở HEAD, chi phí hai nhánh, Validation Architecture, Security Domain, 9 Pitfall

### Nguồn phát hiện
- `.planning/AUDIT-2026-10-02-architecture.md` §7 — H7 (dòng 431: bytes ảnh ở fotoshare.co), H8 (resolve một lần rồi bỏ), M9 (`photoUrl` chỉ kiểm "không rỗng"); §4 C4′; §8.7
- `.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §3 (H10, menu `Settings → Sharing Status → Uploads`), §4 (C4′, "cần một index hoặc một cột stem"), §6.2 (`param1`/`param3` của `file_upload`), §7.4 (fotoshare "legacy" từ v8.1.10)

### Quyết định bị phase này thay thế hoặc đảo — phải đọc trước khi viết plan
- `.planning/PROJECT.md` § Key Decisions — khoá Nhánh A; § Out of Scope — không rời fotoshare.co
- `.planning/milestones/v1.0-phases/08-cms-event-display/08-CONTEXT.md:97-105` — **D-10** (*"no second copy of real guests' photographs to secure"*) bị `PHO-03` phủ định **có chủ ý**, đã được duyệt ở cấp milestone qua audit H7 + `PROJECT.md` target feature + ROADMAP SC2. **D-11** (không xoá tự động theo thời gian) **giữ nguyên luật**, nhưng mất lý lẽ của nó (*"since only URLs are stored the table does not grow expensively"*). Plan phải ghi cả hai điều này, và sửa hai comment đang nói ngược: đầu `mirror-request/src/display/imageUrlResolver.ts` và `mirror-request/src/state/localStore.ts:840-852`
- `.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-CONTEXT.md:88-96` — walk-in Phase 12 và số đo 38/71, bị **D-03** đảo ở Nhánh B

### Số đo và bằng chứng thời điểm
- `.planning/phases/13-operator-gate/13-MEASUREMENTS.md` — `MEA-02` (cổng của D-01/D-02) và `MEA-03`, cả hai `CHƯA ĐO`
- `.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md` — điểm 10 (auto-print), 14 (upload sau `session_end` 0,5 s), 15 (`_1x` vs `_2x`), dòng 208
- `.planning/milestones/v1.0-phases/12-event-resilience/12-VERIFICATION.md` — ba gap Phase 12

### Chuẩn làm việc mang theo
- `.planning/phases/18-agent-transport/18-CONTEXT.md` — **D-01** (khuôn chia nửa mà D-01 ở đây dùng lại), **D-05** (chuẩn bằng chứng v1.1 là **mutation**: phá-đỏ-khôi phục-`cmp`; gate quá rộng thì thu hẹp gate, đừng uốn mã)
- `mirror-request/CLAUDE.md` — ba hard rule, gồm *"Agent is a dumb relay only"* (D-04 lớp Agent chỉ xoá một nhãn, không thêm logic nghiệp vụ nào)

### Cảnh báo về nguồn
- `.planning/codebase/*.md` **đã lỗi** (map 2026-08-10). `INTEGRATIONS.md:30` ghi *"Agent WS uses a query-string token"* — Phase 3 đã xoá đường đó. `STACK.md:30` ghi `npm start` chạy `server.js` — Phase 19 đã ngưng `web-slide`. Dùng `15-RESEARCH.md` làm nguồn; nó đo ở HEAD.
- `mirror-request/test/helpers/realSessionUploads.ts` có `param1` cho cả năm upload, **nhưng chính nó là nguồn tranh cãi của MEA-02** (`15-RESEARCH.md` Pitfall 1). Nó **không** là số đo — không được dùng để kết luận Nhánh A.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `compositeStem()` — `mirror-request/src/queue/queueService.ts:675`, hiện `private`. Nhánh A phải export nó. `_1x` vs `_2x` đã đo (07-EVIDENCE điểm 15); đừng so chuỗi đường dẫn thô.
- `serveUploadedAsset(dir)` — khuôn phục vụ file của PHO-03: sniff magic bytes, Content-Type từ bytes, 404 đồng dạng, **không** `express.static`.
- `sniffImageKind` — `mirror-request/src/cms/uploadHandler.ts:106` (đã export). 4 kiểu, một nguồn sự thật cho cả ghi và phục vụ. `EXTENSION_FOR_KIND` ở `:64` **chưa export**.
- `toCSV` — `mirror-request/src/config.ts:88`, khuôn khoá `.env` dạng danh sách cho allow-list PHO-05.
- `getDueNotifications` + cờ `sweeping` — khuôn sweep có `LIMIT` vô điều kiện trong SQL cho PHO-04.
- `test/helpers/loopbackOnlyFetch.ts` — để test PHO-03/05 không chạm mạng thật.
- `CMS_UPLOAD_DIR` (`config.ts:175`) — khuôn khoá thư mục cho `PHOTO_STORE_DIR`.

### Established Patterns
- **Idempotency sống trong predicate SQL, không trong `if`** (PROJECT.md Key Decisions) — luật khớp stem của Nhánh A phải theo đó: 0 dòng → không định danh; 1 dòng → gán; >1 dòng → từ chối + log, **không đoán**.
- **"History fails alone"** — `recordPhotoHistory()` (`queueService.ts`) bọc `try/catch` riêng để một lỗi ghi không kéo theo `sendNotification`. PHO-03 ghi file local phải theo đúng kỷ luật đó, và ghi **sau** khi dòng `event_photo` đã an toàn.
- **Không lọc theo `status` khi tra cứu slot** — cảnh báo ở `localStore.ts:2060-2065`: lọc `expired`/`resolved` làm ảnh muộn hợp lệ bị coi là "không có phiên nào chờ".
- **Không PII trong log** (D-13). `mask()` chỉ che dãy ≥7 chữ số — **nó không che URL**. Dòng log từ chối của PHO-05 ghi lý do + hostname, không ghi URL.
- **Cửa sổ fail-closed cho mọi tín hiệu health** — khuôn `src/ops/healthRoute.ts:263-281`, header `localStore.ts:1745-1766`.

### Integration Points
- `onFileUpload` (`queueService.ts:1512`) và `recordWalkInUpload` (`:1582`, gọi ở `:1192`) — cả hai đều phải đi qua hàm allow-list của PHO-05.
- `resolvePhotoImageUrl` (`queueService.ts:1702-1711`) — nơi PHO-03 chen vào tải bytes; cũng là hàm sweep PHO-04 phải dùng chung để hai đường không lệch.
- `src/ops/healthRoute.ts:295-300` — OBS-02 đã chiếm chỗ của PHO-06 trên cùng dữ liệu.
- `dslrbooth-agent/src/agent.ts:211-213` (`session_end` hiện chỉ gọi `updateDisplay`) và `commands.ts:107` — hai điểm D-04 lớp Agent chạm vào.
- `mirror-request/.gitignore` hiện **chỉ có** `data/uploads/` — thêm `data/photos/` **trong cùng commit** tạo thư mục. Ảnh khách là dữ liệu cá nhân.

### Mặt tấn công mới mà PHO-03 mở ra
Hôm nay server chỉ fetch *trang* share (≤256 KB, `MAX_BODY_BYTES`,
`imageUrlResolver.ts:34`). PHO-03 fetch URL `og:image` **do trang bên thứ ba
quyết định** — đó là SSRF. Bắt buộc theo `15-RESEARCH.md` § PHO-03: allow-list
host áp cho **URL ảnh** (host CDN khác host trang — khớp theo "trùng **hoặc** là
tên miền con"); `redirect: 'manual'` + kiểm từng bước nhảy; trần dung lượng đo
theo luồng; `sniffImageKind` trên 12 byte đầu **trước khi ghi**; ghi `wx` hoặc
tạm+`rename`.

</code_context>

<specifics>
## Specific Ideas

- Khuôn chia nửa của Phase 18 là mẫu người dùng chỉ đích danh: một phase, một
  VERIFICATION, nửa booth `human_needed`. Đừng phát minh hình dạng khác.
- Người dùng chấp nhận viết thừa một nhánh (D-02) để tránh một lần replan. Hệ quả
  là plan Nhánh B phải **đầy đủ và chạy được**, không phải một khung.
- Người dùng chọn lớp phòng thủ kép (D-04) sau khi được cho biết lớp server
  triển khai được mà không cần tới booth. Ưu tiên đó — "sửa được mà không cần
  người đứng ở booth" — nên được giữ ở mọi chỗ khác trong phase.

</specifics>

<deferred>
## Deferred Ideas

- **Kênh định danh B′** (so stem `og:image` với `composite_path`, 22/22 trùng) —
  không nằm trong ROADMAP, chưa được người dùng duyệt. **Không đưa vào plan.**
  Nếu Nhánh B trúng và phần dư SC1 trở nên không chấp nhận được, đây là việc của
  một phase sau.
- **Bề mặt CMS duyệt ảnh `unattributed`** — đã nêu ở D-03 và bị loại vì là một
  khả năng mới, không phải cách cài đặt một khả năng đã có.
- **Sao lưu `data/photos` ra đĩa/host khác** — `scripts/backupDatabase.ts` chỉ
  sao lưu SQLite. Bản local nằm cùng đĩa với DB, nên PHO-03 chống "fotoshare
  chết" nhưng **không** chống "đĩa chết". Nêu trong runbook; không mở rộng phạm
  vi phase này.
- **Đổi nhà cung cấp sharing** — `PROJECT.md` Out of Scope.

</deferred>

---

*Phase: 15-photo-pipeline-integrity*
*Context gathered: 2026-10-13*
