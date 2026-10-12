---
phase: "19"
slug: "docs-runbook-cleanup"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
# threats_unverifiable = 1 (T-19-13, high, dormant: plan 19-05 is deferred behind MEA-01).
# NOT counted in threats_open, because it is not open — it is unmeasurable until a human
# stands at the booth. Read `threats_open: 0` together with RR-19-04 and the Sign-Off below;
# it does NOT mean every surface is closed.
threats_unverifiable: 1
asvs_level: 1
created: "2026-10-12"
---

# Phase 19 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.
> Register nguồn: khối `<threat_model>` của **cả 7** `19-NN-PLAN.md` — `19-06` có **một** khối
> (dòng 483-511); dòng 234 của nó chỉ là câu văn nhắc tên khối, không phải khối thứ hai.
> Cộng `## Threat Flags` của 6 SUMMARY (`19-05` không có SUMMARY): tất cả đều "None".
> Phase này là phase **TÀI LIỆU**: bề mặt đe doạ là *tài liệu bảo người vận hành làm gì*.
> Mã chạy được duy nhất của phase là `web-slide/retired.js`.
> Cổng phạm vi đã đo: `git diff --quiet c424cc1 HEAD -- mirror-request/src mirror-request/test dslrbooth-agent/src dslrbooth-agent/test` → rc 0.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| người vận hành → runbook / `DEPLOYMENT.md` | Tài liệu là kênh chỉ thị; một dòng sai được thực hiện trên máy production | chỉ thị vận hành |
| LAN / tiến trình cục bộ → `127.0.0.1:3001` của Agent | Bốn route không xác thực; địa chỉ nghe là phép kiểm truy cập duy nhất | event giả mạo, tên khách |
| host → entry point `web-slide` | Chỉ `npm start` được guard; `node server.js` thì không | tên khách, ảnh, log PII |
| bước verify → host | Một probe là mã chạy trên host production | tiến trình, file |
| probe → DB production | Mở ghi trên file thật là lỗi | DB |
| ví dụ trong tài liệu → dữ liệu khách / bí mật | Tài liệu được commit và đọc rộng hơn `.env` | URL, id, token |
| repo → trang release notes của hãng | Nội dung bên thứ ba, đổi được | claim phiên bản |
| booth PC → `13-MEASUREMENTS.md` → tài liệu sống | Chỉ một con người nhập được số đo | phiên bản dslrBooth |

---

## Threat Register

20 hàng: `T-19-01`…`T-19-19` cộng `T-19-SC` (khai lặp ở cả 7 plan, tính một hàng). Đo 2026-10-12, ASVS L1 kèm đo thật.

