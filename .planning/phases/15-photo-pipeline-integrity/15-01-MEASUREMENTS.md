# 15-01 — Bằng chứng đo (PHO-05)

15-01 BASE: 2aeb330cb5a9f0556b913cde3d142c14fc06dcc4

Baseline suite đo ở BASE trước khi sửa: 116 file / 1367 test, tất cả xanh (`npm --prefix mirror-request test`).
Con số "111 file / 1296 test" trong plan là baseline cũ của Phase 18; số thực ở BASE cao hơn.

## PHO-05 — bằng chứng mutation (15-01)

Quy trình mỗi mutation: lưu bản gốc (`cp` ra `/tmp`), áp mutation bằng script, chạy
`npx vitest run test/photo-url-policy.test.ts`, đọc thông điệp đỏ, khôi phục bằng
`git checkout -- <file>`, rồi `cmp` bản khôi phục với bản gốc. Cả ba file bị mutation
(`photoUrlPolicy.ts`, `queueService.ts`) đã được commit trước khi chạy mutation, nên
`git checkout --` về đúng bản đã commit. Cả ba mutation đỏ ở **assertion**
(`AssertionError`), không phải timeout hay `TypeError`.

### MUT-P05-i — luật khớp host đổi thành `endsWith` trần

Thay `h === entry || h.endsWith('.' + entry)` bằng `h.endsWith(entry)` trong `isPhotoHostAllowed`.

Kết quả: `passed 15 failed 3`.

- `Test 6: a bare endsWith is wrong, and this case exists to fail the day someone "simplifies" the rule back to it` — `AssertionError: expected true to be false // Object.is equality`
- `Test 5: adjacency, both directions — ...` — `AssertionError: expected true to be false // Object.is equality`
- `Test 7: the verdict does not depend on the order of the entries, ...` — `AssertionError: expected true to be false // Object.is equality`

Khôi phục: `git checkout -- mirror-request/src/photos/photoUrlPolicy.ts`; `cmp` với bản gốc: sạch (không in gì, exit 0).

### MUT-P05-ii — cổng dời xuống sau `setPendingPrintPhotoUrl`

Bỏ khối cổng ở đầu `onFileUpload` (dùng lại `String(payload.photoUrl ?? payload.param2 ?? '')` như trước PHO-05),
rồi đặt `parseAllowedPhotoUrl` NGAY SAU `const wrote = this.store.setPendingPrintPhotoUrl(jobId, photoUrl);`.
Đây là đúng kiểu hỏng mà `<fails_when>` mô tả: job vẫn có thể đóng `no_photo`, nhưng URL rác đã nằm trong DB.

Kết quả: `passed 11 failed 7`.

- `Test 1: is neither persisted nor sent, ...` — `AssertionError: expected 'https://cdn.example.invalid/p/guest-p…' to be undefined`
- `Test 2: takes the real no_photo path when grace expires, ...` — `AssertionError: expected 'completed' to be 'no_photo' // Object.is equality`
- `Test 4: the verdict comes from the injected list, ...` — `AssertionError: expected 'https://cdn.example.invalid/i/shared' to be undefined`
- `Test 8 (queue): empty string ...` — `AssertionError: expected '' to be undefined`
- `Test 8 (queue): whitespace ...` — `AssertionError: expected '   ' to be undefined`
- `Test 8 (queue): no photoUrl and no param2 at all ...` — `AssertionError: expected '' to be undefined`
- `Test 9 (queue): the three reasons are three distinct strings in the log, one line each` — `AssertionError: expected 'https://allowed@example.com/x.jpg' to be undefined`

Khôi phục: `git checkout -- mirror-request/src/queue/queueService.ts`; `cmp` với bản gốc: sạch.

### MUT-P05-iii — biến URL thêm vào dòng log từ chối

Thêm `` + ` url=${String(payload.photoUrl ?? payload.param2 ?? '')}` `` vào lời gọi `queueLogger.warn` của nhánh từ chối trong `onFileUpload`.

Kết quả: `passed 16 failed 2`.

- `Test 11: neither the bound-job rejection nor the walk-in rejection logs the URL, the path, the query or the userinfo` — `AssertionError: expected 'Print upload for PHO05A01 rejected, n…' not to contain 'https://cdn.example.invalid/p/guest-p…'`
- `Test 1: is neither persisted nor sent, and logs exactly one line with the reason and hostname but not the URL` — `AssertionError: expected 'Print upload for PHO05A01 rejected, n…' not to contain 'https://cdn.example.invalid/p/guest-p…'`

Khôi phục: `git checkout -- mirror-request/src/queue/queueService.ts`; `cmp` với bản gốc: sạch.

### MUT-P05-iv — tên miền làm `fallback` của `toCSV` trong `config.ts`

Đổi `toCSV('PHOTO_URL_ALLOWED_HOSTS', [])` thành `toCSV('PHOTO_URL_ALLOWED_HOSTS', ['fotoshare.co'])`
(`config.ts` lúc đó còn thay đổi chưa commit nên khôi phục bằng bản sao `cp` chứ không bằng `git checkout --`).

Gate tĩnh SC4 (Task 3, gate 2) đỏ, exit 1, thông điệp nguyên văn:

`TEN MIEN NAM TREN DONG KHAI BAO PHOTO_URL_ALLOWED_HOSTS:   const photoUrlAllowedHosts = toCSV('PHOTO_URL_ALLOWED_HOSTS', ['fotoshare.co']); -- fallback cua toCSV phai la mang rong, neu khong khoa .env chi la trang tri`

Khôi phục từ bản sao; `cmp` với bản gốc: sạch; chạy lại gate: xanh (`SC4 STATIC GATE OK`).

**Phạm vi của gate tĩnh và vì sao hẹp như vậy.** `photoUrlPolicy.ts` được quét cả file (sau khi lọc dòng
comment). `config.ts` chỉ được quét ở các dòng nhắc `PHOTO_URL_ALLOWED_HOSTS`, vì `config.ts:186,189,191`
chứa `smtp.example.com` và `no-reply@example.com`, là mã thật và đúng của người khác; gate quét cả file sẽ
đỏ vì văn bản chứ không vì mã. Gate cũng không quét toàn `src/`, vì `localStore.ts:858,863` và bốn file khác có
literal trong comment. Đúng loại tình huống mà `18-CONTEXT.md` D-05 bảo phải thu hẹp gate, không uốn mã cho vừa.

### MUT-P05-v (thêm ngoài plan) — bỏ nhánh fail-fast production

Đổi điều kiện `if (isProduction && photoUrlAllowedHosts.length === 0)` thành `if (false && ...)`.

Kết quả: `passed 20 failed 1`.

- `Test 12a: an empty PHOTO_URL_ALLOWED_HOSTS in production stops the service, and the message names the key and nothing else` — `AssertionError: expected '' to match /PHOTO_URL_ALLOWED_HOSTS/`

Khôi phục từ bản sao; `cmp` sạch. Mutation này chứng minh Test 12a thật sự giữ khối fail-fast, tức giữ cho
nhánh "danh sách rỗng cho qua mọi host" không tới được ở production (T-15-04).
