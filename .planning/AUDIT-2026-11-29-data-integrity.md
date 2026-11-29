# Audit toàn vẹn dữ liệu khách — 2026-11-29 (bản cập nhật lần 2)

Câu hỏi: **"Không khách nào được mất dữ liệu, và nếu mất thì phải biết là đã mất."**

Giả thuyết của Anh cần kiểm: *"kiến trúc không có hàng đợi bền nên dữ liệu có thể mất mà không ai biết."*

- Bản 1: HEAD `e67f727`, có đọc bản backup production (dữ liệu dừng ở 2026-10-04).
- **Bản này: nhánh `fix/arch-audit-2026-11-29`, HEAD `5c16800`.**
- Phương pháp: đọc mã và test của từng sửa. Chạy ba bộ test read-only, tất cả xanh:
  - `mirror-request` 1558 test;
  - `dslrbooth-agent` 336 test;
  - `agent-core` (Rust) 104 test.
- Máy này là máy dev, nên việc host được đánh **Chuyển sang vận hành** (`DEPLOYMENT.md` §11a).
- Bằng chứng chi tiết và các phát hiện mới N1–N12: `.planning/AUDIT-2026-11-29-architecture.md`.
- Đánh giá khắc phục độc lập: `.planning/DATA-INTEGRITY-REMEDIATION-2026-11-29.md`.

Quy ước: **Kéo** = chỉ thấy khi có người mở `/health`/log. **Đẩy** = có cảnh báo tự gửi đi. **Im lặng** =
không chỗ nào ghi lại là đã mất.

Đường đẩy nay:

- `ViewHealthProbe` (như bản 1).
- **`scripts/healthAlert.sh`**: cron 5 phút, báo khi trạng thái `/health` đổi hoặc `/health` không trả lời,
  và ping dead-man `HEALTHCHECK_PING_URL`. Script **đã có trong repo, chưa cài trên host** (§11a.3).
- Mọi dòng "Kéo" dưới đây thành "Đẩy" ngay khi cron được cài.

---

## Cập nhật 2026-11-29 (lần 2)

