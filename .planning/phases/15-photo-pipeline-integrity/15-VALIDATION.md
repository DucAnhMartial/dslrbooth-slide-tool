---
phase: "15"
slug: "photo-pipeline-integrity"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-10-13"
---

# Phase 15 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Nguồn: `15-RESEARCH.md` § Validation Architecture (đo ở HEAD, phiên 2026-10-12).

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^2.1.4 (đã chạy được: 2.1.9) |
| **Config file** | `mirror-request/vitest.config.ts` (pin env; `globalSetup: ['./test/global-teardown.ts']`) |
| **Quick run command** | `cd /opt/mirror_request_dslrobooth/mirror-request && npx vitest run test/queue-file-upload-print.test.ts test/queue-walkin-photo.test.ts` |
| **Full suite command** | `cd /opt/mirror_request_dslrobooth/mirror-request && npx vitest run` |
| **Estimated runtime** | ~45 giây toàn bộ (baseline Phase 18: 111 file / 1296 test) |

Nửa Agent của Nhánh B chạy ở repo khác: `cd /opt/mirror_request_dslrobooth/dslrbooth-agent && npx vitest run`.

---

## Sampling Rate

- **After every task commit:** lệnh quick run của file test vừa động tới
- **After every plan wave:** `npx vitest run` (full) **+** `npm run typecheck`
- **Before `/gsd-verify-work`:** full suite phải xanh
- **Max feedback latency:** 45 giây

**Chuẩn bằng chứng (`18-CONTEXT.md` D-05, mang theo):** mỗi gate phải qua **mutation** — phá mã cho test đỏ, khôi phục, `cmp` xác nhận file về nguyên trạng. Một gate "đọc rồi thấy đúng" không tính. Gate quá rộng thì thu hẹp gate, đừng uốn mã.

---

## Per-Task Verification Map