| Threat ID | Category | Component | Severity | Disposition | Evidence | Status |
|-----------|----------|-----------|----------|-------------|----------|--------|
| T-19-01 | Information Disclosure | `dslrbooth-agent/README.md:129`, `requirements.md:71` (NFR-3.3) | high | mitigate | Cả hai nói `127.0.0.1`; `src/triggers/server.ts:101` `app.listen(config.port, '127.0.0.1', …)`; không còn claim `0.0.0.0` cho Agent trong tài liệu sống | closed |
| T-19-02 | Tampering | `web-slide/package.json` `scripts.start` | high | mitigate | `package.json:7` `"start": "node retired.js"`; đo: `npm start` rc=1, stderr một dòng cảnh báo, không listener, `strace` một `execve`, 0 socket, 0 mở-ghi. **Giảm, không đóng** — xem RR-19-02 | closed |
| T-19-03 | Tampering | bước verify của DOC-05 | high | mitigate | `19-01-PLAN.md`: `spawnSync("npm",["start"],{… PORT:"0", timeout:15000, killSignal SIGKILL})`, từ chối spawn khi `scripts.start` còn trỏ app cũ; `19-01-MEASUREMENTS.md:11-45` RED/GREEN + 3 đột biến; sau đó `uploads/` và `webhook-json.log` giữ mtime 2026-08-12, `:3001` không listener | closed |
| T-19-04 | Spoofing | trang release notes của hãng | medium | mitigate | Đo lại trực tiếp 2026-10-12: v8.3.0 — 1 hit `/api/cancel`, ngày 2026-08-10; v8.2.0 — 0 hit. `DEPLOYMENT.md:528-536` kèm URL và ngày đọc. Xem RR-19-03 | closed |
| T-19-05 | Repudiation | file lịch sử | medium | mitigate | `git diff --numstat`: `07-EVIDENCE-dslrbooth-triggers.md` +17/−0, `11-RESEARCH-OPERATOR.md` +6/−0, `REFERENCE-…md` +34/−0; `11-CONTEXT.md`, `11-RESEARCH.md` và thư mục Phase 13 không đổi | closed |
| T-19-06 | Tampering | git index | low | mitigate | Không commit nào trong `c424cc1..HEAD` chạm `.planning/state.json` hay `.planning/milestone.lock` | closed |
| T-19-07 | Information Disclosure | văn bản mới trong `OPS-RUNBOOK.md` | medium | mitigate | 338 dòng thêm: 0 URL chia sẻ, 0 email, 0 dãy ≥ 9 chữ số, 0 IPv4 ngoài loopback. Chuỗi `fotoshare.co/i/<fake token>` duy nhất nằm ở `19-01-MEASUREMENTS.md:88-89` (đầu vào đột biến giả, không vào runbook) | closed |
| T-19-08 | Information Disclosure | dry-run retention và các phép đếm | high | mitigate | sha256 DB production bắt đầu `fce309bbe19f5a72` = đúng giá trị ghi ở `19-03-MEASUREMENTS.md:12-13`; mtime 2026-10-04 08:08:54; 196608 byte; không đổi sau lượt `npm test`. Cách phát hiện mà plan khai lại mù — xem OBS-19-04 | closed |
| T-19-09 | Tampering | chỉ thị hành động trong runbook | medium | mitigate | 0 `DELETE FROM`/`DROP TABLE`/`TRUNCATE`/`INSERT`/`UPDATE … SET` trong dòng thêm; mọi lệnh DB thêm đều `{ readonly: true }` + `SELECT`; `UPDATE` re-arm có sẵn giữ cảnh báo backup (`OPS-RUNBOOK.md:1215`); thang an toàn §2 khớp `scripts/retention.ts:93-104,131-132,198-211,216` | closed |
| T-19-10 | Tampering | cột retry-charged §6 | medium | mitigate | Suy lại từ `/not on the start screen/i` (`queueService.ts:836`): 12/12 hàng khớp, 0 lệch | closed |
| T-19-11 | Information Disclosure | phép đếm + SELECT ở §6 | medium | mitigate | Hàng bảng chỉ chứa chuỗi lỗi; SELECT chỉ trả `substr(ack_error_message,1,60)` cộng đếm; các con số nằm ở dòng `Measured on` | closed |
| T-19-12 | Spoofing | dòng pin phiên bản ở §14 | high | mitigate | `OPS-RUNBOOK.md:2602` `Pinned dslrBooth version: CHƯA ĐO (MEA-01)`; `13-MEASUREMENTS.md:20` cũng `CHƯA ĐO`, không marker thừa; không tài liệu sống nào khẳng định số phiên bản chạy trên booth | closed |
| T-19-13 | Spoofing | số phiên bản sẽ ghi vào năm tài liệu (plan `19-05`) | high | mitigate | **KHÔNG ĐO ĐƯỢC.** `19-05` chưa chạy, chờ MEA-01 (cần người tại booth); `19-UAT.md` mục 1 `blocked: physical-device`. Đã xác minh được: marker còn nguyên; `19-05-PLAN.md` = bản base cộng đúng 2 literal (T-19-19); mẫu mới khớp đúng một dòng `13-MEASUREMENTS.md:20`. Mối nguy **chưa thành hình** — cổng so khớp phiên bản chưa được vận dụng lần nào | unverifiable (dormant) |
| T-19-14 | Denial of Service | hướng dẫn `NOTIFY_WEBHOOK_URL` trong `DEPLOYMENT.md` | high | mitigate | Dòng `Đặt NOTIFY_WEBHOOK_URL= (trống)` đã gỡ (commit `ace8b03`); không còn phép gán rỗng nào trong tài liệu sống; `DEPLOYMENT.md:24,180,222-227,632-633` nêu hệ quả; khớp mã: `notificationService.ts:62-65` bỏ trước `enqueueNotification`, `healthRoute.ts:206-211` và `:322-327` đẩy cảnh báo → `degraded`. Mâu thuẫn còn lại ở `OPS-RUNBOOK.md:313` — xem OBS-19-01 | closed |
| T-19-15 | Denial of Service | bảng phân loại khoá ở §3 | high | mitigate | Suy từ `config.ts`: `required()` ở `:102,103,110,111`; nhánh `isProduction` ở `:143-154`; `DEPLOYMENT.md:143-148,157-162` khớp cả hai chiều; các khoá "không fail-fast" không có `required()`/`errors.push` theo tên | closed |
| T-19-16 | Tampering | số test và số lint | medium | mitigate | Đo lại: `npm run lint` 0 lỗi/21 cảnh báo; `npm test` 116 file/1367 test xanh; khớp `DEPLOYMENT.md:250`; các số được gắn nhãn là baseline có ngày. Là **một** mẫu — xem mục "Không đo được" | closed |
| T-19-17 | Information Disclosure | hàng NFR-3.4 | high | mitigate | `requirements.md:72` gọi tên đủ bốn route = bốn `app.get` ở `server.ts:56,73,77,78`; nêu rõ không route nào xác thực và loopback là kiểm soát duy nhất; `server.ts` không có từ vựng xác thực (chỉ comment `:86`); điểm khởi tạo duy nhất `agent.ts:202`. Xem RR-19-01 | closed |
| T-19-18 | Repudiation | đính chính ở `PROJECT.md`, `ROADMAP.md` | medium | mitigate | `PROJECT.md:106` và `ROADMAP.md:91,1129,1176`: mỗi chỗ giữ nguyên văn chuỗi `v8.1.26, v8.1.28, v8.3.1` **và** mang khối `Đính chính 2026-10-12 (v8.1.26)`; 0 dòng sống thiếu đính chính | closed |
| T-19-19 | Tampering | `19-05-PLAN.md` | high | mitigate | Bản base cộng đúng literal `dslrBooth[^\n]*/.exec(mm)` → `dslrBooth:[^\n]*/.exec(mm)` (2 lần), so **từng byte** với file trên đĩa; chênh +2 byte | closed |
| T-19-SC | Tampering | cài gói | high | mitigate | Chỉ `web-slide/package.json:7` đổi (`scripts.start`); 0 khoá dependency đổi; 0 lockfile đổi | closed |

