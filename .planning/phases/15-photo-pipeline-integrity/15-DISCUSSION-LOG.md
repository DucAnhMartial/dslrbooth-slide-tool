# Phase 15: Photo Pipeline Integrity - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-10-13
**Phase:** 15-photo-pipeline-integrity
**Areas discussed:** Chia nửa theo MEA-02

---

## Cổng vào — không có CONTEXT.md

Hỏi ở `/gsd-plan-phase 15` (bước 4 của workflow), trước phiên này.

| Option | Description | Selected |
|--------|-------------|----------|
| Chạy discuss-phase trước | Chốt 5 câu hỏi mở của `15-RESEARCH.md` vào CONTEXT.md rồi quay lại | ✓ |
| Đi tiếp, không cần context | Planner lập kế hoạch từ research + requirements, mỗi câu mở thành một `checkpoint:decision` | |

**User's choice:** Chạy discuss-phase trước.
**Notes:** `plan-phase` thoát sạch ở bước 4, không viết plan nào, không commit nào.

---

## Chọn vùng để bàn

Bốn vùng được đưa ra, `multiSelect`. Người dùng chọn **một**.

| Option | Description | Selected |
|--------|-------------|----------|
| Chia nửa theo MEA-02 | Phase 15 có nên chia hai nửa như Phase 18 D-01? | ✓ |
| Upload không khớp slot | Ở Nhánh A, upload `print` không khớp stem nào: walk-in, từ chối, hay dấu cũ | |
| Vòng đời bản local | Xoá theo sự kiện (H7), backfill 23 ảnh, predicate sweep khi tải lỗi | |
| Cảnh báo PHO-06 | Gộp hay giữ riêng với OBS-02; câu "wrong customer" sau PHO-01 | |

**User's choice:** chỉ "Chia nửa theo MEA-02".
**Notes:** Ba vùng còn lại được chủ động giao cho planner — ghi ở `### Claude's Discretion` của CONTEXT.md.

---

## Chia nửa theo MEA-02 — câu 1/4: mức chia

| Option | Description | Selected |
|--------|-------------|----------|
| Chia wave trong cùng phase | Như Phase 18 D-01. PHO-03/04/05/06 chạy ngay; PHO-01/02 là wave cuối `autonomous: false` có gate đọc token. Một phase, một VERIFICATION, nửa booth `human_needed` | ✓ |
| Tách thành 15a / 15b | `/gsd-phase --insert` tạo hai phase riêng. Sạch hơn nhưng đổi số phase và bảng Traceability | |
| Một khối, treo cả phase | Không lập kế hoạch gì tới khi đo xong MEA-02. Bốn REQ không phụ thuộc số đo cũng nằm chờ, gồm PHO-03 | |

**User's choice:** Chia wave trong cùng phase → **D-01**.
**Notes:** Dữ kiện đưa ra lúc hỏi — ROADMAP ghi "PHO-03, PHO-04, PHO-05 không đọc số đo nào"; MEA-03 (ROADMAP nói PHO-06 dùng baseline của nó) cũng `CHƯA ĐO`, và research kết luận PHO-06 chạy được mà không cần nó.

---

## Chia nửa theo MEA-02 — câu 2/4: viết wave cuối ở mức nào

| Option | Description | Selected |
|--------|-------------|----------|
| Chỉ viết Nhánh A | Đúng `PROJECT.md` Key Decisions đã khoá. Nếu MEA-02 ra `iii-not-sent` thì replan sang B lúc đó | |
| Viết cả A và B | Hai plan song song, gate chọn nhánh lúc execute. Không phải replan, nhưng một trong hai chắc chắn bị bỏ, và plan B buộc chốt trước việc có bỏ walk-in hay không | ✓ |
| Để trống nửa booth | Chỉ lập kế hoạch PHO-03/04/05/06; PHO-01/02 chờ `--gaps` sau khi đo | |

**User's choice:** Viết cả A và B → **D-02**.
**Notes:** Dữ kiện đưa ra lúc hỏi — ba điểm yếu của Nhánh B theo `15-RESEARCH.md`, nặng nhất là nó không đóng được kịch bản headline của SC1 vì `commands.ts:107` ghi đè nhãn khi dispatch khách B. Lựa chọn này **ép phải chốt** hai câu research cố ý để treo (xem hai mục dưới).

---

## Chia nửa theo MEA-02 — câu 3/4: xung đột walk-in ở Nhánh B

