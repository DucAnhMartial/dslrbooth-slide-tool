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

(Điền ở Task 2: `MUT-P03-i` … `MUT-P03-iv`.)