*Status: `open` · `closed` · `unverifiable`. Severity: critical > high > medium > low. Chỉ threat **open** ở mức ≥ `high` tính vào `threats_open`.*

---

## Accepted Risks Log

Không có. Cả 20 threat đều `mitigate`; không plan nào khai `accept` hay `transfer`. Các mục dưới đây **không** phải accepted risk.

---

## Residual Risks (ghi nhận, KHÔNG phải accepted)

| Ref | Mô tả | Vì sao không đóng ở Phase 19 | Theo dõi ở |
|-----|-------|------------------------------|-----------|
| RR-19-01 | Tài liệu giờ mô tả **đúng** một bề mặt không xác thực: bốn route của trigger server, không route nào xác thực, loopback là kiểm soát duy nhất. Đây là rủi ro dư được tiết lộ đúng, không phải threat mới. Phơi nhiễm gốc — mọi tiến trình **cục bộ** trên máy booth vẫn với tới `127.0.0.1:3001` — là **`RR-18-01`**; không nhân đôi ở đây | Đóng được thì cần một cơ chế xác thực mới (AGT-12 / MEA-06), là công việc mã nguồn | `18-SECURITY.md` RR-18-01; `requirements.md:72`; `dslrbooth-agent/README.md:129` |
| RR-19-02 | `node server.js` trong `web-slide` **không** bị guard, và đó là rủi ro an ninh thật ở mức **medium**, không chỉ vận hành. Đo tĩnh trên HEAD: `server.js:192` `app.listen(PORT, …)` không tham số host (bind mọi interface); `server.js:50` `app.use(express.static(__dirname))` phục vụ cả thư mục, gồm `webhook-json.log`; `server.js:95` `GET /events` và `:184` `GET /api/customers` **không** có `trustedOnly` — chỉ `POST /webhook`, `POST /webhook/json` và `DELETE /api/customers` có. Trên máy này `web-slide/webhook-json.log` tồn tại thật: 3273 byte, 16 dòng, bị `web-slide/.gitignore:15` bỏ qua, và `.gitignore` tự khai nó chứa tên + số điện thoại khách dạng rõ (chỉ kiểm kê, không đọc giá trị). Hai nơi mô tả **sai mức**: runbook §12 và comment `retired.js:7-8` gọi đây là "unauthenticated upload endpoint" — đường *ghi* thì có cổng địa chỉ nguồn, còn đường *đọc* ẩn danh, nơi PII thật nằm, lại không được nhắc | Đổi entry point là việc mã nguồn, ngoài phạm vi một phase tài liệu (quyết định có chủ ý ở `19-01`). Khả năng khai thác phụ thuộc hai thứ không đo được trên host này: có supervisor nào trên production chạy `node server.js`, và `:3001` có tới được từ mạng không tin cậy | `OPS-RUNBOOK.md:2311+`; `retired.js:15-16`; `server.js:29-50,95,184,192` |
| RR-19-03 | Claim phiên bản của hãng là một ảnh chụp có ngày; trang đổi được và không gì trong repo sẽ biết | Hạn dùng 7 ngày của dữ kiện hãng; mỗi claim kèm URL và ngày đọc | `DEPLOYMENT.md:528-536`; `19-RESEARCH.md` |
| RR-19-04 | Phiên bản dslrBooth trên booth, trạng thái auto-update, và hành vi khi Retake TẮT chưa ai đo; dòng pin là marker `CHƯA ĐO`, `19-05` hoãn. **Đây là nội dung thật đứng sau `threats_open: 0`** — con số đó không có nghĩa mọi bề mặt đã kín | Cần người đứng tại máy booth (MEA-01) | `19-UAT.md` mục 1; hàng `A-14` ở `.planning/UAT-PENDING-v1.1.md` |
| RR-19-05 | Các cổng của phase (T-19-07/09/10/11/14/15/18) là báo động **chạy khi có người chạy**, không liên tục; và cổng vệ sinh chỉ soi dòng **thêm vào**, không quét văn bản có từ trước — nên lọt `.env.example`, `OPS-RUNBOOK.md:313` và job id `71NPPP54` | Quét cả file sẽ đỏ vì nội dung lịch sử hợp lệ | `deferred-items.md`; OBS-19-01..05 |

