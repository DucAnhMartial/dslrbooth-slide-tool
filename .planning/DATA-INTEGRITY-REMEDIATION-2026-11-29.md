# Kế hoạch khắc phục toàn vẹn dữ liệu khách — 2026-11-29

Đầu vào: `.planning/AUDIT-2026-11-29-data-integrity.md` (S1–S8, X1–X14, D1–D11),
`.planning/AUDIT-2026-11-29-architecture.md` (§3b, §4, K1–K16), kế hoạch đang chạy
`.planning/arch-audit-fixes-2026-11-29-PLAN.md` (Lane Q/O/A).

Em đọc mã ở HEAD `52c8d7e` (nhánh `fix/arch-audit-2026-11-29`, đã gộp Lane A), cộng hai commit
Lane Q chưa gộp ở worktree `worktree-agent-a01ddde7b0c8a1a3e`: `80ca818` (K1) và `6cdb5bb` (K2).
Lane O chưa có commit nào: worktree `worktree-agent-a18e9524d6d4ecbfa` vẫn ở `273e25e`. Ngoài kế
hoạch còn một worktree viết lại Agent bằng Rust (`worktree-agent-a3b8e8a37ebdc5ce9`, `a9b3ffb`) —
xem A19.

Số liệu production lấy từ bản backup mới nhất, mở read-only:
`~/mirror-request-backups/extension-service.2026-11-29T16-15-02-387Z.sqlite`. Dữ liệu trong đó
dừng ở 2026-10-04.

Quy ước nhãn:
- **[mã]**: đã đọc mã, có `file:dòng`.
- **[DB]**: đã đo trên bản backup.
- **[nguồn]**: có URL.
- **[suy luận]**: chưa kiểm được, phải đo.
- **Đẩy**: có cảnh báo tự gửi đi. **Kéo**: chỉ thấy khi có người mở `/health` hoặc log.

---

## Tóm tắt

**Kết luận.** Lõi hệ thống đủ để không làm mất khách: SQLite bền, outbox của Agent và dedupe theo
`event_id`. Không lỗ nào ở đây cần broker. Các lỗ nằm ở ba mép (nguồn MySQL, trigger dslrBooth,
khoá quy thuộc ảnh) và ở tầng cảnh báo. Lô sửa đang chạy đi đúng hướng, nhưng có **bốn chỗ chưa đủ
hoặc sai**. Cần sửa thiết kế bốn chỗ này trước khi gộp:

1. **D4 (Lane O) như đang viết sẽ làm poller kẹt vĩnh viễn.**
   - Cơ chế: khi cửa sổ chồng 10 phút chứa từ 50 dòng trở lên (giờ cao điểm check-in), `LIMIT 50`
     mỗi nhịp trả lại đúng 50 dòng cũ đã xử lý (`isProcessed` bỏ qua). Con trỏ đặt bằng dòng cuối
     của lô (`dbPoller.ts:207-209`), nên nó đứng yên hoặc lùi. Khách mới không bao giờ được đọc tới.
   - Bẫy định dạng: con trỏ là chuỗi `YYYY-MM-DD HH:MM:SS.ffffff`, so bằng phép so chuỗi. Nếu trừ
     10 phút bằng `Date`/`toISOString()`, kết quả có dạng `…T…Z`. Khi đó `' ' < 'T'` khiến mọi dòng
     cùng ngày bị loại.
   - Đối chiếu "hằng ngày" thì quá muộn với khách đang đứng ở sự kiện.
   - Đề xuất: giữ truy vấn tiến, chuyển sang keyset; thêm một truy vấn quét cửa sổ **không LIMIT**
     mỗi 60 s, tự nạp dòng thiếu và cảnh báo (A4).
