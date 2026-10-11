---
phase: "19"
slug: "docs-runbook-cleanup"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-10-11"
---

# Phase 19 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Nguồn: `19-RESEARCH.md` § Validation Architecture (dòng 466+). Bảng Per-Task còn
> trống vì plan-phase chạy trước khi task tồn tại — `/gsd-validate-phase` điền sau.

**Phase này khó xác minh hơn một phase mã, không dễ hơn.** Không REQ nào viết mã sản
phẩm, nên không có test hành vi nào để dựa vào; mọi bằng chứng là một **probe đọc nguồn**.
Một cổng `grep` tìm tiêu đề chứng minh rằng tiêu đề tồn tại, **không** chứng minh nội dung
dưới nó là đúng. Đó là khuôn thất bại chính của một phase tài liệu và là lý do mọi probe
dưới đây phải (a) fail-closed và (b) đã được chứng minh đỏ bằng một mutation trên **tài liệu**.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Không có framework cho văn xuôi. Probe là khối `node -e` trong `<verify>` của plan, theo khuôn nhà (`18-06-PLAN.md:303-312`). Sàn hồi quy: vitest 2.1.9 ở cả hai repo |
| **Config file** | Không có (probe tự chứa). `mirror-request/vitest.config.ts` và bản của Agent tồn tại nhưng phase này **không** đổi |
| **Quick run command** | `node <probe>` cho từng REQ (vài giây) |
| **Full suite command** | `npm --prefix mirror-request test` và `npm --prefix dslrbooth-agent test` |
| **Typecheck** | `npm --prefix mirror-request run typecheck`; `npx tsc --noEmit` (Agent) — **chỉ phủ `src/**`** |
| **Sàn hồi quy** | server **116 file / 1367 test**; Agent **23 file / 310 test**; hai `tsc --noEmit` rc 0 (đo 2026-10-09) |
| **`jq`** | **KHÔNG có trên host.** Mọi phép đọc JSON dùng `node -e`. Một probe dùng `jq` là probe sai |
| **Nhiễu đã biết** | Suite server chậm đỏ lẻ tẻ khi host tải đĩa (UAT-PENDING B-4). Chạy lại xanh thì không tính hồi quy |

---

## Evidence Protocol (kế thừa D-05 của Phase 18, sửa cho tài liệu)

Phase 18 sinh năm ca một gate *trông như* bằng chứng mà không phải. Với một phase tài liệu
thì chuỗi đó áp lên **tài liệu**, không lên mã:

1. Lưu bản `HEAD` của file sắp sửa: `git show HEAD:<path> > $SCRATCH/<tên>.head`
2. Phá đúng thứ probe canh — **một mutation trên tài liệu, một lần**. Ví dụ: xoá hàng
   `agent_event_replay` khỏi bảng retention; lật một ô "có tiêu retry"; chèn `8.3.1` vào
   đúng dòng ghi phiên bản pin; đặt lại `0.0.0.0` vào `README.md`
3. Xác nhận đỏ **vì nội dung**, đọc thông điệp lỗi. Đỏ vì file không đọc được, vì
   `TypeError`, hay vì mạng hỏng là probe chưa đúng — nó phải nói `UNOBSERVABLE:` và
   thoát khác 0, và một `UNOBSERVABLE` **không** được tính là đạt
4. Khôi phục bằng `git checkout -- <file>` (không `git stash`)
5. `cmp <file> $SCRATCH/<tên>.head` và `git status --short` rỗng → ghi `RESTORED_CMP_OK`

Chiều ngược lại cũng là lỗi: một probe `grep -c '8\.3\.0' == 0` sẽ **đỏ sai** trên những
file lịch sử phải để yên. Khi probe quá rộng thì **thu hẹp probe**, đừng sửa tài liệu cho
khớp nó (ca 17-05).

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| *(chưa có task — `/gsd-validate-phase 19` điền sau khi plan xong)* | — | — | — | — | — | — | — | — | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

### Req → probe map (từ RESEARCH.md § Validation Architecture)

| Req ID | Hành vi phải đúng | Loại | Probe | Trạng thái probe |
|--------|-------------------|------|-------|------------------|
| DOC-01 (off-booth) | Không tài liệu **sống** nào còn khẳng định `/api/cancel` thuộc v8.2.0; mọi mệnh đề về ngưỡng phiên bản trích v8.3.0 kèm URL + ngày; file lịch sử **không bị sửa** | probe | `vendor-probe` + `doc01-probe` + cổng lịch sử | Wave 0 — draft đã đỏ thử |
| DOC-01 (booth) | Marker `CHƯA ĐO (MEA-01)` được thay bằng phiên bản đã đo | probe | cổng backfill: `13-MEASUREMENTS.md` trường `Phiên bản dslrBooth` khác `CHƯA ĐO` **và** khớp dòng pin trong runbook | **hoãn** — chờ Phase 13 |
| DOC-02 | Cả **8** bảng tăng trưởng có hàng; mọi identifier trích dẫn tồn tại thật trong mã; không còn câu "no retention job" | probe | `doc02-probe` + citation-resolves | Wave 0 — draft đã đỏ thử |
| DOC-03 (off-booth) | Có câu Retake-ON, có câu "vendor không tài liệu hoá", có caveat `RETAKE_GRACE_MS`; dòng pin **là marker**, không phải một số đoán | probe | P5 | Wave 0 — chưa viết |
| DOC-03 (booth) | Dòng pin mang phiên bản đã đo | probe | cùng cổng backfill | **hoãn** — chờ Phase 13 |
| DOC-04 | Bảng có 3 chuỗi chính thức + 4 chuỗi đã đo ở production + các chuỗi do Agent tự phát; cột "có tiêu retry" **khớp regex phân loại thật** ở `queueService.ts:836` | probe | `doc04-probe-core` mở rộng để parse bảng thật | Wave 0 — lõi đã thử |
| DOC-05 | `npm start` rc **1** + in cảnh báo ra stderr + **app không được khởi động** | probe | `doc05-probe` | Wave 0 — **đã mutation-test (RED/GREEN/3 mutant)** |
| WR-06 | Không còn mệnh đề `0.0.0.0` nào trong `dslrbooth-agent/README.md` và `dslrbooth-agent/.planning/requirements.md`; `NFR-3.3` không còn ghi đích "Configurable" | probe | P8 | Wave 0 — chưa viết |
| (hồi quy) | **Không đổi một dòng mã sản phẩm nào**; hai suite xanh ở sàn | diff + suite | P9 | có sẵn |
| (vệ sinh) | Không secret, không PII khách, không `fotoshare.co/i/<code>` trong văn bản runbook mới | probe | P10 | Wave 0 — chưa viết |
| (staleness) | Phase 19 **không chạm** file nào trong `covered_files` của `18-VERIFICATION.md` | probe | P11 | Wave 0 — chưa viết |