---

## Cảnh báo chưa đăng ký (WARNING — không vào `threats_open`)

Năm mục dưới đây **không** nằm trong khối `<threat_model>` nào của phase. Chúng có từ trước phase hoặc nằm ngoài khai báo của phase, nên không được xếp `open`; nhưng bỏ chúng khỏi tài liệu thì `threats_open: 0` thành một con số dễ đọc sai.

| Mã | Mức | Phát hiện | Chứng cứ |
|---|---|---|---|
| OBS-19-01 | medium | **`DEPLOYMENT.md` và `OPS-RUNBOOK.md` mâu thuẫn về `NOTIFY_WEBHOOK_URL`.** Hai tài liệu đồng ý về *hành động* (đặt, đừng để trống) nhưng bất đồng về *mức an toàn*. `OPS-RUNBOOK.md:313` còn gọi giá trị trống là "safe, but silent: a misconfigured or forgotten value produces no error anywhere" và bảo trỏ tới "the real slideshow receiver URL" — trong khi hàng `ALERT_WEBHOOK_URL` **ngay dưới nó** nói đúng rằng `/health` đọc `degraded`. "Slideshow receiver" là `web-slide` đã ngưng dùng, và `mirror-request/.env.example:28` còn trỏ `NOTIFY_WEBHOOK_URL` vào đó. `19-06-PLAN.md:251` đòi hai tài liệu "nói cùng một điều" sau task đó | `OPS-RUNBOOK.md:313` (không đổi từ trước phase, blame `d29937e9`) so với `DEPLOYMENT.md:180,222-227`, `OPS-RUNBOOK.md:1848-1852`, `healthRoute.ts:206-211` |
| OBS-19-02 | medium | **`.env.example` lệch khỏi placeholder mà mã từ chối.** Template đặt `AGENT_WS_TOKEN=your-secret-token-here`, nhưng `required()` chỉ từ chối đúng chuỗi `replace-with-agent-token`. Phép kiểm là `if (!val \|\| val === placeholder)` — so sánh đúng một chuỗi. Nên một `.env` sao từ template mà quên đổi token sẽ **qua** `required()` và service chạy với một token đã commit công khai. Template cũng **không có dòng `DB_PASSWORD`**. `DEPLOYMENT.md:159-162` ghi đúng chuỗi của mã nhưng không cảnh báo rằng template chuẩn lệch khỏi nó | `mirror-request/src/config.ts:94-98,102`; `mirror-request/.env.example:7` |
| OBS-19-03 | low | `DEPLOYMENT.md:176-177` vẫn bảo xin và dán khoá SMTP/Twilio, trong khi `config.ts:112-113` nói mã không dùng chúng; dòng 45, 488, 659 vẫn đặt "khách nhận email/SMS" làm tiêu chí. Là bí mật cấp vô ích cộng một tiêu chí hoàn tất không bao giờ thoả. Khớp `19-REVIEW.md` WR-01 (`open`) | `DEPLOYMENT.md:45,176-177,488,659`; `config.ts:112-113` |
| OBS-19-04 | low | **Cách phát hiện của T-19-08 mù với thứ nó canh.** Plan khai cách phát hiện là `git status --porcelain -- mirror-request/data` rỗng; nhưng `mirror-request/.gitignore:16-17` bỏ qua `data/*.sqlite` và `-shm`, nên lệnh đó rỗng **kể cả khi** DB bị mở ghi. Bằng chứng thực chất là sổ đo và hash, không phải lệnh ấy | `mirror-request/.gitignore:16-17` |
| OBS-19-05 | info | Runbook §2 (198-220) và §6 (619+) nói lệnh "opens the database read-only and cannot write to it". Đúng với **file DB** (đo: `O_RDONLY`, sha256 không đổi). Nhưng DB production dùng WAL (`localStore.ts:663`) và lệnh **tạo và ghi** `-wal`/`-shm` (`O_RDWR\|O_CREAT`, `pwrite64`). Nếu tài khoản vận hành khác tài khoản service và service đang tắt, sidecar có thể sinh ra với chủ sở hữu khác. `19-03-MEASUREMENTS.md:22` có ghi nhận `-shm`; runbook thì không | `localStore.ts:663`; `19-03-MEASUREMENTS.md:22` |