| Option | Description | Selected |
|--------|-------------|----------|
| Bỏ walk-in ở Nhánh B | Từ chối + một dòng log. Đạt SC1 nguyên văn, nhưng mất lại ảnh walk-in thật — sự kiện 2026-08-21 đo được 38/71 composite không gắn được job. Đảo một quyết định Phase 12 đã duyệt | ✓ |
| Giữ walk-in, thu hẹp SC1 | Giữ Phase 12; verification ghi thẳng Nhánh B không đạt vế thứ hai của SC1 | |
| Giữ ảnh, giữ khỏi tường | `event_photo` với cờ `unattributed`, operator duyệt sau trong CMS. Không mất ảnh, không vi phạm SC1 — nhưng là một bề mặt CMS mới (scope creep) | |

**User's choice:** Bỏ walk-in ở Nhánh B → **D-03**.
**Notes:** Trước khi hỏi, đã đọc `queueService.ts:1589-1605` và nói ra sự thật đổi hình dạng câu hỏi: `recordWalkInPhoto` **không** gọi `sendNotification` — ảnh walk-in lên tường dưới tên `Khách vãng lai`, không bao giờ được email/SMS cho ai. Nên "giữ walk-in" là ảnh của A hiện cho cả phòng, không phải gửi nhầm cho một khách có tên — và đó đúng là câu ROADMAP SC1 cấm. `07-CONTEXT.md:93-96` xác nhận cùng điều: *"no NOTIFICATION is ever sent for an unbound session"*. Phương án thứ ba được nêu **kèm cảnh báo scope creep** và bị loại.

---

## Chia nửa theo MEA-02 — câu 4/4: vô hiệu hoá nhãn cũ ở Nhánh B

| Option | Description | Selected |
|--------|-------------|----------|
| Agent xoá trễ, compare-and-clear | Đúng chữ PHO-02. Hẹn N giây sau `session_end`, chỉ xoá nếu nhãn vẫn bằng id lúc đó. Phải build lại exe 43MB | |
| Sửa ở server, không động Agent | Server từ chối `file_upload` mang `jobId` của phiên đã `session_end` quá N giây. Cùng kết quả, không build lại exe — nhưng lệch chữ PHO-02, phải sửa REQ | |
| Cả hai | Hai lớp. Nếu exe cũ chưa kịp cài ở một máy booth thì server vẫn chặn. Tốn cả hai chi phí, hai ngưỡng N phải nhất quán | ✓ |

**User's choice:** Cả hai → **D-04**.
**Notes:** Dữ kiện đưa ra lúc hỏi — upload `print` hợp lệ đã đo tới **sau** `session_end` 0,5 s (`07-EVIDENCE` điểm 14) và ~1 s (job `BZWCWFN6`, comment `sessionEnded()`); và commit `1131153` ghi *"a server fix needs no rebuild+redeploy of the 43MB booth binary"*. Điểm yếu này nặng thêm vì D-03 vừa bỏ walk-in — không còn gì đỡ cho một upload hợp lệ bị rớt nhãn. **N chưa có số đo**; chỉ có hai điểm 0,5 s và ~1 s.

---

## Kết thúc vùng

| Option | Description | Selected |
|--------|-------------|----------|
| Bàn kênh B′ cho Nhánh B | Câu mới mở ra do D-02. So stem `og:image` với `composite_path`, 22/22 khớp. Không nằm trong ROADMAP | |
| Bàn ba vùng còn lại | Upload không khớp slot (A), vòng đời bản local, PHO-06 vs OBS-02 | |
| Viết CONTEXT.md bây giờ | Chốt bốn quyết định; ba vùng còn lại là Claude's discretion, ghi rõ trong CONTEXT.md | ✓ |

**User's choice:** Viết CONTEXT.md bây giờ.

---

## Claude's Discretion

Ba vùng người dùng chủ động không bàn, giao cho planner (chi tiết + khuyến nghị của research ở `15-CONTEXT.md` § Claude's Discretion):

1. Upload không khớp slot nào ở Nhánh A — gồm nhánh con `param1` vắng hẳn, nơi "quay về `jobId` đóng dấu" là mở lại C4′.
2. Vòng đời bản local PHO-03 — xoá theo sự kiện, backfill 23 ảnh cũ, và predicate sweep PHO-04 khi tải bytes lỗi.
3. Cảnh báo PHO-06 so với OBS-02 — gộp hay giữ riêng, và câu "attributed to the wrong customer" hết đúng sau PHO-01 Nhánh A.

## Deferred Ideas

- **Kênh định danh B′** — `15-RESEARCH.md` § Open Questions 2 ghi *"không đưa vào plan nếu chưa được người dùng duyệt"*. D-02 mở lại nó nhưng người dùng không duyệt. Planner không được đưa vào plan.
- **Bề mặt CMS duyệt ảnh `unattributed`** — nêu ở câu 3/4, bị loại vì là khả năng mới.
- **Sao lưu `data/photos` ra đĩa/host khác** — `scripts/backupDatabase.ts` chỉ sao lưu SQLite.
- **Đổi nhà cung cấp sharing** — `PROJECT.md` Out of Scope.