Task ID gán khi plan được viết; cột `Task ID` dưới đây để trống có chủ ý — `gsd-planner` điền.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| — | — | A | PHO-01 | T-15-xx | upload của A (stem khớp slot A) không bao giờ vào slot B; `getPendingPrint('B').photoUrl` undefined; `sendPhotoLink` không nhận URL của A | unit/integration (LocalStore thật) | `npx vitest run test/queue-photo-attribution.test.ts` | ❌ W0 | ⬜ pending |
| — | — | A | PHO-01 | — | upload retake bị loại không ghi đè ảnh được giữ (hôm nay "last upload wins", `queueService.ts:1539-1552`) | unit | cùng file | ❌ W0 | ⬜ pending |
| — | — | B | PHO-02 | T-15-xx | Agent xoá nhãn trễ N giây kiểu compare-and-clear; không xoá nhãn của khách vừa dispatch (`commands.ts:107`) | unit (repo `dslrbooth-agent`) | `cd ../dslrbooth-agent && npx vitest run test/agent-label-clear.test.ts` | ❌ W0 | ⬜ pending |
| — | — | B | PHO-02 | T-15-xx | server từ chối `file_upload` mang `jobId` của phiên đã `session_end` quá N giây; **cùng ngưỡng N** với lớp Agent (D-04) | unit | `npx vitest run test/queue-stale-label.test.ts` | ❌ W0 | ⬜ pending |
| — | — | B | PHO-02 | — | upload không định danh được bị **từ chối**, KHÔNG thành `WALKIN-*` (D-03); **và** một test ghi lại rằng kịch bản B-đã-dispatch vẫn bị gán sai — phần dư có chủ ý | unit | `npx vitest run test/queue-unattributed-upload.test.ts` | ❌ W0 | ⬜ pending |
| — | — | 1 | PHO-03 | T-15-xx | sau lượt chụp có file trên đĩa; `image_url` = route local; route sniff magic bytes + 404 đồng dạng; **không** `express.static` (gate tĩnh) | integration (supertest + loopback fetch) | `npx vitest run test/photo-asset-store.test.ts test/photo-asset-route.test.ts` | ❌ W0 | ⬜ pending |
| — | — | 1 | PHO-03 | T-15-xx | SSRF: `og:image` host ngoài allow-list bị từ chối; `redirect: 'manual'` kiểm từng bước nhảy; trần dung lượng cắt theo luồng | unit | cùng file | ❌ W0 | ⬜ pending |
| — | — | 1 | PHO-03 | — | lỗi ghi file **không** chặn `event_photo` và `sendNotification` ("history fails alone") | unit | cùng file | ❌ W0 | ⬜ pending |
| — | — | 1 | PHO-03 | T-15-xx | xoá một / xoá cả sự kiện đều xoá file trên đĩa (quyết định của planner, xem `15-CONTEXT.md` § Claude's Discretion 2) | integration | `npx vitest run test/photo-asset-delete.test.ts` | ❌ W0 | ⬜ pending |
| — | — | 2 | PHO-04 | — | NULL do timeout → được điền trong một chu kỳ; dòng 3 ngày không bị chọn; `LIMIT` thực sự cắt | unit (LocalStore thật + đồng hồ giả) | `npx vitest run test/photo-image-sweeper.test.ts` | ❌ W0 | ⬜ pending |
| — | — | 1 | PHO-05 | T-15-xx | host ngoài danh sách / URL hỏng → không persist, không gửi, 1 dòng log có lý do, **không URL trong log**; đổi `.env` đổi kết quả; gate tĩnh không có literal `fotoshare.co` | unit + gate tĩnh | `npx vitest run test/photo-url-policy.test.ts` | ❌ W0 | ⬜ pending |
| — | — | 2 | PHO-06 | — | 3 dòng liên tiếp → đúng một cảnh báo PHO-06; 2 dòng → chưa; cửa sổ fail-closed; văn bản tự nhận là suy luận | unit | `npx vitest run test/health-photo-streak.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

**Cạm bẫy đo lường của SC5 (`15-RESEARCH.md` § PHO-06):** `src/ops/healthRoute.ts:295-301` (OBS-02, Phase 17) đã cảnh báo khi `countResolvedPendingPrintsWithoutPhotoUrl > 0`, tức **ngay từ job đầu tiên**. Nên test SC5 *"hai job thì chưa"* **phải** khẳng định theo chuỗi cảnh báo riêng của PHO-06, **không** theo `warnings.length` hay `status` của `/health`. Một test viết theo `warnings.length` sẽ xanh vì lý do sai.

---

## Wave 0 Requirements

- [ ] `test/queue-photo-attribution.test.ts` — PHO-01 (Nhánh A)
- [ ] `test/queue-stale-label.test.ts` — PHO-02 lớp server (Nhánh B)
- [ ] `test/queue-unattributed-upload.test.ts` — PHO-02 + D-03 (bỏ walk-in ở Nhánh B)
- [ ] `../dslrbooth-agent/test/agent-label-clear.test.ts` — PHO-02 lớp Agent (Nhánh B)
- [ ] `test/photo-asset-store.test.ts`, `test/photo-asset-route.test.ts`, `test/photo-asset-delete.test.ts` — PHO-03
- [ ] `test/photo-image-sweeper.test.ts` — PHO-04
- [ ] `test/photo-url-policy.test.ts` — PHO-05
- [ ] `test/health-photo-streak.test.ts` — PHO-06
- [ ] fixture `file_upload` có `param1` cho test Nhánh A — gắn nhãn **"hình dạng giả định"**, vì `test/helpers/realSessionUploads.ts` là nguồn tranh cãi của MEA-02 (`15-RESEARCH.md` Pitfall 1), không phải số đo
- [ ] pin các khoá `.env` mới (`PHOTO_STORE_DIR`, allow-list host, ngưỡng N, chu kỳ sweep) trong `mirror-request/vitest.config.ts`

Không cần cài framework — vitest đã có ở cả hai repo.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| `param1` có tới được Agent và trỏ vào `\Prints\` khi `param3='print'` không | MEA-02 → chọn nhánh cho PHO-01/PHO-02 | Cần người đứng tại máy booth dump trọn bộ key của payload `file_upload` trên một lượt chụp thật. Host này là Linux, không có dslrBooth, không có máy ảnh | REFERENCE §6.2; ghi vào `.planning/phases/13-operator-gate/13-MEASUREMENTS.md` mục MEA-02 |
| Giá trị N thật cho D-04 | PHO-02 | Chỉ có hai điểm đo rời: upload `print` tới **sau** `session_end` 0,5 s (`07-EVIDENCE` điểm 14) và ~1 s (job `BZWCWFN6`). Phân bố thật cần nhiều lượt chụp | Đo cùng chuyến booth với MEA-02; tới lúc đó N là mặc định cấu hình được, ghi rõ là suy luận |
| Màn hình `Settings → Sharing Status → Uploads` trông thế nào khi 0 pending | PHO-06 (văn bản cảnh báo) | MEA-03 `CHƯA ĐO`. Cảnh báo chỉ được **trỏ tới** màn hình, không được mô tả nội dung nó | MEA-03, cùng chuyến booth |
| Chặn `fotoshare.co` thì tường ảnh vẫn hiện ảnh mới | PHO-03 / ROADMAP SC2 | Cần một lượt chụp thật rồi cắt mạng ra ngoài | UAT sau khi wave PHO-03 xanh |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 45s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending

---

## Giới hạn đã biết của chiến lược này

- **SC3 không chứng minh được trên dữ liệu thật.** Hôm nay `image_url IS NULL` là **0/23** — sweep PHO-04 sẽ không có việc nào trên DB hiện tại. SC3 chỉ chứng minh được bằng dữ liệu dựng với `captured_at` giả.
- **Nhánh B không đóng được vế headline của SC1**, và không có test nào làm nó đóng được. Bảng trên cố ý có một test *ghi lại* phần dư đó thay vì giấu nó.
- **Phép đo mạng thật tới `fotoshare.co` không nằm trong suite.** Dùng `test/helpers/loopbackOnlyFetch.ts`; một lần tải thật là việc của UAT, không phải của CI.
