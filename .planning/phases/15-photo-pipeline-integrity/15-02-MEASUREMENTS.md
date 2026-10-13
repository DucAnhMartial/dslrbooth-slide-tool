# 15-02 — Bằng chứng đo (PHO-03)

15-02 BASE: 19851ec86e5148f795c06752ab829db936239bfd

Baseline suite ở BASE (do orchestrator đo, wave 1 vừa giao): 117 file / 1388 test xanh, `tsc --noEmit` exit 0.
Con số "111 file / 1296 test" trong plan là baseline cũ của Phase 18 (`18-CONTEXT.md` D-03), không dùng.

## Runtime

`node --version` trên máy chạy bằng chứng này: **v24.15.0**.

`mirror-request/package.json` `engines.node` ghi **`20.x`**. Hai số khác nhau, nên mọi bằng chứng về
`redirect: 'manual'` (trả `302` kèm header `location`), về `reader.cancel()` dừng luồng sau khi vượt trần
và về `AbortSignal.timeout()` dưới đây là bằng chứng **trên runtime khác engines**, không phải bằng chứng
trên runtime production. Không có Node 20.x trên máy này để chạy lại. `15-RESEARCH.md` A6/A9 vẫn ở trạng thái
"chưa kiểm trên 20.x"; rủi ro nếu sai là hở SSRF-qua-redirect hoặc luồng không dừng trên runtime thật, nên
trước khi bật khoá `PHOTO_URL_ALLOWED_HOSTS` trên production cần chạy `test/photo-asset-store.test.ts` một lần
trên đúng phiên bản Node của máy production.

Test của wave này dùng `fetchImpl` được tiêm (một stub ghi lại từng lời gọi) chứ không phải `fetch` thật, nên
chúng chứng minh **logic của module** (thứ tự kiểm soát, số lời gọi `fetch`) chứ không chứng minh hành vi
`Response`/`ReadableStream` của undici trên Node 20. `Response` và `ReadableStream` dùng ở đây vẫn là của
runtime đang chạy (v24.15.0).

## Đảo ngược D-10 (Phase 8)

`08-CONTEXT.md` D-10 (nguyên văn):

> **D-10:** Photos are stored as a **URL row in SQLite**, not downloaded. New table keyed by
> `jobId` with `event_id`, guest name, photo URL, captured-at. The image file stays wherever
> `file_upload` already points. No disk quota, no garbage collection, no second copy of real
> guests' photographs to secure.