---

## Bí mật và PII

- **Diff của phase (4878 dòng thêm vào): không có gì thật.** Không khoá riêng tư, token, hash, email, số điện thoại, URL chia sẻ hay hostname nội bộ. Chỉ URL công khai của hãng (`dslrbooth.com`, `support.lumasoft.co`, `releases.lumabooth.com`, `documenter.getpostman.com`) và IP `127.0.0.1`/`0.0.0.0`.
- **Bốn placeholder khớp mã từng ký tự:** `DEPLOYMENT.md:159-162` ↔ `config.ts:102,103,110,111`. Bốn khoá này gọi `required()` ở **mọi** `NODE_ENV`, không phụ thuộc `isProduction`. Bốn khoá chỉ-production ở `config.ts:143-154` khớp bảng của tài liệu.
- **Trông giống bí mật nhưng không phải:** `fotoshare.co/i/<fake token>` (`19-01-MEASUREMENTS.md:88-89`, đầu vào đột biến giả); hai `covered_digest: "v2:sha256:…"` (digest nội dung của báo cáo xác minh); git SHA; mtime nano giây (dãy 9+ chữ số); digest docker image `DEPLOYMENT.md:371` (có từ trước).
- **Có từ trước, ngoài Phase 19 — cần cân nhắc riêng:** job id thật `71NPPP54` nằm trong 7 file kế hoạch đã commit (`.planning/AUDIT-2026-10-02-architecture.md`, `ROADMAP.md`, `UAT-PENDING-v1.1.md`, `phases/17-delivery-reliability/17-01-PLAN.md`, `17-05-PLAN.md`, `17-05-SUMMARY.md`, `17-MEASUREMENTS.md`), đưa vào 2026-10-02 và 2026-10-05. `STATE.md:404` nói `/status/:jobId` là một capability URL, nên id ấy là một bí mật nhẹ. Phase 19 **không** thêm cái nào (grep trên dòng thêm: 0). Việc che đi nằm ngoài phạm vi phase này.
- **`CMS_PASSWORD_HASH`:** tài liệu chỉ mô tả hình dạng `salt:hash` và lệnh `cms:hash-password`, không có giá trị nào.

