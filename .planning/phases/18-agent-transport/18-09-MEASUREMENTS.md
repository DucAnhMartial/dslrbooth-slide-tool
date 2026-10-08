# 18-09 MEASUREMENTS — phép bác bỏ WR-05, mutation MUT-WR05-A và sàn xanh cuối phase 18

Ghi lại theo chuẩn D-05. Đo ngày 2026-10-08 trên `/opt/mirror_request_dslrobooth`, nhánh `main`. Mọi số dưới đây là số QUAN SÁT ĐƯỢC của lần chạy này, không phải số chép từ plan.

| Mục | Kết quả |
|---|---|
| Phép bác bỏ WR-05 | mệnh đề `mở DB production` SAI; mtime `-shm` là của cron `db:backup` |
| MUT-WR05-A | ĐỎ, in đúng MỘT tên file: `health-ingestion.test.ts`; hoàn tác chứng minh ba đường |
| Sàn xanh cuối phase | server 116 file / 1367 test, Agent 23 file / 310 test, hai `tsc --noEmit` rc 0 |

## Phép bác bỏ WR-05

Bản được đo là bản TRƯỚC Task 1 (sha `be929e493282f26eeefd80fecd364c9c36e63764`), chạy riêng một file bằng `npm --prefix mirror-request test -- --run test/health-ingestion.test.ts`, trong cửa sổ không có lượt cron nào (lần cron kế tiếp ở `04:15`, phép đo xong lúc `04:08:16`).

| Điều đã đo | Số quan sát được |
|---|---|
| Khoá env trong `mirror-request/vitest.config.ts:16` | `LOCAL_STORE_PATH: './data/test-extension-service.sqlite'` |
| Mặc định trong `mirror-request/src/config.ts:316` | `get('LOCAL_STORE_PATH') ?? './data/extension-service.sqlite'` — chỉ dùng khi khoá vắng |
| `data/extension-service.sqlite` trước và sau | `196608` byte, mtime `2026-10-04 08:08:54.992820500` — KHÔNG đổi |
| `data/extension-service.sqlite-shm` trước và sau | `32768` byte, mtime `2026-10-08 04:00:02.882928529` — KHÔNG đổi |
| `data/extension-service.sqlite-wal` trước và sau | `0` byte, mtime `2026-10-04 08:08:55.288811340` — KHÔNG đổi |
| File xuất hiện TRONG lúc chạy (poll 20 ms, thấy ở lần poll thứ 111) | `test-extension-service.sqlite` `4096` byte, `-shm` `32768`, `-wal` `140112` |
| Sau khi chạy | `ls mirror-request/data \| grep -c '^test-'` → `0` (`test/global-teardown.ts` đã dọn; nó kiểm `startsWith('test-')` trên basename, dòng 31) |
| Cron | `*/15 * * * * cd /opt/mirror_request_dslrobooth && /usr/bin/env npm --prefix mirror-request run db:backup >> …/logs/db-backup.log 2>&1` |
| Dòng cuối của `logs/db-backup.log` | `BACKUP_OK /home/tsd/mirror-request-backups/extension-service.2026-10-08T04-00-02-883Z.sqlite 196608` |
| Quan hệ với mtime `-shm` | `04:00:02.882928529` so với `04-00-02-883Z` — lệch 1 ms |
| Ba file còn lại gọi factory | `cms-upload-boundary.test.ts:36`, `cms-upload-ip-order.test.ts:35`, `phase8-cutover-readiness.test.ts:31` đều gán `process.env.LOCAL_STORE_PATH = storePath` (trong `vi.hoisted`) — không file nào bị sửa |

Hai lần đo cũ cùng quan hệ cron-so-với-`-shm` (plan: `2026-10-06T16-00-02-868Z` / `16:00:02.867`; orchestrator: `16-30-03-765Z` / `16:30:03.781`, lệch 16 ms). Cả ba đều nói một điều: mtime `-shm` dịch theo đồng hồ cron, không theo lần chạy suite.

Một đối chứng phụ: bản ĐÃ SỬA (`new QueueService(store)`) chạy riêng thì poll không thấy `test-extension-service.sqlite` xuất hiện — nó không còn mở singleton nào. Bản trước-Task-1 thì có (poll thứ 111).

Thời gian phần test của file: bản trước-Task-1 `tests 691ms`; bản đã sửa `tests 348ms` và `tests 425ms` ở hai lần chạy. Plan dự đoán `677 ms → 379 ms` cho tổng thời gian chạy; số quan sát được cùng chiều và cùng cỡ, nhưng là hai lần chạy ồn, không phải một hằng số.

**Kết luận:** `createQueueService(agentServer)` mở DB TEST, không phải production. Dòng `Đã xác minh bởi orchestrator` của WR-05 là một khẳng định sai; khuyết tật thật chỉ là `createApp` nhận một `store` và một `queue` nói về hai DB khác nhau, và singleton không được đóng.

## Mutation

### MUT-WR05-A — bản trước-Task-1 trở lại, cổng nguồn phải đỏ