- **Đã đóng trong mã:**
  - niêm phong giao muộn (X1);
  - quy thuộc theo stem `\Prints\` (X2/X3 khi có đường dẫn);
  - dedupe chỉ theo `id` (X8);
  - chặn Agent thứ hai (X9);
  - poller đọc chồng 10 phút mỗi 60 s và đối soát 24 h mỗi giờ có tự nạp (S3);
  - lỗi cấu hình booth giữ hàng, không đánh rớt khách (S6);
  - finalize một transaction (4b);
  - outbox fsync, gửi kể cả khi ghi outbox lỗi, phát lại 60 s (3b/3c);
  - cảnh báo `/health` cho job failed, phiên không `processing_start`, đĩa, hàng bị giữ;
  - shutdown sạch khi lỗi không bắt được, cộng backoff PM2.
- **Chuyển sang vận hành:** cài cron, `pm2 startup`, chmod, backup ngoài đĩa, đóng 136 job `stale_backlog`.
- **Chờ đo:**
  - MEA-02 (upload có `param1`/`\Prints\` không). Đây là nhánh cuối của trộn ảnh.
  - Khoá sự kiện trong `ets_web`.
  - dslrBooth có thử lại trigger không.
  - Todo: `.planning/todos/pending/2026-11-29-measure-booth-and-ets-web-for-data-integrity.md`.
- **Mới, ảnh hưởng toàn vẹn:**
  - N1: Agent Rust đánh rớt khách khi dslrBooth tắt.
  - N2: xoá sự kiện đang phát là mở cổng cho backlog.
  - N4: cảnh báo đẩy không báo lại khi số đếm tăng.
  - N5: MEA-02 không đo được từ log.

---

## Kết luận về giả thuyết: **vẫn đúng một phần, phần đúng đã nhỏ đi nhiều**

- **Vế "không có hàng đợi bền" — sai, như bản 1.** SQLite WAL `synchronous=FULL`, ingest nguyên tử,
  outbox Agent ghi trước khi gửi và **nay có fsync** (`dslrbooth-agent/src/outbox.ts:34-45`; Rust
  `outbox.rs:56-65`), dedupe UUID cùng transaction. Anh đã quyết không dùng broker. Không lỗ nào dưới
  đây cần broker.
- **Vế "mất mà không ai biết" — bốn chỗ của bản 1, nay:**
  1. **Mép nguồn: đóng trong cửa sổ 24 h.** Dòng hiện ra muộn được nạp trong ≤ 60 s (≤ 10 phút dưới con
     trỏ) hoặc ≤ 1 h kèm log `error` và cảnh báo `/health` (`dbPoller.ts:247-278`, `healthRoute.ts:507-512`).
     Muộn hơn 24 h hoặc dưới `registrations_floor` thì vẫn im lặng.
  2. **Mép booth: lộ ra hậu quả, chưa lộ nguyên nhân.** Trigger tới khi Agent không chạy vẫn mất.
     `/health` nay báo phiên có `session_start` mà 10 phút không có `processing_start`
     (`healthRoute.ts:401-407`). Chưa có cảnh báo "Agent offline khi có việc" (A8). Ghi outbox lỗi không
     còn làm mất event sống (`agent.ts:276-282`).
  3. **Quy thuộc ảnh: đóng khi upload mang đường dẫn `\Prints\`; mở khi không có.** Chờ MEA-02.
  4. **Tầng phát hiện: đã có đường đẩy trong repo, chưa cài.** Hai giới hạn:
     - che chữ số nên số đếm tăng không báo lại (N4);
     - cửa sổ đối chiếu vẫn 24 h; ai không nhận cảnh báo trong 24 h thì cảnh báo trôi mất.

---

## 1. Bảng từng chặng

| # | Chặng | Điểm có thể mất (bản 1) | Nay | Phát hiện nay | Bằng chứng |
|---|---|---|---|---|---|
| 1a-i | VIEW → poller | Dòng hiện ra muộn dưới con trỏ | **Đã đóng ≤ 24 h**: đọc chồng 10 phút/60 s, đối soát 24 h/giờ tự nạp | Đối soát nạp bù → `error` + `/health` (kéo/đẩy); đọc chồng nạp bù → chỉ `info` | `dbPoller.ts:208-216,247-278`; test `db-poller.test.ts:461,481,504` |
| 1a-ii | | Trùng mốc ở ranh giới `LIMIT 50` | **Đã đóng**: dòng `= cursor` nằm trong `(cursor−10', cursor]` của lần đọc chồng | — | `dbPoller.ts:254` |
| 1a-iii | | Dòng thiếu `id`/`name` | **Còn mở**: chỉ `warn`, nay lặp lại mỗi phút trong 10 phút; không vào `/health` | Kéo | `dbPoller.ts:282-284` (N11) |
| 1a-iv/v | | `DATETIME` / MySQL sập | Không đổi | Kéo/đẩy | — |
| 1b | `/on-register` | Gộp hai vé cùng email | **Đã đóng** | — | `localStore.ts:1081-1087`; test `on-register-dedup.test.ts:202,219` |
| 1c | Ghi registration/job | — | Không đổi (nguyên tử) | — | — |
| 2 | Job → `start_session` | Khách `failed` vì lỗi cấu hình hoặc hết lượt | Lỗi cấu hình (Agent TS) → giữ hàng, không fail; failed khác → `/health` cảnh báo | Kéo/đẩy | `queueService.ts:846-851`; `healthRoute.ts:393-399` |
| 2′ | | — | **Mới (N2):** xoá sự kiện đang phát, hoặc chưa từng kích hoạt → backlog/khách sự kiện khác được gọi | Không | `localStore.ts:2752,1195-1199` |
| 2″ | | — | **Mới (N1):** Agent Rust: dslrBooth tắt → NAK không khớp regex → từng khách `failed` | Kéo/đẩy (D6) | `agent-core/src/dslrbooth.rs:68,80` |
| 3a | Trigger → Agent | Agent không chạy | **Đóng một phần**: hậu quả lộ ra (D10 server) | Kéo/đẩy | `healthRoute.ts:401-407`, `localStore.ts:1899-1906` |
| 3b | Agent → outbox | Không fsync; `append` ném → mất event | **Đã đóng** (fsync; ném thì vẫn gửi) | Agent log `error` | `outbox.ts:34-45`, `agent.ts:276-282`; test `outbox.test.ts`, `agent-event-id.test.ts:365`; Rust `agent.rs:301-304` |
| 3b′ | | Quá 24 h chưa ack → xoá | Không đổi | Kéo (máy booth) | — |
| 3c | Outbox → server | Handler ném → chỉ phát lại khi nối lại | **Đã đóng phần gửi lại** (mỗi 60 s). Event độc → chỉ `logger.error` | Kéo | `agent.ts:182-207`; `agentServer.ts:222` |
| 4a | `file_upload` → slot | Về nhầm khách | **Đóng khi có stem**; không stem → **chờ đo** | Từ chối/chuyển chủ → `warn` | §3 |
| 4a′ | | Không `jobId` khi booth đang buộc job → bỏ không log | **Còn mở** | Info chung | `queueService.ts:1219-1224` |
| 4b | Chốt job | 4 statement rời | **Đã đóng** (một transaction) | — | `queueService.ts:776-791`; test `queue-photo-attribution.test.ts:97` |
| 4c | og:image → bytes | Không backup ảnh | → **vận hành** §11a.4 | Kéo một phần | — |
| 5 | Notification → webhook | At-least-once; receiver phải dedupe | Không đổi; có ký HMAC (tuỳ chọn); `X-Webhook-Id` không cố định (N10) | Kéo/đẩy | `notificationService.ts:186-197` |
| 6 | Backup / đĩa | Cùng đĩa, 12 h; đĩa đầy → PM2 bỏ cuộc | Đĩa: cảnh báo < 10%, shutdown sạch, backoff (đã đóng trong mã). Backup ngoài đĩa, `pm2 startup` → **vận hành** | Kéo/đẩy | `app.ts:241-249`, `index.ts:115-131`, `ecosystem.config.js:28-29` |
| 6′ | Retention | Xoá registration của job `queued` | **Còn mở** (A18); thêm rủi ro nạp lại nếu `RETENTION_DAYS < 1` | Dry-run | `OPS-RUNBOOK.md` §retention |
| 7 | Trang khách / TV | Hiện dữ liệu quy thuộc sai | Theo 4a | — | — |

---

## 2. Kịch bản mất im lặng (S1–S8)

| Hạng | Kịch bản | Trạng thái | Bằng chứng | Việc còn lại |
|---|---|---|---|---|
| S1 | Ảnh về nhầm khách | **Chờ đo** — đóng khi có stem (`6cdb5bb`, `794593f`, `615d811`, `fad844c`) và khi walk-up niêm phong (`80ca818`, `a9fe6b8`) | `queueService.ts:638-642,1586-1645`; test `queue-photo-attribution.test.ts` (12 ca) | MEA-02 → PHO-02 nếu không có stem; N5 để đo được. Todo measure-booth-and-ets-web |
| S2 | Không ai đọc `/health` | **Chuyển sang vận hành** — script có test (`55cae16`, `7295348`) | `scripts/healthAlert.sh`; `health-alert-script.test.ts` | Cài cron + dead-man (§11a.3); N4 |
| S3 | Dòng nguồn hiện ra muộn | **Đã đóng** trong 24 h (`8fcd7d9`, `410f11d`, `6385bd3`, `9ac1e02`) | `dbPoller.ts:247-278`; test `db-poller.test.ts:431-580` | Đo tần suất thật trên `ets_web` (chờ đo, không chặn) |
| S4 | Agent không chạy khi dslrBooth bắn trigger | **Đóng một phần** — hậu quả lộ ra sau 10 phút (`d51d4be`) | `healthRoute.ts:401-407` | Cảnh báo nguyên nhân "Agent offline khi có việc" (A8, còn mở); đo dslrBooth có thử lại không (chờ đo) |
| S5 | Đĩa đầy → crash loop → PM2 bỏ cuộc | **Chuyển sang vận hành** — mã xong (`0ad94a1`, `de815b0`) | `index.ts:115-131`, `ecosystem.config.js:28-29`, `healthRoute.ts:301-318`; test `crash-restart.test.ts`, `health-endpoint.test.ts:551` | Áp `ecosystem` mới + `pm2 startup` + logrotate (§11a.1, §11a.3) |
| S6 | Khách `failed` vì lỗi cấu hình dslrBooth | **Đã đóng** cho Agent TS (`db6e33c`, `ae87e98`) | `queueService.ts:846-856`; test `queue-nak-backoff.test.ts:86-130` | **N1** cho Agent Rust; N3 (TV gọi lại một khách mỗi phút) |
| S7 | `/on-register` gộp hai vé cùng email | **Đã đóng** (`3c13cc4`) | `localStore.ts:1081-1087`; test `on-register-dedup.test.ts:95,202,219` | — |
| S8 | Outbox không fsync | **Đã đóng** (`bd15e5b`; Rust `89e8858`) | `outbox.ts:34-45`; `outbox.rs:56-65` | — |

Đếm S: **Đã đóng 4** (S3, S6, S7, S8) · **Đóng một phần 1** (S4) · **Chuyển sang vận hành 2** (S2, S5) ·
**Chờ đo 1** (S1).

Kịch bản im lặng **mới**:

| # | Kịch bản | Mức | Sửa nhỏ nhất |
|---|---|---|---|
| S9 (= N2) | Không có sự kiện đang phát (xoá sự kiện, hoặc trước lần kích hoạt đầu) → cổng mở → backlog và khách sự kiện khác được gọi lên booth, ảnh ghi vào chỗ khác | Trung-cao | Không có sự kiện đang phát thì không dispatch, cộng cảnh báo `/health` |
| S10 (= N1) | Agent Rust + dslrBooth tắt → khách bị `failed` từng người. Cảnh báo D6 thấy được, nhưng chỉ sau khi đã có người bị rớt | Cao khi ship bản Rust | Server thêm `^Connection failed:` vào regex lỗi cấu hình (`queueService.ts:846`) |
| S11 (= N4) | Cảnh báo đẩy đứng yên trong khi số đếm tăng (1 rồi 12 job failed) | Trung | Thêm ngày vào khoá trạng thái (`healthAlert.sh:46`) để nhắc mỗi ngày |

---

## 3. Trộn lẫn dữ liệu giữa các khách

Khoá quy thuộc nay:

| Dữ liệu | Khoá | Bằng chứng |
|---|---|---|
| Danh tính khách | `ticket_code` = `registration.id` = `queue_job.id` | không đổi |
| `session_start` | `jobId` của frame → `current_job_id`; jobId đã terminal khi booth trống thì **niêm phong slot** | `queueService.ts:590-642` |
| `processing_start`/`printing` | `current_job_id` của server, khớp stem | không đổi |
| `file_upload` **có `\Prints\`** | **stem composite** → slot mở trong 1 h; một chủ thì gán, nhiều chủ thì từ chối, không chủ thì từ chối (walk-in nếu booth trống) | `queueService.ts:1586-1609`; `localStore.ts:2257-2262` |
| `file_upload` **không có đường dẫn** | `jobId` của frame (Agent `activeJobId`); slot niêm phong từ chối | `queueService.ts:1637-1645`; `localStore.ts:2233-2240` |
| Ảnh trên tường | `event_photo` theo sự kiện đang phát lúc chốt | `queueService.ts:1777` |

Agent (cả TS lẫn Rust) **vẫn không xoá `activeJobId`** sau phiên thành công (`agent.ts:175,272`;
`agent.rs:295-297`). Đó là lý do nhánh không có stem còn mở.

| # | Kịch bản | Trạng thái | Bằng chứng | Việc còn lại |
|---|---|---|---|---|
| X1 | A `no_photo` → walk-up dưới `jobId=A` → A nhận ảnh người lạ | **Đã đóng** | `queueService.ts:638-642`; `localStore.ts:2245-2250`; test `queue-photo-attribution.test.ts:73,86` | Nhánh "`session_start` của walk-up bị rơi + upload không stem" đi cùng X2 |
| X2 | Upload muộn của A mang `jobId=B` → B nhận ảnh A | **Chờ đo** (đóng khi có stem, kể cả trước khi slot B mở) | test `queue-photo-attribution.test.ts:125,139,150,160,174,180` | MEA-02 → PHO-02 ("chủ không rõ", operator duyệt) nếu không có `param1`; N5 |
| X3 | Retake: ảnh lần đã loại vào slot lần sau | **Chờ đo** (đóng khi có stem) | test `queue-photo-attribution.test.ts:191` | Như X2 |
| X4 | `/status/:jobId` | Không trộn | — | — |
| X5 | TV hiện khách kế tiếp | Không trộn (thiết kế) | — | — |
| X6 | Đổi sự kiện giữa phiên → ảnh vào sự kiện mới | **Còn mở**, nhỏ | `queueService.ts:1777` | Ghi runbook |
| X7 | VIEW không phạm vi sự kiện; 136 job cũ | **Đóng một phần**: cổng `received_at ≥ kích hoạt` + `/health` đếm số bị giữ (`6d70879`, `1fd30fc`, `89678d5`, `b1a3395`) | `localStore.ts:1195-1224`; test `queue-active-event-gate.test.ts` | `event_id` trong VIEW (**chờ đo** khoá sự kiện); 136 job → **vận hành** §11a.5; N2 |
| X8 | `/on-register` gộp hai vé cùng email | **Đã đóng** | như S7 | — |
| X9 | Agent thứ hai cùng token | **Đã đóng** (`a9c7872`) | `agentServer.ts:160-169`; test `agent-replacement.test.ts:116` | N8: báo động giả sau mạng chập |
| X10 | Replay rơi vào job khác | **Đã đóng**, nay gồm cả `file_upload` có stem | như bản 1 + X2 | — |
| X11 | Late ack/NAK | **Đã đóng** | `4ab464b` | — |
| X12 | Requeue cùng `jobId` | Không trộn | — | — |
| X13 | Walk-in trùng | Không trộn | — | — |
| X14 | Gửi lại từ CMS | Không trộn | — | — |

Đếm X: **Đã đóng 5** (X1, X8, X9, X10, X11) · **Đóng một phần 1** (X7) · **Chờ đo 2** (X2, X3) ·
**Còn mở 1** (X6) · **Không rủi ro 5** (X4, X5, X12, X13, X14).

Rủi ro còn lại đã được chấp nhận: người lạ bấm booth trong 20 s grace của A thì được coi là retake
(A3 của bản đánh giá khắc phục). Đây là quyết định sản phẩm.

---

## 4. Trạng thái thay đổi D1–D11

| ID | Đóng lỗ | Trạng thái | Bằng chứng (commit · fix · test) | Việc còn lại |
|---|---|---|---|---|
| D1 | S1/X1 | **Đã đóng** | `80ca818`, `a9fe6b8` · `queueService.ts:638-642`, `localStore.ts:2233-2250` · `queue-photo-attribution.test.ts:63-96` | — |
| D2 | S1/X2/X3 | **Chờ đo** | `6cdb5bb`, `794593f`, `615d811`, `fad844c` · `queueService.ts:1586-1609` · `queue-photo-attribution.test.ts:114-215` | MEA-02; N5 |
| D3 | S2 | **Chuyển sang vận hành** | `55cae16`, `7295348` · `scripts/healthAlert.sh` · `health-alert-script.test.ts` | Cài cron + `HEALTHCHECK_PING_URL`; N4 |
| D4 | S3, 1a-ii | **Đã đóng** — thiết kế khác bản đánh giá khắc phục A4: không keyset, đối soát mỗi giờ thay vì 60 s, nhưng không kẹt con trỏ (đọc lại không bao giờ dời con trỏ) | `8fcd7d9`, `410f11d`, `6385bd3`, `9ac1e02` · `dbPoller.ts:208-216,247-278` · `db-poller.test.ts:431-580` | Dòng hỏng vào `/health` (N11) |
| D5 | S5 | **Chuyển sang vận hành** — mã xong | `0ad94a1`, `de815b0` · `index.ts:115-131`, `ecosystem.config.js:28-29`, `healthRoute.ts:301-318` · `crash-restart.test.ts`, `health-endpoint.test.ts:551` | `pm2 delete/start/save`, `pm2 startup`, logrotate |
| D6 | S6 | **Đã đóng** (Agent TS) | `d51d4be`, `db6e33c`, `ae87e98` · `healthRoute.ts:393-399`, `queueService.ts:846-856` · `health-failed-and-untriggered.test.ts:59`, `queue-nak-backoff.test.ts:86-130` | N1 (Rust), N3 |
| D7 | 4b | **Đã đóng** | `f648e2a` · `queueService.ts:776-791` · `queue-photo-attribution.test.ts:97` | — |
| D8 | S7/X8 | **Đã đóng** | `3c13cc4` · `localStore.ts:1081-1087` · `on-register-dedup.test.ts` | — |
| D9 | 6 | **Chuyển sang vận hành** | `DEPLOYMENT.md` §11a.4 | Đích ngoài đĩa + ảnh |
| D10 | 3a/3b | **Đã đóng** (cả hai nửa) | `d51d4be`, `bd15e5b`, `4ce1ee8` · `healthRoute.ts:401-407`, `outbox.ts:34-45`, `agent.ts:276-282` · `health-failed-and-untriggered.test.ts:77`, `outbox.test.ts`, `agent-event-id.test.ts:365` | Cảnh báo nguyên nhân "Agent offline khi có việc" (ngoài D10) |
| D11 | 3c | **Đã đóng** | `bedac29` · `agent.ts:182-207` · `agent-event-id.test.ts` (D11) | Đếm event độc vào `/health` (A10, ngoài D11) |

Đếm D: **Đã đóng 7** (D1, D4, D6, D7, D8, D10, D11) · **Chuyển sang vận hành 3** (D3, D5, D9) · **Chờ đo 1** (D2).

Thứ tự còn lại:

1. Sửa N1, N2 (mã, nhỏ) trước khi cho Agent nối vào production.
2. Việc host §11a: 1 (PM2) → 5 (136 job, có sự kiện đang phát) → 3 (cron + dead-man) → 2 (chmod) →
   4 (backup ngoài đĩa).
3. Sửa N5, rồi đo MEA-02 trên booth → PHO-02 nếu cần.
4. Đo khoá sự kiện `ets_web` → `event_id` trong VIEW.
5. Cảnh báo "Agent offline khi có việc" và đếm event độc (A8, A10).

---

## Chưa kiểm tra

- Không chạy service, không gọi `/health` thật. Không đo lại host (máy dev). Không mở lại bản backup
  production: số 136 job và 12/49 slot là số của bản 1.
- Không đọc `.env`, nên không biết `/on-register` còn bên gửi hay không, và không biết các URL cảnh báo
  đã đặt chưa.
- Chưa đo trên booth: MEA-02, dslrBooth có thử lại trigger không, hàng upload có FIFO không, Lumabooth v8.5.x.
- Chưa đo trên `ets_web`: khoá sự kiện, vé đổi trạng thái sau check-in, `SHOW GRANTS`.
- N1 là suy luận từ cách reqwest in lỗi; chưa chạy Agent Rust với dslrBooth tắt.
- Không chạy câu SQL `stale_backlog` ở §11a.5.