---

## Sampling Rate

- **Sau mỗi task commit:** probe của REQ vừa sửa + **P11** (cổng staleness — nó phải chạy ở
  mức task, không mức wave, vì một lần chạm sai file là không hoàn lại được bằng một commit sau)
- **Sau mỗi wave:** toàn bộ probe + P10 + P9 (`git diff` phải không có dòng mã sản phẩm nào)
- **Cổng phase:** hai suite đầy đủ ở sàn (116/1367, 23/310), hai typecheck rc 0, mọi probe xanh,
  `git status --short` chỉ còn hai file GSD ghi
- **Max feedback latency:** vài giây cho một probe; ~70 giây cho suite server

---

## Wave 0 Requirements

- [ ] `doc05-probe` — **đã có và đã mutation-test** (RED/GREEN/3 mutant). Hai bẫy đã biết:
      `server.js` cũng thoát 1 khi `EADDRINUSE` nên **rc 1 một mình không chứng minh gì**;
      và một `npm start` không guard sẽ **thật sự khởi động app** — probe phải từ chối spawn
      ở trạng thái RED
- [ ] `vendor-probe` — đo lại trang release notes của vendor. Nếu không ra mạng thì phải thoát
      `UNOBSERVABLE` và plan DOC-01 **dừng**, không được đi tiếp
- [ ] `doc01-probe` + cổng lịch sử — phân loại **từng file** trong 21 hit, không phải một phép
      đếm tổng. Một cổng `grep == 0` sai ở **cả hai chiều**
- [ ] `doc02-probe` + citation-resolves — mọi hằng số và số dòng trích trong bảng retention phải
      phân giải được trong mã thật
- [ ] `doc04-probe-core` mở rộng — trích regex phân loại thật từ `queueService.ts:836` và so với
      cột "có tiêu retry" của bảng
- [ ] P5 (DOC-03), P8 (WR-06), P9 (no-product-change), P10 (vệ sinh), P11 (staleness) — chưa viết
- [ ] **Một mutation tài liệu cho mỗi probe.** Hiện chỉ `doc05-probe` đã qua bước này
- [ ] Không framework nào cần cài

---

## Manual-Only Verifications

| Behavior | Requirement | Vì sao thủ công | Theo dõi ở |
|----------|-------------|------------------|-----------|
| Phiên bản dslrBooth đang chạy trên máy booth, và trạng thái auto-update | DOC-01, DOC-03 (nửa pin) | Cần một người đọc màn About tại máy booth. **Phase 13 chưa bao giờ chạy**; `13-MEASUREMENTS.md` ghi `CHƯA ĐO` ở mọi trường | MEA-01 (Phase 13); `UAT-PENDING-v1.1.md` hàng A-1 |
| Với Retake **TẮT**, dslrBooth có còn bắn `session_start` sau `session_end` không | DOC-03 | `[ASSUMED]` A4 — rủi ro **trung bình**. Chưa ai chạy Retake OFF trên booth. Giảm thiểu bằng **cách viết**: câu văn phải nói "chưa đo", **không** được nói "được hỗ trợ" | DOC-03; chuyến booth |
| Hành vi `/api/cancel` trước v8.3.0 | DOC-01 | `[ASSUMED]` A6 — suy ra từ lời ghi chú của vendor. **Không được viết như sự thật** | — |

---

## Validation Sign-Off

- [ ] Mọi task có `<automated>` verify hoặc phụ thuộc Wave 0
- [ ] Sampling continuity: không 3 task liên tiếp thiếu automated verify
- [ ] Wave 0 phủ hết probe MISSING
- [ ] Không watch-mode flag
- [ ] Feedback latency < 90 s
- [ ] Giao thức phá-đỏ-khôi phục-`cmp` đã chạy và ghi lại cho **mỗi** probe dùng làm bằng chứng
- [ ] Không probe nào dùng `jq`
- [ ] Không probe nào chạy `pm2 list` (nó **spawn một daemon** — đã xảy ra lúc research). Dùng
      `ps -eo pid,cmd | grep -i 'God Daemon'`
- [ ] Không probe nào dựa vào `npm run typecheck` để chứng minh một file ngoài `src/**`
- [ ] Không probe nào chứng minh nội dung bằng một phép `grep` tiêu đề
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