Mục tiêu bị phá: cổng nguồn `GATE-WR05` (mọi `*.test.ts` dưới `mirror-request/test/` có `createQueueService(` ngoài dòng comment thì phải chứa `process.env.LOCAL_STORE_PATH`). Đột biến: đưa `health-ingestion.test.ts` về đúng bản trước-Task-1.

**Xuất xứ có sha.** Commit của Task 1 là `8e2f857`, nên sau nó `HEAD` là bản ĐÃ SỬA; khôi phục "về HEAD" sẽ chạy cổng trên bản sửa và cho xanh. Sha trước-Task-1 được ghi vào `<scratchpad>/18-09-task1-base.sha` TRƯỚC khi sửa một ký tự, cùng một bản `cp` độc lập (`.pre`), và `git status --short` của file rỗng lúc đó.

| Bước | Lệnh | Kết quả nguyên văn |
|---|---|---|
| (a) sha | `cat <scratchpad>/18-09-task1-base.sha` | `be929e493282f26eeefd80fecd364c9c36e63764` |
| (b) cất bản đúng | `cp mirror-request/test/health-ingestion.test.ts <scratchpad>/health-ingestion.test.ts.fixed` | `cmp` với bản chụp ngay sau Task 1 khớp |
| (c) phá | `git show be929e493282f26eeefd80fecd364c9c36e63764:mirror-request/test/health-ingestion.test.ts > mirror-request/test/health-ingestion.test.ts` | — |
| (d) đối chiếu xuất xứ | `cmp mirror-request/test/health-ingestion.test.ts <scratchpad>/health-ingestion.test.ts.pre` | khớp (`PROVENANCES_AGREE`) — hai đường độc lập đồng ý, không có sự khác nhau nào để ghi |
| (e) chạy cổng | `GATE-WR05` (`node -e` của Task 1 `<verify>`) | rc `1` |
| (f) khôi phục | `git checkout -- mirror-request/test/health-ingestion.test.ts` | — |
| (g) chứng minh hoàn tác | `cmp … <scratchpad>/health-ingestion.test.ts.fixed`; `git status --short mirror-request/test/health-ingestion.test.ts`; `git diff --quiet HEAD -- …` | `RESTORE_CMP_OK`; `status=[]` (rỗng); `DIFF_HEAD_EMPTY` |

Thông điệp đỏ nguyên văn (stderr của bước e):

```
GATE-WR05-1: file test goi createQueueService( ma khong co lap store: health-ingestion.test.ts
```

In ĐÚNG MỘT tên: `health-ingestion.test.ts`. Ba file còn lại (`cms-upload-boundary`, `cms-upload-ip-order`, `phase8-cutover-readiness`) đi qua. Đỏ VÌ ĐÚNG LÝ DO: file có `createQueueService(` ngoài comment và không có `process.env.LOCAL_STORE_PATH`; không phải lỗi đọc thư mục (`UNOBSERVABLE`) hay lỗi cú pháp của `node -e`.

Ca xanh trong lúc bản bị phá đang đứng: chính `health-ingestion.test.ts` vẫn chạy `Tests  13 passed (13)` — test hành vi không bắt được khuyết tật này, đó là lý do nó cần một cổng nguồn. Cổng xanh trên bản đã sửa: `GATE-WR05 ok: 3 file goi factory, tat ca deu dat LOCAL_STORE_PATH`.

## Sàn xanh cuối phase 18

Đo sau 18-07, 18-08 và Task 1 của 18-09, trên cây sạch (chỉ `.planning/state.json` bẩn và `.planning/milestone.lock` chưa theo dõi, cả hai do GSD ghi).

Suite server — `npm --prefix mirror-request test`, rc `0`:

```
 Test Files  116 passed (116)
      Tests  1367 passed (1367)
   Duration  70.38s (transform 5.51s, setup 0ms, collect 51.99s, tests 225.59s, environment 82ms, prepare 24.35s)
```

Suite Agent — `npm --prefix dslrbooth-agent test`, rc `0`:

```
 Test Files  23 passed (23)
      Tests  310 passed (310)
   Duration  6.28s (transform 1.80s, setup 0ms, collect 6.46s, tests 8.03s, environment 24ms, prepare 4.84s)
```

`npm --prefix mirror-request run typecheck` → rc `0`. `npm --prefix dslrbooth-agent run typecheck` → rc `0`.

Con số quan sát được trùng dự kiến của plan (116 / 1367 và 23 / 310); sàn trước gap-closure là 116 / 1360 và 23 / 310, nên +7 test server là 6 của 18-07 và 1 của 18-08, Agent không đổi, Task 1 của 18-09 không thêm ca nào (13 ca của file giữ nguyên).

Bất biến production sau toàn bộ plan: `data/extension-service.sqlite` `196608` byte, `-wal` `0` byte, `find mirror-request/data/backups -type f \| wc -l` → `23` (`ls \| wc -l` phẳng cho `19` và KHÔNG phải baseline). Trong ngoặc: các dự đoán của plan lệch khi đo — số dòng `queueService.ts:818 → :833` nay là `:836 → :851` và guard `:1318-1332` nay là `:1389-1401` (18-07 và 18-08 thêm mã phía trên); mtime `-shm` mới nhất theo cron là `04:00:02`, không phải `16:00:02`. Disposition và hàng A-13 dùng số dòng hiện hành.