`PHO-03` phủ định đúng vế "not downloaded" và vế "no second copy of real guests' photographs to secure". Từ plan
này, bytes ảnh của khách **được tải về và nằm trên đĩa của máy chủ**: có một bản sao thứ hai cần bảo vệ. Việc đảo
đã được duyệt ở cấp milestone: audit H7, mục target feature trong `PROJECT.md`, và ROADMAP SC2 ("sau mỗi lượt chụp
… bytes ảnh nằm trên đĩa của mình"). Hệ quả được ghi, không bị bỏ qua: bảo vệ bản sao này có ba nửa — `data/photos/`
trong `.gitignore` (cùng commit với đường ghi đầu tiên), quyền thư mục `0o750` / file `0o640` cùng cổng IP của route
`/photos/:filename`, và vòng đời xoá (15-03).

`08-CONTEXT.md` D-11 (*"Photo history is kept per event, deleted only by hand … No automatic expiry or row cap"*)
**giữ nguyên luật** — plan này không thêm bất kỳ cơ chế tự hết hạn nào. Nhưng D-11 **mất lý lẽ cũ**: câu cuối của nó
(*"since only URLs are stored the table does not grow expensively"*) không còn đúng, vì mỗi hàng nay kéo theo một
file ảnh. Luật "không xoá tự động" từ nay đứng trên lý lẽ riêng (xoá ảnh khách thật theo đồng hồ là không chấp nhận
được), không còn đứng trên lý lẽ "rẻ".

Hai chỗ trong mã còn nói ngược lại D-10 và được sửa trong plan này: header của
`mirror-request/src/display/imageUrlResolver.ts` và `mirror-request/src/state/localStore.ts` (khối chú thích
quanh `event_photo`).

## PHO-03 — bằng chứng mutation (15-02)

Quy trình mỗi mutation: lưu bản gốc (`cp` ra `/tmp`), áp mutation bằng một script Python có `assert` rằng chuỗi
cần thay xuất hiện đúng một lần, chạy `npx vitest run test/photo-asset-store.test.ts`, đọc thông điệp đỏ, khôi phục
bằng `git checkout -- <file>`, rồi `cmp` với bản gốc. Cả hai file (`photoAssetStore.ts`, `queueService.ts`) đã được
commit trước khi chạy mutation. Cả năm mutation đỏ ở **assertion**, không phải timeout hay lỗi biên dịch. Runtime:
Node v24.15.0 (xem mục Runtime).

Một điều phải sửa giữa chừng và được ghi lại ở đây: lần chạy đầu của `MUT-P03-i` **treo** (timeout 124) thay vì đỏ.
Nguyên nhân nằm ở test chứ không ở mã: stub `fetch` ban đầu bỏ qua tuỳ chọn `redirect`, nên đổi `'manual'` thành
`'follow'` không làm gì (xanh), và sau khi cho stub tự theo redirect khi `follow` thì một vòng lặp redirect không có
giới hạn làm treo bộ test. Stub nay mô phỏng đúng hợp đồng `fetch` (theo `follow` ngay trong lời gọi và ghi mỗi hop
vào `calls`; ném `TypeError` sau 20 hop như undici), và Test 8/10 khẳng định **số lời gọi trước** rồi mới khẳng định
lý do. Các thông điệp dưới đây là của lần chạy sau khi sửa.

### MUT-P03-i — `redirect: 'manual'` đổi thành `'follow'`

Kết quả: `passed 21 failed 3`.

- `Test 8: a redirect to a host outside the allow-list is never followed > sends exactly ONE request, …` — `AssertionError: expected [ …(2) ] to have a length of 1 but got 2`
- `Test 9: … follows it by hand: two requests, both with redirect: manual, …` — `AssertionError: expected false to be true // Object.is equality`
- `Test 10: a redirect loop stops at the configured number of hops > …` — `AssertionError: expected [ …(20) ] to have a length of 4 but got 20`

Khôi phục: `git checkout -- mirror-request/src/photos/photoAssetStore.ts`; `cmp`: sạch.

### MUT-P03-ii — bỏ allow-list ở hop thứ hai (`target = admit(next.toString())` đổi thành `target = next`)

Kết quả: `passed 23 failed 1`.

- `Test 8: … sends exactly ONE request, rejects with url_rejected and writes nothing` — `AssertionError: expected [ …(2) ] to have a length of 1 but got 2`

Đây là đúng lỗ SSRF: hop đầu hợp lệ, hop thứ hai tới `evil.example` **đã được gửi**. Khôi phục: `git checkout --`; `cmp`: sạch.

### MUT-P03-iii — vòng đọc luồng thay bằng `await res.arrayBuffer()`

Kết quả: `passed 22 failed 2`.

- `Test 11: the size ceiling is measured on the stream and the stream is cancelled > throws too_large long before …` — `AssertionError: promise resolved "'/photos/JOB1.jpg'" instead of rejecting`
- `Test 16: no failure leaves litter on disk > after a redirect loop, an oversize body and a non-image, …` — `AssertionError: promise resolved "'/photos/A2.jpg'" instead of rejecting`

Khôi phục: `git checkout --`; `cmp`: sạch.

### MUT-P03-iv — `sniffImageKind` dời xuống sau lần ghi (ghi bằng đuôi `jpg` cố định rồi mới sniff)

Kết quả: `passed 20 failed 4`.

- `Test 2: the extension comes from the bytes, not from the URL > …` — `AssertionError: expected false to be true // Object.is equality`
- `Test 12: … an SVG carrying a script -> not_an_image, nothing on disk` — `AssertionError: expected [ 'JOB1.jpg' ] to deeply equal []`
- `Test 12: … an HTML document -> not_an_image, nothing on disk` — `AssertionError: expected [ 'JOB1.jpg' ] to deeply equal []`
- `Test 16: no failure leaves litter on disk > after a redirect loop, …` — `AssertionError: expected [ 'A3.jpg' ] to deeply equal []`

Khôi phục: `git checkout --`; `cmp`: sạch.

### MUT-P03-v (thêm, ngoài bốn mutation của plan) — bỏ `try/catch` lồng riêng quanh `fetchAndStore` trong `resolvePhotoImageUrl`

Kết quả (`queueService.ts`): `passed 22 failed 2`. Chứng minh "history fails alone" bằng một lỗi thật chứ không bằng comment.

- `Test 14: history fails alone — a failed download costs the guest nothing > …` — `expected null to be 'https://cdn.photos.example/b/833cf/x/…' // Object.is equality`
- `Test 15: history fails alone — a disk that cannot be written costs the guest nothing either > …` — `expected null to be 'https://cdn.photos.example/b/833cf/x/…' // Object.is equality`

Khôi phục: `git checkout -- mirror-request/src/queue/queueService.ts`; `cmp`: sạch.

### Cổng tĩnh đã hẹp lại (không bẻ mã cho vừa cổng)

Cổng `<automated>` thứ tư của Task 1 kiểm `app.ts` bằng `/express\.static/.test(code)` trên **toàn file**. `app.ts` đã có
một `express.static(path.join(__dirname, '..', 'assets', 'fonts'), …)` từ trước plan này (dòng 206 ở BASE, phục vụ
font), nên cổng đỏ ngay trên mã không liên quan tới ảnh. Cổng được hẹp thành `/express\.static\s*\([^)]*photo/i`
(chỉ đỏ khi `express.static` được trỏ vào đường ảnh), và đã chạy thử ngược: thêm tạm một dòng
`app.use('/photos', express.static(config.PHOTO_STORE_DIR))` thì cổng đỏ (`exit=1`), khôi phục `cmp` sạch.

### Cổng `imageUrlResolver.ts` đã hẹp lại

Cổng cuối của Task 1 đòi `git diff --stat -- mirror-request/src/display/imageUrlResolver.ts` rỗng. Trong lúc thực hiện,
phần dặn của orchestrator (đã được người dùng duyệt ở cấp milestone) yêu cầu sửa **header** của file này vì nó còn nói
ngược lại D-10. Hai yêu cầu mâu thuẫn nhau ở chỗ "rỗng" so với "có sửa comment". Ý định của ROADMAP là bảo vệ
`isFetchableShareUrl()` và `extractDirectImageUrl()` như đường di cư nhà cung cấp, không phải cấm sửa comment, nên cổng
được hẹp lại thành "diff không có dòng nào ngoài comment" thay vì uốn mã cho vừa cổng. Lệnh đã chạy:
`git diff -U0 -- mirror-request/src/display/imageUrlResolver.ts | grep -E '^[+-]' | grep -vE '^(\+\+\+|---)' | grep -vE '^[+-]\s*(\*|/\*|//)'`
cho kết quả rỗng: toàn bộ thay đổi ở file này là comment.

## Phần dư đã biết

1. **Đĩa chết không được chống.** `data/photos` nằm **cùng đĩa** với SQLite, và `mirror-request/scripts/backupDatabase.ts`
   chỉ sao lưu SQLite (`grep -c "uploads\|photos" scripts/backupDatabase.ts` = 0). PHO-03 chống "nhà cung cấp chết" nhưng
   **không** chống "đĩa chết". Việc sao lưu `data/photos` ra đĩa/host khác nằm ở `15-CONTEXT.md` § Deferred Ideas ("Sao lưu
   `data/photos` ra đĩa/host khác"); không mở rộng ở đây.
2. **23 ảnh cũ không bao giờ có bản local.** 23 ảnh (2026-08-21) nằm ngoài mọi cửa sổ, và SC2 chỉ đòi "sau mỗi lượt
   chụp". Không có backfill nào trong plan này; đó là Open Question 4 của `15-RESEARCH.md` (có backfill hay không), chờ
   người dùng quyết. Cho tới lúc đó 23 hàng đó giữ `image_url` trỏ CDN và là lý do predicate sweep của PHO-04 (15-04) phải
   là "NULL **hoặc** không bắt đầu bằng `PHOTO_ROUTE_PREFIX`".
3. **`data/photos` là thư mục thứ năm cần bước đặt quyền của OPS-03** (`DEPLOYMENT.md` §12, mục `.env`/SQLite/`data/backups/`/`logs/`).
   Ghi thành một dòng UAT cho lần deploy kế tiếp: `stat -c '%A %n' data/photos` và file bên trong. Tiếp theo đó là một
   **chênh lệch cần người quyết, không tự quyết ở đây**: OPS-03 đặt `drwx------`/`-rw-------` (700/600), còn module ghi với
   `mkdirSync(..., { mode: 0o750 })` và `writeFileSync(..., { mode: 0o640 })` (theo plan, T-15-11) rồi chịu `umask` của
   tiến trình. Nghĩa là thư mục ảnh khách **không** tự đạt tư thế 700/600 của OPS-03 nếu chỉ dựa vào mã; nó đạt khi bước
   `chmod` của OPS-03 được chạy lên nó. Nếu muốn mã tự đạt 700/600, đó là một thay đổi hai hằng số và một test, ngoài phạm vi plan này.
   Không sửa `DEPLOYMENT.md` trong plan này (không nằm trong `files_modified`).

Ba điều nhỏ hơn, cũng để lại có địa chỉ:

- Một mục allow-list viết có dấu chấm đầu (`.example.com`) không bao giờ khớp (giới hạn đã ghi ở `15-01-SUMMARY.md`
  § Next Phase Readiness). Module mới dùng `parseAllowedPhotoUrl` nguyên trạng nên thừa hưởng đúng giới hạn đó.
- SSRF theo DNS (một host trong danh sách phân giải về địa chỉ nội bộ) **không** được đóng: `isFetchableShareUrl` là kiểm
  địa chỉ literal và tự nhận như vậy; `15-RESEARCH.md` § Deferred liệt kê đây là ngoài phạm vi (T-15-05, rủi ro dư).
- `GET /photos/` (không có tên file) không tới được handler nên trả 404 mặc định của Express, giống `/uploads/` hôm nay;
  test chỉ khẳng định nó là 404 sạch (không stack trace, không đường dẫn thư mục), không khẳng định nó cùng hình dạng JSON
  với 404 của handler. Hai dạng chỉ cho người quét biết tiền tố `/photos` tồn tại, điều vốn công khai.
