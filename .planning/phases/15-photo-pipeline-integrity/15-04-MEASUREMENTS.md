# 15-04 — Bằng chứng đo (PHO-04, sweep re-resolve `image_url`)

15-04 BASE: 3a057fef137852411fda4739b9a42a6ae64a1a53

Baseline suite ở BASE (kết quả cuối của 15-03): 120 file / 1433 test xanh, `tsc --noEmit` exit 0.

## PHO-04 — bằng chứng mutation (15-04)

<!-- gsd:write-continue -->

## Bốn giá trị mặc định là suy luận

Bốn khoá `PHOTO_SWEEP_*` có mặc định sau, và **không cái nào là một phép đo**:

| Khoá | Mặc định | Từ đâu |
|------|----------|--------|
| `PHOTO_SWEEP_INTERVAL_MS` | `30000` | khuyến nghị 30 s của audit H8 |
| `PHOTO_SWEEP_LIMIT` | `5` | khuôn `NOTIFY_SWEEP_LIMIT` (`mirror-request/src/config.ts`) |
| `PHOTO_SWEEP_MIN_AGE_MS` | `10000` | lập luận: cận trên cửa sổ phải ≥ `RESOLVE_TIMEOUT_MS` (4 000 ms, `imageUrlResolver.ts:37`) cộng biên |
| `PHOTO_SWEEP_LOOKBACK_MS` | `7200000` | lập luận: lookback 1-2 giờ để dòng NULL cũ không bị quét lại mãi |

Không có số đo nào về tần suất `image_url` NULL trên booth thật, vì mẫu hiện có là `image_url IS NULL` = **0/23**
(`15-RESEARCH.md` § Số đo). Cả bốn là khoá `.env` chỉnh được không cần release.

## Phần dư: sweep chỉ quét sự kiện active

<!-- placeholder: hoàn tất ở Task 2 -->

## SC3 không chứng minh được trên dữ liệu thật

<!-- placeholder: hoàn tất ở Task 2 -->