2. **K2 (Lane Q) phụ thuộc vào một trường chưa ai từng thấy.**
   - Nó chỉ chạy khi payload `file_upload` có đường dẫn `\Prints\`. Trong code (`onFileUpload`) chỉ
     đọc `param2`/`param3`, và MEA-02 vẫn `CHƯA ĐO` (`.planning/phases/13-operator-gate/13-MEASUREMENTS.md:25-27`).
   - Nếu dslrBooth không gửi đường dẫn đó, K2 không làm gì và X2 (B nhận ảnh của A) vẫn mở nguyên.
   - Kể cả khi có đường dẫn, K2 chỉ từ chối ảnh lệch: ảnh của A bị bỏ đi thay vì trả về cho A.
   - Đề xuất: đo MEA-02 ngay. Từ Lane A, log Agent đã in tên các khoá param, nên một lượt chụp là đủ.
     Có `param1` thì làm PHO-01 thật (tra slot theo stem, không theo `jobId`). Không có thì làm
     PHO-02 và giữ ảnh không rõ chủ cho operator quyết (A2).
3. **K4 (Lane Q) không đóng X7.**
   - Cổng `received_at ≥ kích hoạt sự kiện` chặn được backlog cũ. Nhưng check-in **hôm nay** của
     một sự kiện khác trong `ets_web` vẫn có `received_at` mới, nên vẫn được gọi tên lên booth.
   - Job bị cổng chặn thì nằm `queued` mãi mà không ai biết.
   - Đề xuất: phạm vi sự kiện phải nằm ở VIEW (thêm cột `event_id`; đây là đổi VIEW trong schema
     `photobooth`, không ghi vào `ets_web`), kèm cảnh báo cho job bị chặn (A5).
4. **K9/D6 (Lane Q) vẫn đánh rớt khách khi dslrBooth sai cấu hình.**
   - Đưa `Incorrect password`/`ECONNREFUSED` vào nhánh "busy" thì mỗi khách vẫn bị `failed` sau
     8 lần từ chối (`queueService.ts:893-898`). Lỗi cấu hình phải dừng cả hàng và cảnh báo, không
     tính cho khách nào.
   - Lỗi có ngay hôm nay: câu NAK `'a local session started while waiting for the start screen'`
     (`dslrbooth-agent/src/commands.ts:117`) không khớp regex (`queueService.ts:891`). Tức là khi
     một walk-up chiếm booth, khách đang trong hàng bị trừ một lượt.
   - [DB] 30 job production ở trạng thái `failed`, 29 trong đó vì `agent_nak`: 22 lần "not on the
     start screen", 2 lần `Incorrect password`, 1 lần `ECONNREFUSED`, 1 lần `Cannot GET /api/start`,
     4 lần không có lý do.

**Năm việc ưu tiên** (chi tiết ở Phần C):

1. **Cảnh báo phải tới được một người thật.**
   - Cron `/health` (K3) phải báo cả khi `curl` thất bại, và chỉ báo khi tập cảnh báo thay đổi (không
     gửi lại mỗi 5 phút cùng một cảnh báo vĩnh viễn).
   - Cộng một dead-man's switch ngoài host: ping kiểu healthchecks.io mỗi khi `/health` = ok.
2. **Đo MEA-02 trên booth thật**, rồi chọn PHO-01 hay PHO-02. Việc này quyết định đóng X2/X3/X4.
3. **Sửa thiết kế D4** (mục 1 ở trên) trước khi Lane O viết mã.
4. **Phạm vi sự kiện ở VIEW** (X7), cộng đo quy trình bán vé (S3).
5. **Backup ra ngoài host** cho cả SQLite và ảnh local (Litestream, hoặc rsync bản `VACUUM INTO`),
   cộng cảnh báo khi đĩa gần đầy.

---

## Phần A — từng lỗ

Các lỗ trùng giữa hai audit được gộp lại (ví dụ S1 = X1 = K1 = D1). Mỗi mục:
- **Bối cảnh**
- **Còn thật không**
- **Nghiên cứu**
- **Đề xuất**
- **Fix đang làm**
- **Rủi ro còn lại**
- **Nghiệm thu**

### A1. S1/X1 — walk-up sau một job `no_photo` gửi ảnh người lạ cho khách cũ (K1/D1)

- **Bối cảnh.** Agent giữ `activeJobId` sau khi phiên kết thúc. Nó chỉ xoá khi lệnh lỗi
  (`dslrbooth-agent/src/commands.ts:116,123,141`; `agent.ts:272` đóng dấu jobId lên mọi event).
  Slot `resolved` mà `photo_url IS NULL` vẫn nhận ảnh giao muộn (`localStore.ts:2196` ở HEAD).
- **Còn thật không.** [mã] Có, ở HEAD.
  - Khả năng: trung bình. [DB] 12/49 slot là `resolved` không ảnh (6 với `approved_by` NULL, 5 qua
    grace, 1 qua printing).
  - Tác động: rất cao — ảnh chân dung người lạ được gửi tự động.
  - Phát hiện: im lặng.
- **Nghiên cứu.** Đây là mẫu "niêm phong aggregate đã đóng": một job terminal không được nhận thêm
  dữ kiện nào làm đổi chủ dữ liệu.
- **Đề xuất.** Giữ K1 như Lane Q đã viết. Trong `sessionAckedFromEvent`, khi job terminal và booth
  trống thì gọi `sealPendingPrint`; predicate có thêm `approved_by IS NOT 'sealed'`
  (`80ca818`: `queueService.ts:635-638`, `localStore.ts:2196,2201-2209`). Ảnh bị từ chối được chuyển
  sang walk-in, không mất.
- **Fix đang làm.** **Đủ cho đúng kịch bản X1, với điều kiện `session_start` của walk-up tới được
  server.** Hai chỗ hở:
  - Nếu trigger `session_start` của walk-up bị rơi (Agent đang khởi động lại — xem A8) thì không
    niêm phong được. Nếu sau đó `file_upload` mang tag A tới, A vẫn nhận ảnh. Chỉ PHO-01 (A2) đóng
    được nhánh này, vì một composite không có slot nào thì không thể là của A.
  - Ảnh tới qua cửa giao muộn hôm nay chỉ có một dòng `warn` (`queueService.ts:1661`). Nên đếm nó
    vào `/health` để giao muộn lộ ra trong cảnh báo đẩy.
- **Rủi ro còn lại.** Thấp sau A2. Không có PHO-01 thì vẫn còn đúng nhánh "session_start rơi".
- **Nghiệm thu.**
  - Test `queue-photo-attribution.test.ts` của Lane Q (đã có).
  - Trên booth: kết thúc job A `no_photo` (tắt mạng upload), bấm walk-up trên dslrBooth, rồi bật
    mạng. Kết quả đúng: A không có notification, `event_photo` có một dòng `WALKIN-*`, log có
    `Late delivery for … sealed`.

### A2. X2/X3/X4 — `file_upload` gán theo `jobId` do Agent đóng dấu (K2/D2, PHO-01/02, MEA-02)

- **Bối cảnh.** `onFileUpload` tra slot bằng `jobId` của frame (`queueService.ts:1617`). Upload
  của A có thể tới muộn, sau khi Agent đã đóng dấu `activeJobId = B`.
  - Tài liệu của chính dự án ghi rằng dslrBooth có hàng đợi upload bền, tự thử lại, và có thể chờ
    tới "30 phút" (`.planning/REFERENCE-dslrbooth-lumabooth-2026-10-02.md:186-200`). Nên cửa sổ trộn
    ảnh không phải vài giây mà là cả một chuỗi khách.
  - X3: ảnh retake đã bị loại về muộn và được ghi vào slot của lần chụp sau.
  - X4: `file_upload` không có `jobId` trong khi booth đang buộc job (Agent vừa khởi động lại) bị bỏ
    mà không có `warn` (`queueService.ts:1255-1259`).
- **Còn thật không.** [mã] Có, ở HEAD.
  - Khả năng: trung bình, cao hơn khi mạng ở địa điểm chập chờn.
  - Tác động: rất cao (X2), thấp (X3: ảnh của chính khách), trung bình (X4: mất ảnh).
  - Phát hiện: A nằm trong số đếm "slot resolved không ảnh" (kéo). B nhận nhầm thì im lặng.
- **Nghiên cứu.**
  - [nguồn] Tài liệu Lumasoft: `file_upload` có `param1=file`, `param2=url`, `param3=file_type`,
    `param4=album_name`. Ví dụ trong tài liệu cho `param1` là đường dẫn cục bộ
    (https://support.lumasoft.co/en/articles/12831651-triggers-webhooks-and-api).
  - Tài liệu không cam kết `param1` là composite trong `\Prints\` khi `param3=print`.
  - [mã] Agent chuyển mọi khoá query dạng chuỗi (`triggers/server.ts:70-75`), và từ Lane A log cả
    tên khoá (`:79`). MEA-02 vì vậy đo được từ log Agent thường, không cần bản build riêng.
- **Đề xuất.** Hai nhánh, chọn theo kết quả MEA-02.
  - **Nếu `param1` là đường dẫn `\Prints\` (PHO-01 thật):**
    - Tra slot bằng stem trên mọi `pending_print`, không theo `jobId`: một câu
      `SELECT jobId FROM pending_print WHERE composite_path…` trong cửa sổ 1 h, so stem trong JS.
    - Tìm được slot thì ghi vào slot đó: chủ thật nhận ảnh, giao muộn qua cửa `resolved`/sealed như A1.
    - Không tìm được thì là walk-in.
    - Đóng X1-nhánh-hở, X2, X3, X4 trong một chỗ. Công: S-M.
  - **Nếu không có `param1` (PHO-02):**
    - Agent xoá `activeJobId` khi `session_end` (một dòng ở `agent.ts:230-232`, cài lại booth). Upload sau
      `session_end` tới không có `jobId`, và server từ chối giao cho khách nào.
    - Còn một khe: upload của A tới **sau** `start_session` của B. Server không phân biệt được với
      upload của B. Phương án nhỏ nhất không đoán mò: slot nào vừa nhận ảnh mà đang có một slot cũ
      hơn (≤ 30 phút) `resolved` không ảnh, chưa niêm phong, thì đánh dấu "chủ không rõ". Không gửi
      tự động; `/health` cảnh báo; operator chọn qua cửa operator đã có.
    - Đổi lại, "gửi nhầm" thành "gửi chậm, có người duyệt", và chỉ xảy ra khi upload đang ùn.
  - Một hướng thứ ba cần đo: URL `og:image` của fotoshare có chứa stem tên file gốc không. Nếu có,
    server so được mà không cần `param1` [suy luận].
- **Fix đang làm.** **K2 (`6cdb5bb`) chưa đủ.**
  - (a) Nó là no-op nếu payload không có `\Prints\`: `extractCompositePath` rơi về param cao nhất,
    tức URL hoặc `'print'`, nên regex `\Prints\` không khớp (`queueService.ts:678-702`).
  - (b) Nó tra slot theo `jobId` rồi **từ chối** khi lệch, nên ảnh của A bị bỏ dù server biết nó
    thuộc composite của A.
  - (c) Nó bỏ qua khi `pending.compositePath` rỗng.
  - Giữ K2 như một bước đệm an toàn (không gây hại), nhưng **không được đánh dấu C4′/X2 là đã đóng**
    trước khi có MEA-02.
- **Rủi ro còn lại.**
  - Với PHO-01: chỉ còn khi dslrBooth đặt trùng stem cho hai composite (gần như không xảy ra, stem
    là timestamp).
  - Với PHO-02: còn độ trễ cho operator, và khả năng hàng upload của dslrBooth không theo thứ tự
    FIFO (phải đo).
- **Nghiệm thu.**
  - **MEA-02** (đo trên booth): một lượt chụp layout thật, chép dòng `Trigger received: file_upload
    [...]` của Agent. Ghi `param1` có hay không, và có trỏ vào `\Prints\` khi `param3=print` không.
    Ghi kết quả vào `13-MEASUREMENTS.md` theo năm nhánh đã định.
  - Test đỏ → xanh: A `no_photo`, B dispatch, upload của A mang `jobId=B` → A nhận ảnh, B không.
  - Đo trên booth: tắt mạng, chụp A rồi B, bật mạng → mỗi người nhận đúng ảnh của mình, hoặc (với
    PHO-02) thấy cảnh báo "chủ không rõ".

### A3. Mới — người lạ bấm booth trong cửa sổ grace của A (retake mơ hồ)

- **Bối cảnh.** Sau `session_end`, booth vẫn buộc A trong `RETAKE_GRACE_MS` = 20 s (`config.ts:230`).
  Một `session_start` mang `jobId = A` trong lúc đó được coi là retake (`queueService.ts:605-615`).
  `processing_start` sau đó ghi đè slot của A (`:766-778`).
- **Còn thật không.** [mã] Có.
  - Khả năng: thấp. TV đang gọi khách kế tiếp, cửa sổ chỉ 20 s.
  - Tác động: rất cao — A nhận ảnh người lạ.
  - Phát hiện: im lặng.
- **Nghiên cứu.** `07-EVIDENCE §D` (dẫn ở `queueService.ts:574-582`): retake là một phiên dslrBooth
  mới, không có dấu hiệu nào phân biệt nó với một người khác bấm.
- **Đề xuất.** Không có cách đóng rẻ. Chỉ làm cho lộ ra:
  - Đếm retake mỗi job vào `logSessionSummary` (đã có `attemptsForSummary`, `:826,853`).
  - Ghi rõ trong runbook: thao tác "chụp lại" cần operator đứng cạnh.
  - Nếu muốn đóng hẳn: đòi cửa `printing` (khách tự bấm in) và bỏ grace. Đó là quyết định sản phẩm,
    không phải sửa lỗi.
- **Fix đang làm.** Không có.
- **Rủi ro còn lại.** Thấp, được ghi nhận và chấp nhận.
- **Nghiệm thu.** Không áp dụng. Chỉ cần runbook có ghi.

### A4. S3 + 1a-ii + 1a-iii — mép nguồn: dòng hiện ra muộn, trùng mốc ở ranh giới LIMIT, dòng hỏng (D4)

- **Bối cảnh.** Truy vấn `registered_at > ? ORDER BY registered_at LIMIT 50` (`dbPoller.ts:160`).
  `registered_at` = `DATE_FORMAT(a.created_at, '%Y-%m-%d %H:%i:%s.%f')`, tức một **chuỗi**. VIEW lọc
  `t.status='valid' AND o.status='completed'` (`docs/migrations/06-registrations-view.sql:29,44`).
  Dòng hỏng bị bỏ mà con trỏ vẫn tiến (`dbPoller.ts:176-179`).
- **Còn thật không.** [mã] Cả ba còn.
  - [DB] `registered_at` thật có micro-giây (`.997761`…). Có đúng 1 cụm trùng (3 dòng
    `2026-08-06T10:30:00.000Z`, dữ liệu nhập tay). Trùng mốc ở ranh giới LIMIT vì vậy hiếm, nhưng
    probe toàn VIEW (`viewHealthProbe.ts:145-162`) sẽ báo động mãi vì cụm đó [suy luận].
  - Dòng hiện ra muộn có ba nguồn có thể, đều chưa đo:
    - (i) vé hoặc đơn chuyển sang `valid`/`completed` sau khi check-in;
    - (ii) app check-in offline đồng bộ sau, với `created_at` là giờ của máy quét;
    - (iii) transaction MySQL commit chậm hơn một dòng có mốc muộn hơn.
  - Khả năng: thấp đến trung bình. Tác động: cao — khách không bao giờ vào hàng. Phát hiện: im lặng.
- **Nghiên cứu.**
  - [nguồn] Cursor tăng dần bỏ vĩnh viễn những dòng có cursor nhỏ hơn mức đã lưu, nên Airbyte so `>=`
    và chấp nhận trùng (https://docs.airbyte.com/platform/using-airbyte/core-concepts/sync-modes/incremental-append).
  - [nguồn] Fivetran đọc lại một cửa sổ chồng khoảng 1 h mỗi lần đồng bộ để bắt dòng tới muộn
    (https://support.fivetran.com/hc/en-us/community/posts/38277616619927).
  - [nguồn] dbt khuyên dùng lookback (https://docs.getdbt.com/best-practices/materializations/4-incremental-models).
  - Mẫu chuẩn: keyset `(ts, id)` để không mất dòng trùng mốc, cộng quét lại theo khoá chính để bắt
    dòng muộn.
  - [nguồn] Binlog CDC (Debezium cần `SELECT, RELOAD, SHOW DATABASES, REPLICATION SLAVE, REPLICATION
    CLIENT` và `binlog_format=ROW` —
    https://debezium.io/documentation/reference/stable/connectors/mysql.html) **không hợp ở đây**:
    - Binlog ghi thay đổi trên bảng gốc, không đi qua VIEW [suy luận]. Nên phải cấp quyền đọc bảng gốc
      `ets_web` và viết lại bộ lọc phía mình.
    - `RELOAD` cho phép `RESET MASTER`/`FLUSH` — không ghi dòng nào nhưng phá được server
      (https://dev.mysql.com/doc/refman/8.0/en/privileges-provided.html).
    - Chủ DB phải đổi cấu hình server.
    - Không phải "ghi" theo nghĩa hẹp, nhưng vượt ranh giới "chỉ đọc qua VIEW". Loại.
- **Đề xuất.** Thay D4 bằng hai truy vấn. Công: S-M.
  1. **Truy vấn tiến (độ trễ thấp):** keyset `WHERE registered_at > ? OR (registered_at = ? AND id > ?)
     ORDER BY registered_at, id LIMIT 50`. Con trỏ lưu cả `id`, vẫn ở `db_poll_cursor`. Đóng 1a-ii
     tận gốc và bỏ được probe ordering.
  2. **Quét cửa sổ (đúng đắn):** mỗi 60 s, `SELECT id, … FROM registrations WHERE registered_at >= ?`,
     **không LIMIT**.
     - Cận dưới là `max(lúc kích hoạt sự kiện, now − 24 h)`, tính trong MySQL hoặc format đúng dạng
       chuỗi của VIEW.
     - Mỗi `id` chưa có trong `processed_id` thì `ingestRegistration` như cũ, cộng `warn` "late row"
       và một bộ đếm bền. `/health` cảnh báo khi bộ đếm > 0 trong cửa sổ.
     - Chi phí như một nhịp poll, vì VIEW có `ROW_NUMBER()` nên mỗi lần đọc đã quét hết.
  3. Dòng hỏng (1a-iii): đưa vào `/health` như một cảnh báo, không chỉ `warn`.
- **Fix đang làm.** **D4 của Lane O sai về thiết kế** (Tóm tắt, mục 1):
  - Chồng cửa sổ + `LIMIT 50` + con trỏ = dòng cuối lô → kẹt hoặc lùi khi ≥ 50 dòng trong 10 phút.
  - Có bẫy định dạng chuỗi khi trừ 10 phút.
  - "Đối chiếu hằng ngày chỉ log" thì phát hiện một khách sau khi sự kiện đã xong, và không tự sửa.
- **Rủi ro còn lại.**
  - Dòng muộn hơn cửa sổ quét (> 24 h hoặc trước lúc kích hoạt sự kiện) chỉ được cảnh báo, không nạp.
  - Retention xoá `processed_id` theo `received_at` (`localStore.ts:1557`). Nếu `RETENTION_DAYS` nhỏ
    hơn cửa sổ quét, khách cũ sẽ bị nạp lại. Cần assert `RETENTION_DAYS ≥ 2` trong `scripts/retention.ts`.
- **Nghiệm thu.**
  - Test: 60 dòng cùng một phút đều vào hàng. Một dòng có `registered_at` nhỏ hơn con trỏ xuất hiện
    sau vẫn vào hàng trong ≤ 60 s và tăng bộ đếm. Con trỏ không bao giờ lùi.
  - **Đo trên `ets_web` thật (cần chủ DB):**
    - Trong một sự kiện đã qua, đếm vé có `t.updated_at`/`o.updated_at` (hoặc log trạng thái) muộn hơn
      `a.created_at`.
    - Đếm attendance có `created_at` sớm hơn thời điểm insert (nếu có cột audit).
    - Hỏi bên bán vé: có check-in offline không, có thanh toán tại cửa sau khi check-in không.

### A5. X7/C1/K4 — VIEW không có phạm vi sự kiện; 136 job tồn đọng

- **Bối cảnh.** VIEW nạp mọi vé `valid` của toàn `ets_web` (`06-registrations-view.sql:12-45`).
  `active_event` chỉ có `event_id` và `updated_at` (`localStore.ts:831-835`).
- **Còn thật không.** [DB] 136 job `queued`. [mã] Chưa có cổng nào.
  - Khả năng: cao nếu `ets_web` chạy nhiều sự kiện.
  - Tác động: gọi tên người lạ lên TV, chụp sai sự kiện, ảnh ghi vào sự kiện đang active.
  - Phát hiện: im lặng.
- **Đề xuất.**
  1. Runbook đánh dấu 136 job `failed`/`stale_backlog` (đã quyết định). Đủ cho phần tồn đọng.
  2. **Thêm cột `event_id` của `ets_web` vào VIEW**: sinh lại từ `registrationsViewSql.ts`, chủ DB
     áp dụng. Đây là DDL của VIEW `photobooth`, không ghi dữ liệu `ets_web`.
  3. Poller lọc `WHERE event_id = ?` theo một trường mới trên sự kiện CMS ("mã sự kiện nguồn").
     Chưa đặt trường đó thì không nạp gì, và `/health` cảnh báo.
  - Công: M. Phụ thuộc chủ DB.
- **Fix đang làm.** **K4 chưa đủ.**
  - Nó chặn theo thời điểm nạp, không theo sự kiện: check-in cùng ngày ở phòng khác vẫn lọt.
  - Job bị chặn ở lại `queued` vĩnh viễn, không cảnh báo. Đổi sự kiện nhầm trên CMS là khách hợp lệ
    bị kẹt.
  - Nếu vẫn làm K4 như một lớp phụ, phải thêm cảnh báo `/health` "N job queued bị cổng sự kiện chặn".
    Hoặc tốt hơn, đóng chúng `failed` với `stale_queue_expiry` (QUE-05) để thấy được.
- **Rủi ro còn lại.** Hết khi VIEW có `event_id`. Trước đó, X7 vẫn còn mỗi khi `ets_web` có hai sự
  kiện cùng ngày.
- **Nghiệm thu.**
  - **Đo:** `SHOW COLUMNS FROM ets_web.event_manager_attendance` / `ticketing_ticket` (chủ DB) để tìm
    khoá sự kiện.
  - Test: hai dòng thuộc hai `event_id` khác nhau → chỉ dòng của sự kiện active vào hàng.

### A6. S7/X8 — `/on-register` gộp hai vé cùng email (K13/D8)

- **Còn thật không.** [mã] Có, `localStore.ts:1084-1096`. Chỉ ảnh hưởng nếu đường webhook còn bên gửi
  (chưa biết, `.env` không đọc).
- **Đề xuất.** Bỏ nhánh email/phone như Lane Q đã định. Dedupe theo `id` là khoá idempotency đúng
  (https://microservices.io/patterns/communication-style/idempotent-consumer.html).
- **Fix đang làm.** **Đủ.**
- **Nghiệm thu.** Test của Lane Q: hai vé cùng email → hai job.

### A7. S6/M10 — lỗi cấu hình dslrBooth tiêu lượt retry của khách (K9/D6)

- **Bối cảnh.** Chỉ ba mẫu câu được miễn retry (`queueService.ts:891`). Nhánh "busy" vẫn đánh
  `failed` một khách sau 8 lần (`:893-898`).
- **Còn thật không.** [DB] 29 job `failed` vì `agent_nak` (đã liệt kê ở Tóm tắt). [mã] Câu
  `commands.ts:117` không khớp regex, nên walk-up chiếm booth là khách trong hàng bị trừ lượt.
- **Đề xuất.** Ba nhóm, đúng BTH-03 (`.planning/REQUIREMENTS.md:190`). Công: S.
  - **Booth tạm bận** (start screen, in progress, local session started, disconnected while waiting):
    requeue miễn phí như hiện nay.
  - **Lỗi cấu hình hoặc hạ tầng** (`Incorrect password`, `ECONNREFUSED`, `Cannot GET /api/start`,
    `Invalid JSON response`):
    - `requeueNoRetry`, không tăng `busyNakCounts`.
    - Giữ cả hàng (`dispatchHoldUntil` 60 s, lặp lại).
    - Cảnh báo `/health` "dslrBooth từ chối vì cấu hình: <lý do>" với `ack_error_message` đã lưu.
    - Không khách nào bị `failed`.
  - **Không rõ:** tính retry như cũ.
  - Contract test import hằng chuỗi từ Agent (như Lane Q định).
- **Fix đang làm.** **Chưa đủ** — đưa vào nhánh busy thì vẫn fail khách sau 8 lần. Phải thêm câu
  `commands.ts:117` vào nhóm miễn.
- **Rủi ro còn lại.** Chuỗi lỗi mới chưa biết rơi vào nhóm "không rõ" và vẫn tốn retry. Cảnh báo D6
  "job failed trong cửa sổ" bắt được nó.
- **Nghiệm thu.**
  - Test: 20 NAK `Incorrect password` liên tiếp → 0 job `failed`, có cảnh báo.
  - Booth: đổi mật khẩu API sai trong 5 phút có hàng chờ → không khách nào `failed`, cảnh báo đẩy tới.

### A8. S4 — trigger tới khi Agent không chạy; outbox `append` ném (D10, mới N5)

- **Bối cảnh.**
  - Trigger là HTTP GET loopback, không bền (`triggers/server.ts:68-82`).
  - Nếu `outbox.append` ném (đĩa đầy, file bị khoá), thì `ws.send` ngay sau đó **không chạy**
    (`agent.ts:276-277`). Middleware lỗi vẫn trả 200 cho dslrBooth (`triggers/server.ts:93-96`).
    Event mất hẳn, kể cả khi WS đang tốt.
- **Còn thật không.** [mã] Có.
  - Khả năng: trung bình (Electron bị đóng, PC khởi động lại).
  - Tác động: trung bình — khách đang chụp thành `no_photo` hoặc timeout.
  - Phát hiện: im lặng ở server.
- **Nghiên cứu.**
  - [nguồn] Tài liệu Lumasoft không nói gì về retry hay timeout của trigger. Coi như "bắn rồi quên"
    (https://support.lumasoft.co/en/articles/12831651-triggers-webhooks-and-api).
  - [nguồn] Local API chỉ có `start/print/share/lockscreen`, không có endpoint lịch sử phiên
    (https://documenter.gw.postman.com/api/collections/5516194/UVRBnmJ5).
  - Thư mục sự kiện có thư mục con cho prints và originals, nhưng tên và cấu trúc không được tài liệu
    hoá (https://support.lumasoft.co/en/articles/12831579-run-slideshow-of-prints-or-photos).
  - Dựng lại sự kiện từ file là khả thi về nguyên tắc nhưng chưa kiểm [suy luận].
- **Đề xuất.**
  1. **Agent: gửi kể cả khi không ghi được outbox.** `try { outbox.append } catch { log error }`
     rồi vẫn `ws.send`. Mất tính bền khi mất điện, nhưng không mất event sống. Công: S, cài lại booth.
  2. **Server: cảnh báo đẩy khi Agent offline mà đang có việc.** `/health` warning khi
     `!agentOnline` liên tục > 2 phút **và** (booth không IDLE hoặc có job `queued` của sự kiện
     active). Đây mới là tín hiệu nguyên nhân; D10 server-half chỉ thấy hậu quả.
  3. Giữ D10 server-half (`session_start` mà 10 phút không có `processing_start`) như tín hiệu phụ.
  4. Dựng lại sự kiện từ thư mục `Prints` (Agent liệt kê file mới khi khởi động): **chưa nên làm**
     trước khi đo tên file và thư mục thật. Nó đưa logic vào Agent, và PHO-01 cùng cảnh báo offline đã
     đủ để biết mất.
  - Phục hồi thủ công: ảnh vẫn có trên dslrBooth và fotoshare. Operator gửi lại qua cửa operator.
- **Fix đang làm.** D10 server-half của Lane O: đủ để thấy hậu quả, thiếu cảnh báo nguyên nhân.
  Lane A không xử lý trường hợp `append` ném.
- **Rủi ro còn lại.** Trigger rơi vẫn rơi, nhưng được cảnh báo trong ≤ 2 phút.
- **Nghiệm thu.**
  - **Đo trên booth:** tắt Agent, chụp một lượt, xem dslrBooth có hiện lỗi hay thử lại không (xem log
    dslrBooth, và bật lại Agent sau 30 s để xem có trigger nào tới bù). Ghi kết quả vào
    `13-MEASUREMENTS.md`.
  - Test Agent: `append` ném → `ws.send` vẫn được gọi.

### A9. S8 — outbox không fsync (D10 Agent-half)

- **Còn thật không.** **Đã đóng** ở `bd15e5b`: open/write/fsync/close (`outbox.ts:34-45`).
- **Nghiên cứu.**
  - [nguồn] `appendFileSync` mặc định không fsync (https://github.com/nodejs/node/blob/main/doc/api/fs.md).
  - [nguồn] libuv trên Windows thực hiện fsync bằng `FlushFileBuffers`
    (https://github.com/libuv/libuv/blob/v1.x/src/win/fs.c), hàm này đẩy bộ đệm xuống thiết bị
    (https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-flushfilebuffers).
    Vài event mỗi phút thì chi phí không đáng kể.
- **Rủi ro còn lại.** Lần tạo file đầu tiên chưa fsync thư mục cha — trên NTFS không đáng kể [suy luận].
  Dòng `_acked` không fsync là có chủ đích.

### A10. 3c — event áp dụng lỗi; event "độc" (D11, mới N6)

- **Bối cảnh.** Handler ném → không có `event_ack` (`agentServer.ts:209-212`). Lane A đã phát lại
  mỗi 60 s (`agent.ts:182-205`).
- **Còn thật không.** [mã] Mất do send bị rơi: **đã đóng** (`bedac29`). Còn lại hai việc:
  - (a) Event độc ném lại mỗi 60 s trong 24 h, chỉ thấy bằng log `error` (kéo). Sau 24 h Agent xoá
    nó và chỉ ghi `warn` trên máy booth (`outbox.ts:56-63`), nên server không bao giờ biết.
  - (b) Phát lại định kỳ có thể đến sau các event mới hơn. Thứ tự chỉ được giữ bằng guard `jobId`/stem,
    vốn đã có cho mọi loại trừ `file_upload` (A2 đóng nốt).
- **Đề xuất.** Bộ đếm RAM `eventApplyFailures` cùng lỗi cuối trong `AgentServer`. `/health` cảnh báo
  khi > 0 trong 15 phút gần nhất. Không cần bền, vì lặp lại mỗi 60 s. Công: S.
- **Fix đang làm.** D11 đủ cho phần gửi lại; thiếu phần phát hiện.
- **Nghiệm thu.** Test: handler ném → `/health` có cảnh báo; lần phát lại thành công → cảnh báo hết
  sau cửa sổ.

### A11. 4b — chốt job qua 4 statement rời (D7)

- **Còn thật không.** [mã] Có ở cửa grace và operator (`queueService.ts:829-847`).
- **Đề xuất.** Bọc trong `store.inTransaction` như Lane Q định. `sendNotification` là `void`: chỉ phần
  `enqueueNotification` đồng bộ nằm trong transaction, phần gửi webhook chạy sau. Cần kiểm lại điều
  này khi review.
- **Fix đang làm.** **Đủ.** Phần side effect (timer, broadcast, `tick()`) không rollback được; đó là
  hạn chế đã biết (`agentServer.ts:202-205`), chấp nhận.
- **Nghiệm thu.** Test của Lane Q: ném giữa chừng → không có ghi nửa vời. Cảnh báo `/health`
  "completed không notification" giữ vai trò lưới an toàn.

### A12. S2/K3 — không ai đọc `/health`; ai canh người canh?

- **Bối cảnh.** Kênh đẩy duy nhất hiện nay là `ViewHealthProbe` (`viewHealthProbe.ts:155-162`).
  Crontab chỉ có backup (đã kiểm `crontab -l`).
- **Còn thật không.** [mã + host] Có. Đây là lỗ biến mọi lỗ "kéo" khác thành im lặng.
- **Nghiên cứu.**
  - [nguồn] healthchecks.io bản miễn phí có 20 check. Không nhận ping trong khoảng hạn + ân hạn thì
    gửi cảnh báo (https://healthchecks.io/pricing/, https://healthchecks.io/docs/).
  - [nguồn] Uptime Kuma có monitor kiểu push tương tự
    (https://torsion.org/borgmatic/reference/configuration/monitoring/uptime-kuma/).
  - Một cron trên cùng host không thể báo khi chính host chết. Chỉ sự im lặng được canh từ bên ngoài
    mới bắt được trường hợp đó [suy luận].
- **Đề xuất.** `scripts/healthAlert.sh` (Lane O) cần năm tính chất:
  1. `curl` lỗi hoặc timeout (service chết, crash loop, PM2 bỏ cuộc) cũng là cảnh báo, không chỉ
     `status != ok`.
  2. Chỉ POST khi tập `warnings` **đổi** (lưu hash vào một file trong `logs/`), cộng một lần nhắc mỗi
     ngày. Không làm vậy thì cảnh báo vĩnh viễn — `failed` notification không có cửa sổ
     (`healthRoute.ts:224-226`), `WEBHOOK_HMAC_SECRET` rỗng (`:214-216`) — sẽ gửi mỗi 5 phút, và
     người nhận sẽ tắt kênh.
  3. Khi `status == ok` thì `curl` ping URL dead-man (biến env mới, ví dụ `HEALTH_PING_URL`). Bên
     ngoài báo khi > 15 phút không có ping. Phủ được host chết, cron chết, mạng chết, và trường hợp
     `ALERT_WEBHOOK_URL` hỏng.
  4. Cảnh báo về những job đã có kết cục kiểu `stale_backlog` thì không được báo lại mỗi ngày. Loại
     `stall_reason='stale_backlog'` khỏi cảnh báo D6.
  5. Gắn kèm phiên bản và host vào nội dung gửi, không có PII (giữ đúng quy tắc của `/health`).
  - Công: S (script + cài cron + tạo check bên ngoài).
- **Fix đang làm.** K3 của Lane O: **chưa đủ nếu chỉ "POST khi status != ok".** Thiếu (1), (2), (3).
- **Rủi ro còn lại.** Người nhận ở `ALERT_WEBHOOK_URL` không đọc. Cần một người trực được chỉ định
  trong giờ sự kiện — đó là việc vận hành, không phải mã.
- **Nghiệm thu.**
  - `pm2 stop mirror-service` → cảnh báo trong ≤ 5 phút, và dead-man báo trong ≤ 20 phút.
  - Một cảnh báo vĩnh viễn → đúng 1 POST, không phải 12 POST mỗi giờ.
  - Tắt host thử nghiệm → bên ngoài báo.

### A13. S5 — đĩa đầy → crash → PM2 bỏ cuộc (K14/D5)

- **Còn thật không.** [mã] Không có `uncaughtException` (`index.ts`). `max_restarts: 10,
  restart_delay: 2000` (`ecosystem.config.js:24-25`). [host] Đĩa dùng 52% hôm nay (`df -h /`).
- **Nghiên cứu.**
  - [nguồn] PM2 chỉ đếm restart "không ổn định" (uptime < `min_uptime`, trong một khung thời gian
    ban đầu). `exp_backoff_restart_delay` nhân 1,5 mỗi lần, trần 15 s, đặt lại sau 30 s ổn định
    (https://pm2.keymetrics.io/docs/usage/restart-strategies/, `lib/God.js` trong
    https://github.com/Unitech/pm2). Tức là crash ngay khi khởi động (đĩa đầy lúc mở DB) mới làm PM2
    bỏ cuộc; crash giữa chừng thì không.
  - [nguồn] `SQLITE_FULL`: SQLite huỷ statement hoặc transaction, DB vẫn nhất quán
    (https://www.sqlite.org/lang_transaction.html). Không mất dữ liệu đã commit.
- **Đề xuất.** K14 như Lane O định, cộng:
  - `/health` cảnh báo khi `fs.statfsSync` của thư mục data còn < 10% hoặc < 2 GB. Node 20 có sẵn
    hàm này, không cần dependency mới.
  - `pm2 startup` + `pm2 save` (K5, ops).
  - Xoay `logs/db-backup.log` (Lane O).
  - Công: S.
- **Fix đang làm.** Đủ cho phần process. Thiếu cảnh báo đĩa — cảnh báo phải tới **trước** khi đầy,
  vì đầy rồi thì `/health` cũng không chạy.
- **Nghiệm thu.**
  - Test cho việc nối handler.
  - Trên host thử: `fallocate` đầy một phân vùng nhỏ chứa `data/` → cảnh báo trước, crash sạch sau,
    PM2 vẫn thử lại; DB `integrity_check` = ok.

### A14. Mục 6 / D9 / K10 — backup cùng đĩa, 12 giờ, ảnh không được backup

- **Còn thật không.** [mã + log] Có: `BACKUP_SAME_DEVICE`, giữ 48 bản (`scripts/backupDatabase.ts:259`).
  `PHOTO_STORE_DIR` không có trong backup.
- **Nghiên cứu.**
  - [nguồn] `VACUUM INTO` cho một snapshot nhất quán (https://www.sqlite.org/lang_vacuum.html). Script
    đã verify bằng `integrity_check` + số dòng + restore drill.
  - [nguồn] Litestream sao chép WAL liên tục (RPO khoảng 1 s) lên S3/SFTP và tự giữ quyền checkpoint
    (https://litestream.io/how-it-works/). Khuyên tắt autocheckpoint của app khi tải ghi nặng
    (https://litestream.io/tips/). v0.5.x (10/2025) đổi sang định dạng LTX, các bản đầu có lỗi
    (https://mtlynch.io/notes/hold-off-on-litestream-0.5.0/).
  - [nguồn] `synchronous=FULL` trong WAL là bền khi mất điện (https://www.sqlite.org/pragma.html).
    Không đổi.
- **Đề xuất (nhỏ nhất, đủ):**
  - Sau `BACKUP_OK`, `rsync` bản mới nhất + `PHOTO_STORE_DIR` + `CMS_UPLOAD_DIR` sang một host hoặc
    bucket khác.
  - Giữ thêm 14 bản hằng ngày.
  - RPO 15 phút là chấp nhận được: phần không tái tạo được trong 15 phút chỉ là trạng thái job của vài
    khách; đăng ký thì tái tạo được từ VIEW qua quét cửa sổ A4.
  - Công: S (ops).
  - Litestream là phương án tốt hơn về RPO, nhưng thêm một daemon và cần chọn phiên bản ổn định. Để
    sau, khi có nhiều sự kiện song song.
- **Fix đang làm.** Không có trong lane nào (ops).
- **Nghiệm thu.** Restore drill **từ host đích**: tải bản backup ngoài host về, khởi động service
  trên đó ở chế độ đọc, số job khớp.

### A15. X9/K6 — Agent thứ hai đẩy Agent thứ nhất

- **Đề xuất.** K6 như Lane O định. Một điểm phải kiểm: Agent thật nối lại sau một kết nối half-open
  bị từ chối tới khi heartbeat cũ quá `HEARTBEAT_TIMEOUT_MS` = 30 s (`config.ts:240`). Chấp nhận
  được, vì booth đã có giữ BUSY và hoãn grace khi offline (`queueService.ts:1532-1538`).
- **Fix đang làm.** **Đủ**, kèm đếm vào `/health`.
- **Nghiệm thu.** Test: hai kết nối cùng token, heartbeat tươi → kết nối hai bị đóng với 4009.

### A16. 4c / X6 — bytes ảnh, `event_photo` khi không có sự kiện active, đổi sự kiện giữa phiên

- **Còn thật không.** [mã] Có, mức thấp:
  - `/health` "completed không event_photo" kiểm có dòng, không kiểm file tồn tại.
  - Không có sự kiện active thì chỉ `warn` (`queueService.ts:1776-1797` ở HEAD trước K8).
- **Đề xuất.**
  - Đưa "chốt khi không có sự kiện active" vào `/health`. Sau A5 điều này gần như không xảy ra, vì
    poller không nạp khi chưa đặt sự kiện.
  - Kiểm file tồn tại trong sweeper ảnh. Công: S.
  - X6: ghi runbook.
- **Fix đang làm.** Không có. K8 chỉ dời mã, không đổi hành vi.

### A17. Mục 5 — webhook giao ảnh: at-least-once, receiver phải dedupe (K12)

- **Còn thật không.** [mã] Có thể gửi trùng khi crash sau 200 và trước `delivered`
  (`notificationService.ts:137-145`).
- **Nghiên cứu.** [nguồn] Relay kiểu outbox "có thể gửi hơn một lần", nên consumer phải idempotent
  (https://microservices.io/patterns/data/transactional-outbox.html).
- **Đề xuất.** K12 (ký HMAC) cộng header idempotency cố định theo `jobId` (cùng cơ chế `webhook-id`
  của `webhookAuth.ts`), và ghi vào `DEPLOYMENT.md` rằng receiver phải dedupe theo header đó. Công: S.
- **Fix đang làm.** K12 đủ cho chống giả mạo. Thiếu tài liệu hoá hợp đồng dedupe.

### A18. Retention so với cửa sổ đối chiếu

- **Còn thật không.** [mã] Retention xoá `registration` và `processed_id` theo `received_at`
  (`localStore.ts:1530-1557`), kể cả job còn `queued`.
- **Đề xuất.**
  - `RETENTION_DAYS` phải ≥ 2 (lớn hơn cửa sổ quét A4); assert trong `scripts/retention.ts`.
  - Không xoá job còn `queued`: thêm điều kiện vào truy vấn hoặc dry-run phải báo chặn. Công: S.

### A19. Agent bản Rust đang viết song song

- **Bối cảnh.** Worktree `worktree-agent-a3b8e8a37ebdc5ce9` có bản Agent bằng Rust, đã port K11,
  fsync outbox và phát lại 60 s (`89e8858`).
- **Rủi ro.** Mọi sửa phía Agent ở kế hoạch này phải làm ở **cả hai** bản, và test chống trôi câu NAK
  (A7) phải trỏ vào bản sẽ ship. Các sửa đó gồm: PHO-02 xoá `activeJobId` ở `session_end`, gửi kể cả
  khi `append` ném. Nếu không, đổi Agent là âm thầm đổi chính sách retry ở server.

### Các mục đã đóng, không cần làm thêm

X10/X9 (replay rơi vào job khác, trừ `file_upload`), X11 (late ack), X12 (requeue cùng `jobId`),
X13 (walk-in trùng), X14 (gửi lại từ CMS), X4/X5 (trang `/status`, TV hiện khách kế tiếp), 1a-v
(MySQL sập), 1c (crash giữa ingest và `setCursor`) — bằng chứng như hai audit, em không thấy thay đổi
ở HEAD.

---

## Phần B — bảo đảm dữ liệu khách đầu-cuối (sau khi xong kế hoạch)

| # | Bất biến | Cơ chế giữ | Cảnh báo khi vỡ |
|---|---|---|---|
| I1 | Mọi đăng ký có trong VIEW của sự kiện active, với `registered_at` trong 24 h qua, **có job trong ≤ 60 s, hoặc đã có cảnh báo** | Keyset tiến + quét cửa sổ không LIMIT (A4); ingest nguyên tử (`localStore.ts:1173-1183`) | `/health` "late row ingested", "malformed row", "poller failing"; đẩy qua cron (A12) |
| I2 | Không job nào của sự kiện khác được gọi lên booth | VIEW có `event_id` + poller lọc (A5) | `/health` khi chưa cấu hình mã sự kiện nguồn |
| I3 | Mỗi job đi tới một kết cục `completed`, `no_photo` hoặc `failed` trong thời gian hữu hạn, và **mọi `failed`/`no_photo` đều được cảnh báo** | `busyTimer`, grace, `SESSION_TIMEOUT_MS`, QUE-05 | `/health` "failed trong cửa sổ" (D6), "slot resolved không ảnh", job kẹt |
| I4 | Lỗi cấu hình booth không làm `failed` khách nào | Ba nhóm NAK + giữ hàng (A7) | `/health` "dslrBooth từ chối vì cấu hình" |
| I5 | **Một ảnh chỉ được gắn vào job mà chính phiên của nó tạo ra composite đó**; nếu không xác định được thì không gửi | PHO-01 (stem) hoặc PHO-02 + "chủ không rõ" (A2); niêm phong sau walk-up (A1) | `/health` "upload chủ không rõ", "upload bị từ chối"; walk-in vẫn lên tường |
| I6 | Mỗi event booth đã được dslrBooth bắn khi Agent đang chạy sẽ được áp dụng đúng một lần, hoặc lộ ra | Outbox fsync + gửi kể cả khi `append` ném + phát lại 60 s + dedupe `event_id` cùng transaction | `/health` "event application failed" (A10) |
| I7 | Event bắn lúc Agent **không** chạy không được khôi phục, nhưng được biết trong ≤ 2 phút | — | `/health` "Agent offline khi có việc" (A8) |
| I8 | Mọi job `completed` có notification, và mỗi notification được giao ít nhất một lần, hoặc `failed` có cảnh báo | Finalize trong transaction (D7), lease, retry; receiver dedupe theo header | `/health` "completed không notification", "notification failed" |
| I9 | Mất host hoặc đĩa thì mất tối đa 15 phút trạng thái, không mất ảnh | Backup + rsync ra ngoài host (A14) | Cron báo khi backup hoặc rsync không `OK`; dead-man |
| I10 | **Mọi cảnh báo ở trên tới được một người trong ≤ 20 phút, kể cả khi service, cron hoặc host chết** | Cron health-alert (gộp theo thay đổi) + dead-man ngoài host (A12) | Bên ngoài: hết hạn ping |

---

## Phần C — lộ trình ưu tiên

| ID | Việc | Ai làm | Công | Phụ thuộc |
|---|---|---|---|---|
| R1 | Sửa thiết kế D4 trong prompt Lane O: keyset + quét cửa sổ 60 s không LIMIT, tự nạp + đếm + cảnh báo; test 60 dòng/phút và dòng muộn | code (Lane O) | S-M | — |
| R2 | Health-alert: báo khi curl lỗi, gộp theo hash, nhắc hằng ngày, ping dead-man; cài cron; tạo check healthchecks.io | code + ops | S | Lane O K3 |
| R3 | **MEA-02**: một lượt chụp thật, đọc dòng `Trigger received: file_upload [...]` | đo trên booth | S | Agent đã có Lane A |
| R4 | PHO-01 (tra slot theo stem) **hoặc** PHO-02 + "chủ không rõ" tuỳ R3; giữ K2 như bước đệm, không đánh dấu C4′ đã đóng | code (Lane Q tiếp) | S-M | R3 |
| R5 | Ba nhóm NAK: lỗi cấu hình giữ hàng + cảnh báo, không fail khách; thêm câu `commands.ts:117`; contract test | code (Lane Q) | S | — |
| R6 | Gỡ 136 job (`stale_backlog`), loại khỏi cảnh báo D6 | ops + code (một điều kiện) | S | — |
| R7 | Tìm khoá sự kiện trong `ets_web`; thêm `event_id` vào VIEW; poller lọc theo mã sự kiện nguồn; cảnh báo khi chưa đặt | đo trên DB + chủ DB + code | M | Chủ DB |
| R8 | Đo dòng hiện ra muộn trên `ets_web` (vé/đơn đổi trạng thái sau check-in, check-in offline) | đo trên DB | S | Chủ DB |
| R9 | Cảnh báo "Agent offline khi có việc" + "event application failed" | code (Lane O) | S | — |
| R10 | Agent: gửi kể cả khi `append` ném; (nếu R3 = không có path) xoá `activeJobId` ở `session_end` — cả bản TS lẫn Rust | code Agent + cài lại booth | S | R3, A19 |
| R11 | Đo dslrBooth khi trigger thất bại (tắt Agent 30 s trong một lượt) | đo trên booth | S | — |
| R12 | Cảnh báo đĩa (`statfsSync`), `pm2 startup && pm2 save`, K14 | code + ops | S | Lane O |
| R13 | Backup + ảnh ra ngoài host, giữ 14 bản hằng ngày, restore drill từ host đích | ops | S | Host/bucket đích |
| R14 | D7, K6, K12 (+ header idempotency, tài liệu receiver), K13 — giữ như kế hoạch | code (Lane Q/O) | S | — |
| R15 | Retention: assert `RETENTION_DAYS ≥ 2`, không xoá job `queued` | code | S | R1 |
| R16 | Đếm giao muộn và retake vào `/health` và tóm tắt phiên; runbook về retake có người đứng cạnh | code + tài liệu | S | — |

Thứ tự: R1, R5 (sửa prompt lane trước khi viết mã) → R2, R6 → R3 → R4, R10 → R7, R8 → còn lại.

---

## Không nên làm

- **Broker (RabbitMQ/NATS JetStream/Redis Streams/Postgres SKIP LOCKED): không**, cho mọi lỗ ở trên.
  - Một producer, một consumer, outbox bền phía Agent, consumer idempotent cùng transaction: broker
    không thêm bảo đảm giao nào, chỉ thêm một thành phần phải vận hành và backup
    (https://microservices.io/patterns/communication-style/idempotent-consumer.html,
    https://codeopinion.com/just-use-postgres-as-a-queue/).
  - Từng lỗ:
    - S1/X1–X3 (khoá quy thuộc sai): không.
    - S3 (nguồn không phát sự kiện): không — broker không thấy dòng mà VIEW không trả.
    - S4 (trigger trước Agent): không — dslrBooth không ghi được vào broker.
    - S2 (không ai đọc cảnh báo): không.
    - S5/S6/S7/S8: không.
  - Đáng xem lại chỉ khi có nhiều booth hoặc nhiều consumer cần fan-out.
- **Binlog CDC (Debezium/Maxwell):**
  - Cần quyền đọc bảng gốc, `RELOAD`/`REPLICATION *` và chủ DB đổi `binlog_format`. Maxwell còn cần
    ghi schema `maxwell` (https://maxwells-daemon.io/quickstart/).
  - Phá ranh giới "chỉ SELECT qua VIEW". Quét cửa sổ (A4) đủ ở quy mô vài trăm khách.
- **Đối chiếu VIEW "hằng ngày chỉ log"** như D4 đang ghi: phát hiện sau khi khách đã về.
- **K2 như bằng chứng đã đóng C4′**: nó không đóng nếu không có `param1`.
- **Dựng lại sự kiện từ thư mục `Prints` ở Agent** trước khi đo: thêm logic vào Agent cho một trường
  hợp đã được cảnh báo (A8).
- **Litestream ngay bây giờ**: RPO 15 phút + rsync là đủ. Litestream v0.5 còn mới.
- **Hạ `synchronous` xuống NORMAL để nhanh hơn**: transaction đã commit có thể mất khi mất điện
  (https://www.sqlite.org/pragma.html). Không có lý do hiệu năng nào ở đây.
- **Xoá grace để đóng A3**: đổi trải nghiệm khách. Quyết định sản phẩm, không phải sửa lỗi.

---

## Chưa kiểm tra

- Không chạy test, typecheck hay service. Không gọi `/health` thật. Không đọc `.env`, nên không biết
  `ALERT_WEBHOOK_URL`, `NOTIFY_WEBHOOK_URL`, `NODE_ENV`, và `/on-register` còn bên gửi không.
- Chưa đo trên booth: MEA-02 (`param1`), dslrBooth có thử lại trigger không, thứ tự hàng upload
  (FIFO?), tên và thư mục file `Prints`, URL `og:image` của fotoshare có stem tên file không.
- Chưa đo trên `ets_web`: khoá sự kiện ở bảng nào, vé/đơn có đổi trạng thái sau check-in không,
  `created_at` của attendance lấy giờ server hay giờ máy quét. Không có `SHOW GRANTS`.
- Lane O chưa có mã. Đánh giá D4/K3/K6/K12/K14 là đánh giá **thiết kế trong kế hoạch**, không phải
  mã. K4, D7, K9, K13 của Lane Q cũng chưa có mã (chỉ K1, K2 đã commit).
- Không đọc mã bản Agent Rust ngoài log commit.
- Không có tài liệu chính thức về retry/timeout của trigger dslrBooth, cũng như tên file và thư mục.
  Port 1500 chỉ dựa trên metadata Postman. Ý "binlog không đi qua VIEW" là suy luận, không trích được
  nguồn.
- Không đọc chi tiết `photoAssetStore.ts`, `photoImageSweeper.ts`, `retentionQueries.ts`,
  `mirrorReceiver.ts` ngoài các dòng đã trích.
