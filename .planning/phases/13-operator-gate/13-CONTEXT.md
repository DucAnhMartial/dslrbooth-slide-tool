# Phase 13: Operator Gate - Context

**Gathered:** 2026-10-02
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 13 giao **sáu số đo có ghi chép từ máy booth thật** (MEA-01..06) và đưa
máy chủ về trạng thái **"reboot không làm mất service, người lạ không đọc được
secret"** (OPS-01..03).

Đây là một phase **vận hành**, không phải phase mã nguồn. Ngoài
`ecosystem.config.js` (OPS-02) và một listener đo tạm bị xoá lại ở cuối
(MEA-02), phase này **không thay đổi dòng logic nghiệp vụ nào** trong
`mirror-request/src/` hay `dslrbooth-agent/src/`.

Phase này là **cổng chặn** cho Phase 15, 16 và 19: PHO-01 ← MEA-02,
BTH-05 ← MEA-01, BTH-06 ← MEA-04, AGT-12 ← MEA-06, DOC-01 ← MEA-01.

**Không thuộc phase này:** sửa bất cứ thứ gì mà số đo chỉ ra. Phase 13 chỉ
*đo* và *quyết định nhánh*; việc sửa nằm ở Phase 15-19.

</domain>

<decisions>
## Implementation Decisions

> **Toàn bộ mục này là Claude's discretion.** Người dùng chọn "không cần thảo
> luận, cứ theo rcm của bạn" (2026-10-02). Mọi quyết định dưới đây là đề xuất
> của Claude kèm lý do, **không phải** lựa chọn người dùng đã cân nhắc từng mục
> — nếu một quyết định sai thì đổi nó, đừng coi nó là ràng buộc đã khoá.

### Đo `file_upload.param1` (MEA-02) — quyết định nặng nhất của phase

- **D-01:** Đo bằng **HAI đường trong CÙNG một lượt chụp**: (a) một listener
  thô tạm thời đặt làm URL Triggers của dslrBooth, ghi **nguyên văn
  `req.url`** (chưa parse) vào file; và (b) log của Agent bình thường
  (`Trigger received: ...`, `triggers/server.ts:66`, đã in trọn params ở mức
  `info`).
  **Lý do hai đường, không phải một:** trigger server của Agent lọc
  `if (key !== 'event_type' && typeof value === 'string')`. Một `param1` lặp
  sẽ bị Express đọc thành array và **bị bỏ âm thầm**. Nên đọc log Agent một
  mình **không phân biệt được** "dslrBooth không gửi `param1`" với "Agent đã
  bỏ `param1`" — hai kết luận dẫn tới hai Phase 15 khác nhau. Listener thô
  loại bỏ đúng cái mơ hồ đó.
  — **Reversibility:** reversible — listener là một file dùng một lần, và việc
  trả URL Triggers về Agent phải là một **task riêng có kiểm chứng**, không
  phải một dòng ghi chú.
- **D-02:** Lượt chụp đo đó phải dump **cả 10 loại trigger**, không chỉ
  `file_upload`. Một chuyến ra booth thì đo hết: nó đồng thời xác nhận
  `param4 = album_name` có tới không, và vị trí param của composite trên
  **đúng layout đang dùng** (bằng chứng cũ chỉ phủ layout 1 kiểu và 4 kiểu).
- **D-03:** Giả thuyết đi vào phase, phải được xác nhận hoặc bác bỏ bằng số
  đo, **không được giả định đúng:** bằng chứng hiện có đã nghiêng về *"không
  có `param1`"*. Trong cả hai lần đo (2026-08-12 và 2026-08-18 — lần sau là
  "log Agent chưa lọc"), `processing_start` hiện `param1..param5` và
  `printing` hiện `param1..param3`, nhưng `file_upload` **chỉ** hiện `param2`
  và `param3`. Operator không cắt params ở chỗ khác. Nếu số đo xác nhận, PHO-01
  không làm được như đã viết và Phase 15 đi **nhánh B (PHO-02)**.
- **D-04:** Kết quả MEA-02 phải phân biệt ba trường hợp, không phải hai:
  (i) raw có `param1`, log Agent cũng có → PHO-01 làm nguyên văn;
  (ii) raw **có** `param1` nhưng log Agent **không** → lỗi nằm ở bộ lọc của
  Agent, PHO-01 vẫn khả thi sau một sửa nhỏ phía Agent (ghi vào Phase 15 như
  một tiền đề, và nó là tin tốt);
  (iii) raw **không** có `param1` → dslrBooth không gửi, PHO-01 chết, PHO-02
  là đường duy nhất.

### Chứng minh OPS-01 mà không kích hoạt 136 job (ràng buộc thứ tự của ROADMAP)

