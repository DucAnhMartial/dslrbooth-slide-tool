# 15-05 — Bằng chứng đo (PHO-06, cảnh báo "chụp được, upload không ra")

15-05 BASE: 6c1d3ca8ffcddef954ac2a5c55be72e475e159a4

Baseline suite ở BASE (kết quả cuối của 15-04): 121 file / 1460 test xanh, `tsc --noEmit` exit 0.

## PHO-06 — bằng chứng mutation (15-05)

(điền ở Task 2)

## Cạm bẫy SC5 và cách test né nó

`mirror-request/src/ops/healthRoute.ts` (OBS-02, Phase 17) **đã** cảnh báo trên cùng dữ liệu khi
`countResolvedPendingPrintsWithoutPhotoUrl > 0`, tức **ngay từ job đầu tiên** có `status = 'resolved'` và `photo_url IS NULL`.
Chuỗi OBS-02 nguyên văn (dòng 296-299 ở BASE; mã gốc là một template literal):

> `${printNoPhoto} print slot(s) were resolved with no photo link: the signature of an upload that arrived late and was attributed to the wrong customer.`

Hệ quả: với **hai** job, `warnings.length` đã > 0 và `status` đã là `degraded`, vì OBS-02, không vì PHO-06. Câu SC5 "ba job sinh
đúng một cảnh báo, hai job thì chưa" vì vậy **không thể** khẳng định ở mức `warnings.length` hay `status`. Suite của plan này bám vào
`PHOTO_STREAK_WARNING_PREFIX` (một tiền tố hằng được export từ `healthRoute.ts`) và chỉ nhìn
`warnings.filter(w => w.startsWith(PHOTO_STREAK_WARNING_PREFIX))`. Ca duy nhất được nhìn `status` là Test 6, theo chiều ngược lại với
cạm bẫy (có cảnh báo PHO-06 thì `status` phải `degraded`, chứng minh `push` nằm trước câu tính `status`).

(điền ở Task 2: kết quả `MUT-P06-v`)

## N=3 là suy luận

(điền ở Task 2)

## Giữ riêng OBS-02 và PHO-06 (Open Question 5)

(điền ở Task 2)

## PHO-06 không chờ MEA-03

(điền ở Task 2)