---

## Không đo được trên host này (Linux, không booth PC / dslrBooth / camera)

- **T-19-13 / MEA-01:** phiên bản dslrBooth trên booth, trạng thái auto-update, hành vi khi Retake TẮT.
- **Production:** supervisor nào chạy `node server.js`; `:3001` có tới được từ mạng không tin cậy; sidecar `-wal`/`-shm` có đổi chủ sở hữu (OBS-19-05).
- **Mã không chạy:** `scripts/retention.ts` dry-run/apply (đã đọc `:93-104,131-132,193-225`); `trustedOnly` với nguồn không tin cậy; bộ test của `dslrbooth-agent` (gồm `test/trigger-bind.test.ts` và hành vi loopback dưới Electron trên Windows).
- **T-19-16 là một lần đo:** `npm test` chạy trên host đang tải, và bộ test được biết là đỏ lẻ tẻ khi tải đĩa cao. Lần đo này xanh và khớp tài liệu, nhưng đó là một mẫu.
- **Bốn finding mở của `19-REVIEW.md` và năm mục UAT đọc-hiểu:** cần phán đoán con người.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Unverifiable | Run By |
|------------|---------------|--------|------|--------------|--------|
| 2026-10-12 | 20 | 19 | 0 | 1 (T-19-13) | `gsd-security-auditor`, ASVS L1 kèm đo thật (`strace`, chạy lint/test, đối chiếu byte, tải trang hãng); các mệnh đề chịu lực được orchestrator kiểm lại độc lập |

---

## Sign-Off

- [x] Mọi threat có disposition — 20 `mitigate`, 0 `accept`, 0 `transfer`
- [x] `threats_open: 0` — không threat nào ở trạng thái `open`
- [ ] **T-19-13 chưa đo được** — phải audit lại khi `19-05` chạy (sau MEA-01). Nếu cổng của orchestrator coi "unverifiable high" là chặn thì con số phải đọc là 1, không phải 0.
- [x] Rủi ro dư ghi tường minh (RR-19-01..05) để `threats_open: 0` không bị đọc thành "mọi bề mặt đã kín"
- [x] Cảnh báo chưa đăng ký ghi nhận: OBS-19-01..05
- [ ] **OBS-19-02 nên được xử lý sớm** — một `.env` sao từ template và quên đổi token sẽ qua được `required()`. Đây là phát hiện có hành động rõ ràng nhất của lượt audit, và nó nằm ngoài phạm vi Phase 19.

**Approval:** audited 2026-10-12