- **D-05:** Reboot **thật trên chính máy chủ production**, với **Agent tắt**,
  và xác nhận an toàn bằng dòng log đã tồn tại
  `Skipping dispatch: Agent not connected (job <id> stays queued)`.
  **Không** dùng store tạm hay `.env` tạm: điều đó chỉ chứng minh "pm2 khởi
  động được một process", không chứng minh "service production tự lên sau
  reboot" — tức đo sai thứ, mà OPS-01 tồn tại đúng để đo thứ đó.
  **Không** kéo QUE-06 (dọn hàng chờ) lên Phase 13: đổi phạm vi phase để mua
  một an toàn mà `isAgentOnlineCb()` đã cho sẵn.
  **Lý do an toàn là cấu trúc, không phải may:** `tick()` chỉ gọi
  `beginAnnouncement()` sau khi `isAgentOnlineCb()` trả true. Không Agent thì
  không dispatch, và job giữ nguyên `retries`. Đã được chứng minh một lần trong
  production (job `3X818VEJ` — OPS-RUNBOOK §10 "Standing operator action
  required").
- **D-06:** Hai guard phải là **task có kiểm chứng**, không phải lời nhắc:
  **trước** reboot — xác nhận không Agent nào đang nối (`/health` trả
  `agentOnline: false`) và ghi lại số job `queued` cùng tổng `retries`;
  **sau** reboot — xác nhận hai con số đó **không đổi**. Nếu `retries` tăng thì
  một Agent đã nối vào và phase này đã gây thiệt hại — phải dừng và báo.
  — **Reversibility:** costly — nếu 136 job bị dispatch vào buồng trống thì
  `retries` đã bị tiêu và một số job đã `failed`; hồi lại cần sửa tay từng dòng.

### PII trong backup và trong log Agent

- **D-07:** Siết quyền theo đúng nguyên văn OPS-03 (`600` cho file, `700` cho
  thư mục) — **nhưng KHÔNG xoá 10 bản backup cũ trong Phase 13.** Chúng là
  **điểm hồi phục duy nhất đang tồn tại** (gần nhất 2026-08-21) cho tới khi
  OPS-04 (Phase 14) có backup tự động xanh. Xoá chúng trước lúc đó là đổi một
  rủi ro bảo mật thành một rủi ro mất dữ liệu — hướng sai. `chmod 600` đã đóng
  bề mặt lộ; việc dọn hoặc mã hoá bản cũ gắn vào **Phase 14, sau khi OPS-04
  xanh**.
- **D-08:** Sau khi siết quyền, phải chứng minh service **vẫn khởi động và vẫn
  ghi được DB** — `chmod` sai cách trên `data/` là một cách làm service chết
  im lặng. Đây là tiêu chí 3 của phase, không phải việc thêm.
- **D-09:** **Logger của Agent không mask và đang ghi capability URL của ảnh
  khách** (`param2`, `https://fotoshare.co/i/...`) vào `logs/app-*.log`, giữ
  14 ngày — đúng giá trị mà server **cố ý từ chối log** (T-07-20:
  "anyone who can read the log can view the photo"). Phase 13 **không sửa**
  điều này: sửa logger của Agent nghĩa là build lại installer và cài lại từng
  máy booth, cùng loại thay đổi với AGT-11/AGT-12 → **thuộc Phase 18**. Phase
  13 chỉ mang một ràng buộc vận hành: xem D-11.
- **D-10:** Phát hiện ở D-09 là **mới**, không có trong audit 2026-10-02 —
  phải được ghi vào `.planning/AUDIT-2026-10-02-architecture.md` và vào
  Phase 18 khi plan nó, chứ không chỉ nằm trong file này.

### Nơi ghi số đo

- **D-11:** Một file duy nhất
  `.planning/phases/13-operator-gate/13-MEASUREMENTS.md`, mỗi MEA một mục, và
  **mỗi mục kết thúc bằng một dòng `**Quyết định:**` gọi tên REQ mà nó mở hoặc
  đóng** (ROADMAP đã yêu cầu điều này cho MEA-01, 02, 04, 06).
- **D-12:** **Không commit ảnh chụp màn hình vào repo.** MEA-03 ghi bằng chữ:
  số pending, nhãn các cột, trạng thái hiển thị. Ảnh `Sharing Status` có thể
  chứa tên sự kiện của khách hàng và thumbnail ảnh khách; `SECURITY.md` và
  README đã đặt repo này là "tài liệu vận hành của một hệ thống đang chạy
  thật". Chữ đủ để tái lập số đo; ảnh không thêm gì mà thêm rủi ro. Operator
  muốn giữ ảnh thì lưu ngoài repo.
- **D-13:** Mọi giá trị thô dán vào `13-MEASUREMENTS.md` phải **redact URL
  fotoshare**: giữ `param3`, giữ **hình dạng** (`https://fotoshare.co/i/<8 ký
  tự>`), bỏ mã thật. Giữ nguyên `param1` nếu nó xuất hiện — đường dẫn cục bộ
  trên máy booth là booth-local và chính là thứ đang đo (cùng lập luận T-07-22
  mà `queueService.ts` đã chấp nhận cho composite path).
- **D-14:** File log thô thu về từ booth (log Agent + output của listener)
  chứa capability URL **không được commit** và phải xoá sau khi trích số đo.
  Đây là hệ quả vận hành của D-09.

### Claude's Discretion

Toàn bộ D-01..D-14 — xem ghi chú đầu mục. Những chỗ còn mở mà planner được tự
quyết:

- Listener thô của MEA-02 viết bằng gì và chạy ở đâu (một file Node trên máy
  booth là đủ; không cần thêm dependency nào).
- Cổng nào cho listener tạm — **không** dùng lại `3001` (Agent đang giữ), và
  bind `127.0.0.1`.
- Thứ tự giữa khối MEA (cần người ở booth) và khối OPS (cần `sudo` trên máy
  chủ): hai khối độc lập, planner xếp thành hai plan song song hay tuần tự đều
  được.
- Giá trị cụ thể cho `max_restarts` và `exp_backoff_restart_delay` (OPS-02), và
  cơ chế kiểm tra `/health` định kỳ (cron hay systemd timer).
- Địa chỉ email dùng cho MEA-05 — phải là địa chỉ test, không phải của khách.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Nguồn của phase — đọc trước mọi thứ khác
- `.planning/AUDIT-2026-10-02-architecture.md` §6.1 (C2, H4 — việc cần làm
  ngay), §9 (đối chiếu audit 2026-08-13), §10 (bảng truy vết phát hiện →
  REQ-ID → phase)
- `.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md` §1 (toàn bộ Local
  API: 7 endpoint, chuỗi lỗi chính thức), §2 (10 loại trigger và tham số
  chính thức), §5 (ba tính năng chưa dùng), **§6 (sáu việc đo — nguồn trực
  tiếp của MEA-01..06)**
- `.planning/ROADMAP.md` → `## v1.1` (bảng "việc có điều kiện" và 5 ràng buộc
  thứ tự) và `### Phase 13: Operator Gate`
- `.planning/REQUIREMENTS.md` → `# v1.1 Requirements`, mục
  "Measurement on the real booth (gate)" và "Operations"

### Bằng chứng đo trước đây (đã chuyển vào archive — dùng đường dẫn mới)
- `.planning/milestones/v1.0-phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md`
  — chuỗi trigger thật đo 2026-08-12 và 2026-08-18. **Đây là file chứng minh
  giả thuyết D-03**: so `processing_start` (`param1..param5`) và `printing`
  (`param1..param3`) với `file_upload` (chỉ `param2`, `param3`)
- `.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-RESEARCH-OPERATOR.md`
  — ghi claim `/api/cancel` ≥ v8.3.0 mà DOC-01 phải sửa; MEA-01 cấp số để sửa
- `.planning/milestones/v1.0-phases/11-retake-approval-anchor/11-VALIDATION.md`
  — 5 kịch bản booth còn trống (Phase 20, không phải phase này)

### Vận hành
- `DEPLOYMENT.md` §5 (chạy dưới pm2, và "cái bẫy của pm2 mà dự án này đã đạp
  phải một lần"), §7d (auto-print TẮT), §9 (checklist trước khi mở cửa),
  §11 mục 1 và 4 (hai việc treo mà OPS-01 và MEA-01 đóng), §12 (checklist một
  trang — OPS-03 phải thêm bước `chmod` vào đây)
- `mirror-request/docs/OPS-RUNBOOK.md` §2 (retention và "treat the database
  file itself as sensitive — file permissions"), §10 "Standing operator action
  required" (tiền lệ job `3X818VEJ` giữ `retries = 0` khi không có Agent —
  cơ sở của D-05), §3 và §4 (readiness check)
- `mirror-request/ecosystem.config.js` — `max_restarts: 10` mà OPS-02 sửa
- `SECURITY.md` — cơ sở của D-12

### Mã nguồn liên quan (chỉ để đọc, phase này không sửa logic)
- `dslrbooth-agent/src/triggers/server.ts:60-75` — bộ lọc
  `typeof value === 'string'` và dòng log `Trigger received:` (cơ sở của D-01)
- `dslrbooth-agent/src/logging/logger.ts` — không có mask, 14 ngày (D-09)
- `mirror-request/src/queue/queueService.ts` → `tick()` và
  `agentOfflineDispatchSkipLogged` (cơ sở của D-05)
- `mirror-request/src/ops/healthRoute.ts` — `/health`, gate loopback ∪
  `CMS_IP_WHITELIST` (dùng cho D-06 và cho cơ chế kiểm tra của OPS-02)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **Dòng log `Trigger received:` của Agent đã in trọn params** ở mức `info`
  (`triggers/server.ts:66`), và `logLevel` mặc định là `info`. MEA-02 **không
  cần thêm log** vào Agent — chỉ cần một lượt chụp và đọc
  `dslrbooth-agent/logs/app-<date>.log`. Listener thô ở D-01 là để **đối
  chiếu**, không phải để thay thế.
- **`/health` đã mở cho loopback** (`healthRoute.ts`: `LOOPBACK ∪
  CMS_IP_WHITELIST`, và comment giải thích vì sao loopback phải qua được: "a
  monitoring check that must first be allow-listed from off-box is a check
  nobody sets up"). OPS-02 dùng ngay cái này, không cần mở bề mặt mới.
- **`agentOnline` đã có trong payload `/health`** → D-06's pre-reboot guard là
  một `curl`, không phải một công cụ mới.
- **`Skipping dispatch: Agent not connected (job <id> stays queued)`** đã là
  một dòng log có thật và đã từng fire trong production → D-05 kiểm chứng bằng
  `grep`, không cần instrument gì.

### Established Patterns
- **Mọi giá trị thời gian inject qua constructor, không `getConfig()` trong
  thân method.** Phase 13 không thêm giá trị thời gian nào, nhưng cơ chế kiểm
  tra `/health` của OPS-02 nằm **ngoài** process (cron/systemd timer) nên
  không chạm mẫu này.
- **`ecosystem.config.js` có comment giải thích từng khoá** — OPS-02 phải giữ
  phong cách đó: đổi `max_restarts` kèm một câu nói vì sao, và vì sao không bỏ
  hẳn giới hạn (bỏ hẳn biến một lỗi `.env` thành crash-loop vĩnh viễn thay vì
  một thất bại lộ ra).
- **Log của server dùng template string vì masker chỉ chạy trên string.** Log
  của Agent **không có masker nào** — đó là D-09, và là lý do D-14 tồn tại.

### Integration Points
- `ecosystem.config.js` (OPS-02) — file duy nhất trong repo mà phase này sửa.
- `DEPLOYMENT.md` §12 (OPS-03) — thêm bước `chmod` vào checklist.
- URL Triggers trong `Settings → General → Triggers` **trên máy booth** — thay
  đổi tạm cho MEA-02, và **phải trả lại**. Đây là một thay đổi ngoài repo, nên
  nó phải là một task có bước kiểm chứng ("một lượt chụp sau khi trả lại vẫn
  tới Agent"), không phải một ghi chú.
- `.planning/phases/13-operator-gate/13-MEASUREMENTS.md` — artifact chính của
  phase; Phase 15, 16, 19 đọc nó để chọn nhánh.

</code_context>

<specifics>
## Specific Ideas

- MEA-02 phải dump **cả 10 loại trigger** trong một lượt chụp, không chỉ
  `file_upload` (D-02) — một chuyến ra booth, đo hết.
- Kết quả MEA-02 phải phân biệt **ba** trường hợp, không phải hai (D-04) —
  trường hợp (ii) "Agent bỏ param1" là tin tốt và sẽ bị bỏ sót nếu chỉ hỏi
  "có param1 hay không".
- MEA-01 phải ghi **cả** phiên bản **và** bằng chứng auto-update đã tắt. Phiên
  bản mà không pin thì sáu tuần sau nó tự đổi (vendor ship v8.1.26 → v8.4.0
  trong bốn tháng).
- MEA-05 không có REQ v1.1 nào tiêu thụ — nó chỉ đóng câu hỏi mở của REFERENCE
  §5 cho milestone sau. Đừng để nó chặn phase.

</specifics>

<deferred>
## Deferred Ideas

- **Thêm mask cho logger của Agent** — D-09. Thuộc Phase 18 (cùng loại thay
  đổi Agent với AGT-11/AGT-12: cần build lại installer và cài lại từng máy
  booth). Phải được ghi vào audit trước (D-10).
- **Xoá hoặc mã hoá 10 bản backup cũ chứa PII** — D-07. Thuộc Phase 14, **sau
  khi** OPS-04 xanh.
- **`/api/share/email` làm kênh gửi ảnh dự phòng** — REFERENCE §5. MEA-05 chỉ
  đo; dùng nó làm kênh thật là một capability mới, thuộc milestone sau.
- **Khoá booth khi không có sự kiện** — BTH-06, Phase 16. MEA-04 chỉ đo rằng
  cơ chế chạy được; quyết định fail-open hay fail-closed là của Phase 16.
- **Dọn hàng chờ** — QUE-06, Phase 16. Cố ý **không** kéo lên Phase 13 (D-05).

</deferred>

---

*Phase: 13-Operator Gate*
*Context gathered: 2026-10-02*
