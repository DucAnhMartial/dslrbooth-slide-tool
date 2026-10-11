# Tham chiếu dslrBooth / LumaBooth for Windows — đối chiếu với mã nguồn

Ngày: 2026-10-02. Dùng cùng `AUDIT-2026-10-02-architecture.md`.

**Nguồn.** Chỉ dùng tài liệu chính thức của nhà sản xuất (Lumasoft) + log đo
thật trong repo. Mọi dòng "đo thật" lấy từ
`.planning/phases/07-session-lifecycle-retake/07-EVIDENCE-dslrbooth-triggers.md`
(operator ghi trên booth 2026-08-12 và 2026-08-18) và từ DB production.

- Postman collection chính thức (JSON lấy được, 21 KB):
  `https://documenter.gw.postman.com/api/collections/5516194/UVRBnmJ5`
  (trang hiển thị: `documenter.getpostman.com/view/5516194/UVRBnmJ5`)
- Triggers & API (bài mới):
  `support.lumasoft.co/en/articles/12831651-triggers-webhooks-and-api`
- Triggers & API (bài cũ, cùng nội dung):
  `support.lumasoft.co/hc/en-us/articles/360000637854`
- Hàng đợi upload: `support.lumasoft.co/en/articles/12831790` và `…/12831724`
- Release notes: `releases.lumabooth.com/lumabooth_windows/`

**Lưu ý về tên.** Sản phẩm đã được đổi tên thành **LumaBooth for Windows
(dslrBooth)**; nhà sản xuất là **Lumasoft**. Tài liệu đã chuyển sang
`support.lumasoft.co` và `releases.lumabooth.com`. Binary, cấu hình và API vẫn
mang tên `dslrBooth`, nên mã nguồn không cần đổi gì — nhưng khi tra tài liệu
phải tìm theo "LumaBooth", không phải "dslrBooth", vì các bài cũ đang bị bỏ dần.

---

## 1. Local API — toàn bộ bề mặt chính thức

**Yêu cầu phiên bản:** "dslrBooth **Professional** for Windows **v6.40** or
later" (nguyên văn Postman collection).

**Xác thực:** "dslrBooth automatically generates a random password that you will
have to specify in the URL for each command you send as a **password** GET
parameter." Mật khẩu nằm ở **Settings → General → API**.

**Envelope trả về — luôn HTTP 200, kể cả khi lệnh thất bại về mặt logic:**
```json
{ "ApiVersion": 1, "Command": "start?mode=print", "IsSuccessful": true, "ErrorMessage": "" }
```

### 1.1. Bảng đối chiếu: API có gì / code dùng gì

| Endpoint | Tham số | Code dùng? | Ghi chú |
|---|---|---|---|
| `GET /api/start` | `mode=print\|gif\|boomerang\|video` | **✅** `DslrBoothClient.startSession(mode)` | Endpoint **duy nhất** dự án dùng |
| `GET /api/print` | `count=N` | ❌ | In lại ảnh **phiên cuối**. Cửa hồi phục cho khách bị lỗi in |
| `GET /api/share/email` | `email=` | ❌ | **Kênh gửi hoàn toàn độc lập** với `NOTIFY_WEBHOOK_URL` |
| `GET /api/share/sms` | `phone=` (chỉ chữ số, không định dạng) | ❌ | idem |
| `GET /api/lockscreen/show` | — | ❌ | Khoá booth. Cần **PIN** cấu hình trong app |
| `GET /api/lockscreen/hide` | — | ❌ | `Command` trả về là `lockscreen/exit` (lệch với path) |
| `GET /api/cancel` | — | ❌ | **Không có trong tài liệu chính thức.** Release notes v8.3.0: "`/api/cancel` command now works correctly instead of returning 'Invalid command specified'" → tồn tại, chỉ đáng tin từ 8.3.0 |

**1 / 7 endpoint đang được dùng.** Ba endpoint chưa dùng có liên quan trực tiếp
tới các phát hiện của audit — xem §4.

### 1.2. Chuỗi lỗi chính thức của `/api/start`, và cái đo được ở production

| `ErrorMessage` | Nguồn | Số lần trong DB production |
|---|---|---|
| `The booth is not on the start screen to start a session` | tài liệu | **30** |
| `Print is not an enabled booth mode. Enable in app settings.` | tài liệu | 0 |
| `The booth is locked` | tài liệu | 0 |
| `Incorrect password` | **không có trong tài liệu**, đo được | **2** |

Truy vấn: `SELECT ack_error_message, COUNT(*) FROM queue_job WHERE
ack_error_message IS NOT NULL GROUP BY 1`. Hai dòng còn lại không phải của
dslrBooth:
- `Invalid JSON response: <!DOCTYPE html>… <pre>Cannot GET /api/start</pre>` × 1
  → `dslrBoothApiPort` đang trỏ vào **một server Express**, không phải dslrBooth
  (đó là trang 404 của Express). `DslrBoothClient` không có cách nào biết nó
  đang nói chuyện với ai.
- `Connection failed: connect ECONNREFUSED 127.0.0.1:1500` × 1 → dslrBooth không chạy.

**Điều đáng chú ý:** cả `Incorrect password`, `Cannot GET /api/start` và
`ECONNREFUSED` đều là lỗi **cấu hình/hạ tầng**, không retry nào chữa được — mà
cả ba đều đi qua `handleStall(jobId, 'agent_nak', reason)`, tức **tiêu ngân sách
retry của khách** rồi `failJob`. Chỉ `not on the start screen` được tách riêng
(Phase 12, `busyNakCounts` + backoff). Xem phát hiện **M10** ở §4.

### 1.3. `mode` — giá trị hợp lệ và một bug tiềm ẩn

Giá trị hợp lệ theo tài liệu: `print`, `gif`, `boomerang`, `video`. Và: "The API
won't be able to start a session that isn't enabled in the booth configuration."

- VIEW ingestion hardcode `'print' AS mode` → `registration.mode` = `'print'`
  cho **cả 225 dòng** trong DB. Đúng.
- `mirrorReceiver.ts:116` lại đặt `mode: mode ?? 'standard'`.
  **`'standard'` không phải một mode của dslrBooth.**
- `commands.ts:56`: `const mode = (msg.mode as string|undefined) || 'print'` —
  chỉ fallback khi falsy; `'standard'` là truthy nên đi thẳng vào
  `/api/start?mode=standard` → `IsSuccessful: false`,
  `"standard is not an enabled booth mode"` → `agent_nak` → tiêu 3 lượt → `failed`.

Hiện **chưa nổ** vì đường webhook `/on-register` không dùng ở production (mọi
dòng đều `mode='print'`). Nhưng đó là mã sống. Xem **L6** ở §4.

---

## 2. Triggers (webhooks) — toàn bộ 10 loại

**Cấu hình:** `Settings → General → Triggers`. **Một URL duy nhất cho mọi
event** — tài liệu **không** nói có cách chọn lọc từng loại event. Tham số đi
bằng **query string**, ví dụ nguyên văn trong tài liệu:
`http://127.0.0.1:8000?event_type=session_start&param1=PrintAndGIF`

**Không có tài liệu nào về timeout, retry, hay xử lý lỗi của trigger.** Tức:
nếu Agent không nhận được một trigger, **dslrBooth không gửi lại**. Đây là chặng
3 trong chuỗi ảnh ở audit §7 — và nó không có retry, đã xác nhận bằng sự vắng
mặt của tài liệu chứ không phải suy đoán.

### 2.1. Bảng đối chiếu: trigger có gì / code dùng gì

| Trigger | Tham số (tài liệu) | Code xử lý? | Ghi chú |
|---|---|---|---|
| `session_start` | `param1 = booth_mode` | **✅** | `param1` bị bỏ (đo được: `PrintOnly`) |
| `countdown_start` | `param1 = seconds` | ❌ | Vẫn được Agent forward + server log |
| `countdown` | `param1 = percent_complete` | ❌ | "Updates with percentage" → **nhiều event/lượt chụp**. Vẫn forward + log + ghi outbox + ghi `agent_event_replay` |
| `capture_start` | — | **✅** | `countCapture()` |
| `file_download` | `param1 = name_of_file_from_camera` | ❌ | Mốc "camera đã trả về một frame" |
| `processing_start` | `param1 = original_photo_filenames` (optional), `param2 = final_file` | **✅** | Xem §2.2 |
| `sharing_screen` | — | ❌ | Đo được: bắn **trước** mọi `file_upload` → đúng khi không dùng làm mốc chốt |
| `printing` | `param1 = file`, `param2 = num_copies`, `param3 = printer_name` | **✅** | Cửa duyệt (D11-03) |
| `file_upload` | **`param1 = file`**, `param2 = url`, `param3 = file_type`, `param4 = album_name` | **✅ một phần** | Đọc `param2` + `param3`. **`param1` và `param4` chưa dùng** — xem §4 C4' |
| `session_end` | — | **✅** | Payload rỗng, đã đo |

**6 / 10 loại được xử lý.** Bốn loại bị bỏ (`countdown_start`, `countdown`,
`file_download`, `sharing_screen`) **vẫn đi hết đường ống**: Agent
`fs.appendFileSync` vào outbox → gửi WS → server `logAgentEvent()` một dòng
`info` → `markAgentEventSeen()` INSERT → `event_ack` quay lại → Agent
`markAcked()` append thêm một dòng. Xem **M11**.

### 2.2. `processing_start`: tài liệu nói một đằng, máy làm một nẻo

Tài liệu: `param1 = original_photo_filenames (optional)`, `param2 = final_file`
— tức ngụ ý các file gốc nằm gọn trong **một** param và composite ở `param2`.

Đo thật:
- Layout **4 kiểu** (2026-08-12): `param1..param4` = 4 file gốc, **`param5`** = composite
- Layout **1 kiểu** (2026-08-18): `param1` = 1 file gốc, **`param2`** = composite

Tức dslrBooth **dàn các file gốc ra param1..paramN** và composite là **param
cuối**, không phải `param2`. `extractCompositePath()` quét mọi `paramN` theo thứ
tự số và lấy giá trị cuối cùng khớp `\Prints\`, fallback về param cao nhất —
**đúng hơn tài liệu**.

> **Đừng "sửa" code cho khớp tài liệu.** Bản hardcode `param5` trước đây đã
> trượt cả 4 lần trên layout 1 kiểu (evidence kết luận 12). Tài liệu sai ở điểm
> này; log đo thật mới đúng.

### 2.3. Ba sự thật đã đo mà tài liệu không nói

1. **`session_end` bắn mỗi lần thoát màn hình chia sẻ**, kể cả khi chỉ xem lại
   thư viện ảnh — 3 lần trong 52 giây cho **một** phiên. Tài liệu chỉ ghi "When
   sharing screen completes and start screen is about to display".
2. **Retake trên màn hình chia sẻ là MỘT PHIÊN dslrBooth MỚI** (`session_end` →
   `session_start`), và **mỗi lần chụp kể cả lần bị loại đều sinh
   `file_upload param3=print` với URL fotoshare riêng**. Tắt auto-print không
   ngăn được upload của lần bị loại.
3. **Tắt auto-print đảo thứ tự `printing` ↔ `file_upload`**, và chỉ khi tắt thì
   `printing` mới là tín hiệu duyệt phân biệt được "tấm khách lấy" với "tấm
   khách bỏ". → **Tắt auto-print là điều kiện vận hành bắt buộc** (DEPLOYMENT §7d).
4. `printing.param1` có thể lệch `processing_start`'s composite ở hậu tố số bản
   in (`_1x` vs `_2x`) trên layout 4 kiểu → phải so theo **stem**, đã làm
   (`compositeStem()`).

---

## 3. Hàng đợi upload fotoshare — **đây là chỗ audit cần sửa**

Tài liệu chính thức, nguyên văn:

> "Photos and videos get uploaded from LumaBooth for Windows (dslrBooth) as fast
> as your internet connection can handle… **As long as you keep the booth app
> running while there is a connection to the internet, your files will continue
> to upload.**"

> "Go to **Settings, Sharing Status**… **Pending** means the booth app is in the
> process of uploading them" (và có mục `Sharing Status → Uploads` đếm số pending)

> "**leave the app running while connected to the internet, and the pending
> messages will send**"

> "**if the app is uninstalled while there are still pending uploads, these
> uploads will not resume upon reinstalling the app**"

> Điều kiện thất bại vĩnh viễn: gỡ app khi còn pending; **không có subscription
> đang hoạt động**; một số ISP ở Brazil chặn.

### Hệ quả — ba điều

1. **dslrBooth CÓ hàng đợi upload bền và tự retry.** Nên một lần mạng chập
   **không** làm mất ảnh. Phần "mất vĩnh viễn" của **C4 trong audit là SAI** và
   đã được đánh dấu sửa (xem `AUDIT…md` §7, C4 có ghi chú CORRECTION).
2. **Nhưng `file_upload` bắn ở thời điểm upload HOÀN TẤT**, không phải thời điểm
   chụp. Khoảng cách đó không có trần: tài liệu bảo người dùng "đợi 30 phút".
   Với một hàng chờ khách liên tục, một upload hoàn tất sau 30 phút là upload
   thuộc về một khách đã rời đi từ lâu.
3. Thất bại vĩnh viễn thật sự thu hẹp lại còn: **subscription hết hạn**, gỡ app
   khi còn pending, hoặc máy booth không bao giờ có lại internet. Trong đó
   "subscription hết hạn" là cái duy nhất có thể xảy ra giữa sự kiện mà không ai
   biết — và hệ thống **không có cách nào phát hiện**.

---

## 4. Phát hiện mới / sửa lại, từ việc đối chiếu tài liệu với code

### C4′ (SỬA LẠI C4) — upload trả về muộn bị gán cho SAI khách — **Critical**

**Sửa gì so với C4.** C4 nói "upload fail là mất ảnh vĩnh viễn, không hồi phục".
**Sai**: dslrBooth retry và sẽ gửi `file_upload` muộn (§3). Chế độ hỏng thật
nghiêm trọng hơn và khác hẳn: hệ thống **không có cách nào gán một upload đến
muộn cho đúng chủ của nó**.

**Cơ chế.** `dslrbooth-agent/src/agent.ts` đóng dấu `jobId: activeJobId` lên
event **tại thời điểm event tới**. `activeJobId` được set ở `commands.ts` khi
dispatch và **không bao giờ được xoá khi `session_end`** — chính `queueService.ts`
đã ghi điều đó: *"the Agent stamps a stale activeJobId on every forwarded event
and never clears it"* (D-06).

Server đã phòng việc này cho `processing_start`/`printing`/`session_start` bằng
cross-check với `booth_state.current_job_id`. Nhưng `onFileUpload()` **cố ý KHÔNG
cross-check** — comment của nó nói registry là khoá tra cứu đúng cho upload đến
muộn. Lập luận đó chỉ đúng **nếu jobId đóng dấu trên event là đúng**, mà theo
trên thì nó đã được biết là sai.

**Failure scenario (mạng venue chậm — hoàn toàn thường gặp).**
1. Khách A dispatch, `activeJobId = A`. A chụp. Mạng chậm → upload vào hàng đợi,
   **chưa** có `file_upload`.
2. Hết `RETAKE_GRACE_MS` → `finalizePendingPrint(A,'grace')` → `photo_url` NULL
   → `closeJobNoPhoto(A)`. Booth nhả.
3. Khách B dispatch, `activeJobId = B`. B chụp.
4. Mạng hồi phục. dslrBooth upload xong ảnh **của A** → `file_upload` bắn →
   Agent đóng dấu **`jobId = B`**.
5. `onFileUpload('B', {param2: <URL của A>})` → `getPendingPrint('B')` tồn tại,
   `status='awaiting'` → `setPendingPrintPhotoUrl('B', urlA)` → **true** → log
   `Print URL written for B`.
6. `printing` của B → `finalizePendingPrint(B,'printing')` → **gửi ảnh của A cho
   B**, và A vĩnh viễn `no_photo`.

Không có lớp nào chặn: `setPendingPrintPhotoUrl()` không so composite, không so
gì cả. `openOrOverwritePendingPrint()`'s so-sánh-composite chỉ áp dụng cho
`processing_start`.

Biến thể: nếu lúc đó booth đang IDLE (`activeJobId` còn trỏ A nhưng
`current_job_id` undefined) → `recordWalkInUpload()` → ảnh của A vào tường dưới
tên **"Khách vãng lai"** và A không nhận gì.

**Bằng chứng gián tiếp.** `pending_print` có **12/49 dòng `resolved` mà
`photo_url IS NULL`** (5 qua `grace`, 1 qua `printing`) — đúng hình dạng bước 2.
`event_photo` hiện có **0 dòng `WALKIN-*`**, nhưng đường walk-in mới có từ Phase
12 nên chưa có dịp bắn.

**Đề xuất — và tài liệu vừa cho đúng mảnh còn thiếu.**
`file_upload.param1 = file` là **đường dẫn file cục bộ**, có trong tài liệu
chính thức và **chưa được code đọc**. Với `param3='print'`, đó là chính cái
composite mà `processing_start` đã báo. Nên:

> Gán upload theo **`compositeStem(param1)`** đối chiếu
> `pending_print.composite_path`, **không** theo `jobId` do Agent đóng dấu.

Đây không phải cơ chế mới: `compositeStem()` đã tồn tại và `printing` đã dùng
đúng kỷ luật này (D11-03). Chỉ là áp cùng kỷ luật lên một event thứ hai.
Truy vấn cần thiết: `SELECT jobId FROM pending_print WHERE
<stem(composite_path)> = ?` — cần một index hoặc một cột stem.

**Phải đo trước khi làm:** log đo thật của dự án **không** hiện `param1` cho
`file_upload` (chỉ thấy `param2`, `param3`) — có thể operator đã lược, có thể
Agent có forward mà không ai log. `agentEventDetail()` cố ý chỉ log `param3` cho
`file_upload`. **Việc đo đầu tiên phải làm: bật một dòng log tạm in trọn bộ key
của payload `file_upload` trên booth thật**, xác nhận `param1` tồn tại và nó
trỏ vào `\Prints\` khi `param3='print'`.

**Trade-off.** Nếu `param1` không có thật, phương án dự phòng là bắt Agent **xoá
`activeJobId` khi `session_end`** và server **từ chối** mọi `file_upload` không
có jobId thay vì đoán — đổi "gửi sai ảnh" thành "không gửi", tức mất mát lộ ra
thay vì ngụy trang. Đó vẫn là đánh đổi đúng hướng, nhưng kém hơn hẳn việc gán
đúng.

---

### H10 — Không có cách nào biết subscription fotoshare đã hết hoặc hàng đợi upload đang ùn — **High**

Theo §3, upload chỉ chạy khi có subscription hoạt động, và trạng thái duy nhất
nhìn được là **trên máy booth**, trong `Settings → Sharing Status → Uploads`.
Extension Service không có bất kỳ đường nào đọc được con số đó, và API chính
thức **không có** endpoint nào trả về nó.

Hệ quả: subscription hết hạn giữa sự kiện → mọi upload pending đứng lại → không
`file_upload` nào tới → mọi khách chốt qua `grace` với `photo_url` NULL →
`no_photo` hàng loạt. Từ phía server, **không phân biệt được** với "khách bỏ đi
không in". `/health` nói `ok`.

**Đề xuất.** Không có API để hỏi, nên phải suy ra: Agent đã có
`runReachabilityProbe()` (probe TCP cổng 1500 mỗi 10s) — thêm vào một tín hiệu
phái sinh ở **server**: nếu N job liên tiếp chốt với `photo_url IS NULL` trong
khi `processing_start` vẫn tới bình thường, đó là chữ ký của "chụp được, upload
không ra" → cảnh báo. Đây đúng là số liệu mà **H9** (reconciliation sweep) đã
cần đếm, nên nó là cùng một việc, không phải việc thứ hai.

**Trade-off.** Suy luận gián tiếp nên có thể báo động giả khi nhiều khách thật
sự bỏ đi liên tiếp. Ngưỡng N phải đủ lớn (đề nghị 3) và cảnh báo phải nói rõ nó
là **suy luận**, kèm câu "mở Settings → Sharing Status trên máy booth để xác
nhận" — biến một cảnh báo mơ hồ thành một việc cụ thể.

---

### M10 — Mọi NAK không phải "not on the start screen" đều tiêu ngân sách retry của khách, kể cả lỗi cấu hình vĩnh viễn — **Medium**

`onAgentAck()` chỉ tách riêng `/not on the start screen/i`; mọi
`ErrorMessage` khác đi vào `handleStall()` → `requeueWithRetry()` → 3 lượt →
`failJob('agent_nak')`.

Bằng chứng production: `Incorrect password` × 2, `Cannot GET /api/start` × 1,
`ECONNREFUSED` × 1 — **không lượt retry nào có thể chữa được ba loại này**, mà
cả ba đều đốt hết budget của một khách rồi đánh dấu khách đó `failed`.

Và hai chuỗi lỗi chính thức còn lại cũng cùng loại:
`Print is not an enabled booth mode. Enable in app settings.` và
`The booth is locked` — cả hai là trạng thái cấu hình, không phải lỗi tức thời.

**Đề xuất.** Phân loại NAK thành ba nhóm thay vì hai:
- **tạm thời, thử lại** — `not on the start screen` (đã có backoff, giữ nguyên);
- **vĩnh viễn, lỗi hệ thống** — `Incorrect password`, `not an enabled booth mode`,
  `The booth is locked`, `Invalid JSON response`, `Connection failed` →
  `requeueNoRetry()` **không** tiêu budget khách + một dòng `error` + đếm vào
  `/health`. Khách giữ nguyên chỗ trong hàng; lỗi thuộc về người vận hành.
- **không rõ** — giữ hành vi hôm nay.

**Trade-off.** `requeueNoRetry` cho lỗi vĩnh viễn nghĩa là job sẽ thử lại mãi
nếu người vận hành không sửa — nên **phải** đi kèm cảnh báo `/health`, nếu không
ta đổi một vòng lặp hữu hạn thành một vòng lặp vô hạn im lặng. Matching theo
chuỗi lỗi cũng là một hợp đồng với vendor có thể đổi: phải so không phân biệt
hoa thường, và nhánh "không rõ" phải giữ hành vi cũ.

---

### M11 — Bốn loại trigger không ai dùng vẫn đi hết đường ống bền — **Medium**

`countdown` ("updates with percentage of countdown complete"), `countdown_start`,
`file_download`, `sharing_screen` đều không có nhánh xử lý nào. Nhưng mỗi event
vẫn: `fs.appendFileSync` vào `event-outbox.jsonl` (ghi đĩa đồng bộ, trên đường
chụp) → một WS frame → `logAgentEvent()` một dòng `info` → `markAgentEventSeen()`
INSERT vào `agent_event_replay` → `event_ack` quay về → `markAcked()` append
thêm một dòng vào outbox.

`countdown` là loại tệ nhất vì nó bắn theo phần trăm, tức nhiều lần mỗi lượt
chụp. Và tài liệu **không** có cách bật/tắt từng loại trigger ở phía dslrBooth —
nên lọc **phải** làm ở Agent.

**Đề xuất.** Một allow-list ở `agent.ts`'s `onEvent`: chỉ 6 loại server thật sự
xử lý mới được `outbox.append()` + gửi. Nếu muốn giữ chúng để chẩn đoán thì gửi
**không kèm `event_id`** — server có nhánh "legacy" không dedup, không ghi
`agent_event_replay`, và `logAgentEvent` vẫn in một dòng.

**Trade-off.** Lọc ở Agent là **logic trong một thành phần được thiết kế để
không có logic** (quy tắc 3), và đổi Agent nghĩa là cài lại trên từng máy booth.
Allow-list là loại logic rẻ nhất có thể (một `Set` hằng), nhưng nếu sau này
server muốn dùng `sharing_screen` thì phải cài lại Agent — nên danh sách đó nên
để **server đẩy xuống** qua `config` (cơ chế `LiveConfig` + `config_request` đã
có sẵn và đã có allow-list field D-16), chứ đừng hardcode.

---

### M12 — Trigger server của Agent mở `0.0.0.0` và **không xác thực gì** — **Medium→High**

`dslrbooth-agent/src/triggers/server.ts`: `app.listen(config.port, '0.0.0.0')`,
và `app.get('/dslrbooth-event')` không có IP allow-list, không có token, không
có kiểm gì — nó nhận `event_type` + mọi `paramN` từ query string và gọi thẳng
`config.onEvent(...)`, rồi Agent đóng dấu `activeJobId` và forward lên server.

dslrBooth chạy **trên cùng máy**, nên cổng này chỉ cần `127.0.0.1`.

**Rủi ro.** Bất kỳ ai trên LAN của địa điểm đều có thể bơm trigger giả:
`GET http://<booth>:3001/dslrbooth-event?event_type=file_upload&param3=print&param2=<url bất kỳ>`
→ Agent forward với `jobId` của khách đang chụp → server ghi vào
`pending_print.photo_url` → **gửi URL đó cho khách thật**. Và vì server tin Agent
hoàn toàn (audit §7.2), không có gì để đối chiếu.

Đây là đường tấn công **dễ hơn nhiều** so với việc đọc `AGENT_WS_TOKEN` trong
`.env` (H4): không cần quyền gì trên máy chủ, chỉ cần ở cùng mạng wifi.

**Đề xuất.** `app.listen(config.port, '127.0.0.1')`. Một dòng.
**Trade-off.** `/display` và `/display-state` của chính trigger server đang được
màn hình kiosk của booth mở — nếu màn hình đó là một **máy khác** thì bind
loopback sẽ làm nó mất. `display/launcher.ts` mở cửa sổ bằng
`openDisplayWindow(config.triggerServerPort)` tức **cùng máy**, nên loopback an
toàn; nhưng phải kiểm với người vận hành xem có ai đang mở
`http://<booth-ip>:3001/display` từ máy khác không. Nếu có, tách thành hai cổng:
trigger loopback-only, display giữ `0.0.0.0` + allow-list.

---

### L6 — `mirrorReceiver` mặc định `mode: 'standard'`, không phải mode hợp lệ của dslrBooth — **Low** (tiềm ẩn)

Xem §1.3. Sửa thành `'print'` để khớp VIEW, hoặc validate theo đúng 4 giá trị
tài liệu cho phép và từ chối ở cổng vào. Chưa nổ vì đường webhook không dùng ở
production (225/225 dòng `mode='print'`).

---

## 5. Ba tính năng chưa dùng, đối chiếu trực tiếp với các phát hiện của audit

| Tính năng dslrBooth | Giải quyết được gì | Vì sao chưa chắc nên dùng |
|---|---|---|
| **`/api/lockscreen/show` + `hide`** | **C1** (dispatch vào booth trống) và **đường walk-in**: khoá booth khi không có sự kiện / không có khách, `/api/start` khi đó trả `The booth is locked` một cách sạch sẽ. Người lạ không bấm start được → không còn upload mồ côi | Cần **PIN** cấu hình trong app, và nếu Agent mất kết nối trong lúc booth đang khoá thì không ai mở được từ xa → phải có đường mở bằng tay tại booth và phải quyết định trạng thái mặc định khi mất mạng (**fail-open** hay **fail-closed**). Đây là quyết định vận hành, không phải kỹ thuật |
| **`/api/share/email`, `/api/share/sms`** | **H3** (cửa sổ retry 3 giây) và **H9** (`NOTIFY_WEBHOOK_URL` rỗng = không khách nào nhận ảnh): một kênh gửi **độc lập hoàn toàn**, dùng hạ tầng gửi của chính dslrBooth, và server **đã có** `registration.email`/`phone` | Nó gửi **"phiên cuối"**, không phải một job cụ thể → đua trực tiếp với khách kế tiếp, đúng loại lỗi mà D-04/D-06/D-07 đã phải vá nhiều lần. Chỉ an toàn nếu gọi **ngay tại cửa chốt, khi booth còn bound** cho job đó. Và chưa biết nó có đẩy một upload đang pending đi nhanh hơn hay không — **phải đo** |
| **`/api/print?count=N`** | Cửa hồi phục cho khách bị lỗi in, hiện không có | Cũng là "ảnh của phiên cuối" → cùng vấn đề đua. Dùng được như một nút trên CMS **chỉ khi** booth đang rảnh |

**`/api/cancel`** (không có trong tài liệu, cần ≥ v8.3.0) sẽ giải quyết một việc
mà hôm nay không có cách nào làm: huỷ một phiên đã `start` nhưng không có ai
đứng đó, thay vì chờ `SESSION_TIMEOUT_MS` 300 giây. Đó là trần thiệt hại của
**C1**. Việc còn treo từ DEPLOYMENT §11 mục 4 — **ghi lại phiên bản dslrBooth
trên máy booth** — là tiền đề bắt buộc, và giờ nó không còn là việc "ưu tiên
thấp" nữa.

---

## 6. Việc đo cần làm trên booth thật, theo thứ tự giá trị

Mọi phương án ở trên đều kẹt ở cùng một chỗ: dự án chưa bao giờ ghi lại phiên
bản dslrBooth đang chạy, và `file_upload.param1` chưa bao giờ được nhìn thấy.

1. **Phiên bản dslrBooth** (`About`) — quyết định `/api/cancel` có dùng được
   không (cần ≥ 8.3.0) và API có đủ 6.40 không.
2. **Dump trọn payload `file_upload`** trên một lượt chụp thật — xác nhận
   `param1` (file cục bộ) và `param4` (album_name) có tới Agent không. Đây là
   mảnh khoá của **C4′**; mọi thứ khác về gán upload phụ thuộc nó.
3. **`Settings → Sharing Status → Uploads`** — ảnh chụp màn hình lúc bình thường,
   để biết "0 pending" trông thế nào trước khi cần đọc nó lúc có sự cố (**H10**).
4. **`/api/lockscreen/show` với PIN đã cấu hình** — xác nhận `/api/start` trả
   đúng `The booth is locked`, và xác nhận mở lại được bằng tay tại booth.
5. **`/api/share/email` ngay sau một phiên** — xác nhận nó gửi đúng ảnh phiên
   đó, và đo xem nó có đẩy upload pending đi nhanh hơn không.
6. **Có ai mở `http://<booth-ip>:3001/display` từ máy khác không** — quyết định
   M12 bind loopback được hay phải tách cổng.

---

## 7. Retake: **không tồn tại trong bề mặt tích hợp** — và đó là rủi ro kiến trúc lớn nhất của dự án

Quan sát của người dùng, đã kiểm lại và đúng: **trong 10 loại trigger và 7
endpoint API, không có bất kỳ thứ gì về retake.** Không có event `retake`,
không có `session_cancel`, không có cờ nào trên `session_start` nói "đây là lần
chụp lại", không có API nào hỏi hay điều khiển nó.

### 7.1. Retake được tài liệu hoá ở đâu — và chỉ ở đó

Nó tồn tại **chỉ như cấu hình UI**, không phải bề mặt tích hợp:

| Thứ | Vị trí | Nguồn |
|---|---|---|
| Bật/tắt **nút Retake** trên màn hình chia sẻ | `Settings → Sharing Settings → Sharing Screen` | support.lumasoft.co/en/articles/12831659 |
| Thời gian review ảnh sau khi chụp | `Settings → Capture Settings → Photo` — "Set the time to review the photo after it is taken" | support.lumasoft.co/en/articles/12831550 |
| Nút **Cancel** trong pha review ảnh (khác nút Retake) | — | release notes v8.1.26: "The cancel button now appears during photo review even when a custom 'Say Cheese' image is loaded" |
| Retake xoá ảnh của phiên hiện tại | — | *theo tóm tắt tìm kiếm: "will delete the current session's photos, videos, and final strip"* — **chưa đọc được nguyên văn bài gốc, phải xác nhận** |

Và nhà sản xuất **đang chủ động thay đổi hành vi retake**:

| Version | Ngày | Nguyên văn |
|---|---|---|
| v8.1.26 | 2026-05-12 | "The cancel button now appears during photo review even when a custom 'Say Cheese' image is loaded" |
| v8.1.28 | 2026-05-26 | "Replaced the separate photo, print, and GIF thumbnails on the sharing screen with a single…" |
| **v8.3.1** | 2026-08-12 | "Resolved an issue where **the camera could no longer be triggered after pressing Cancel or Retake**" |

> Con trỏ, thêm 2026-10-11: dòng v8.1.26 ở bảng này (và ở bảng ngay trước nó) gán câu "cancel button now appears during photo review" sai phiên bản — trên trang của hãng câu đó nằm ở v8.2.0. Xem "Đính chính 2026-10-11" ở §7.4 mục 1; dòng gốc giữ nguyên.

Phiên bản mới nhất: **v8.4.0 (2026-09-21)** — 11 ngày trước ngày audit.

### 7.2. Hệ quả: toàn bộ Phase 11 đứng trên một hành vi không được cam kết

Mô hình attempt của Phase 11 — `booth_state.attempt_open`/`attempt_no`,
`RETAKE_GRACE_MS`, cửa `grace`, nhánh retake trong `sessionAckedFromEvent()`,
`closeBoothAttempt()`, `startReleaseGraceTimer()` kèm cơ chế hoãn khi Agent
offline, ba cửa duyệt, và một phần lớn trong 1041 test — **toàn bộ** suy ra từ
một chuỗi quan sát được:

> retake trên màn chia sẻ = `session_end` rồi `session_start` mới

Chuỗi đó **đúng** (đo hai lần, 2026-08-18 §C và §D, khoảng nghỉ 3.3s và 12.3s).
Nhưng nó là **hành vi quan sát được, không phải hợp đồng**. Nhà sản xuất chưa
bao giờ ghi nó ở đâu, nên chưa bao giờ hứa giữ nó.

**Điều này chưa được ghi ở đâu trong `.planning/`.** Dự án ghi rất kỹ rằng mô
hình được *đo*; nó không ghi rằng mô hình *không được tài liệu hoá*, và hai điều
đó có hệ quả vận hành khác nhau:

- Nếu một bản cập nhật dslrBooth thôi không bắn `session_start` cho retake nữa
  (ví dụ: gộp retake vào cùng một phiên), thì:
  `attempt_no` đứng ở 1, `session_end` của lần chụp lại bị guard
  `attemptNo === 0`… không, nó sẽ **mở grace trên lần chụp bị loại**, rồi
  `finalizePendingPrint(jobId,'grace')` gửi **tấm khách đã từ chối**. Đúng cái
  lỗi mà D11-04 tồn tại để chống — quay lại qua một cửa khác.
- Và **không có gì phát hiện ra**. Không test nào chạy trên booth thật
  (`11-VALIDATION.md` còn trống — 5 kịch bản gate chưa chạy), không có assertion
  runtime nào về hình dạng chuỗi event, `/health` không biết gì về nó.
- Máy booth **không pin phiên bản** và dự án **chưa bao giờ ghi lại phiên bản
  đang chạy** (DEPLOYMENT §11 mục 4). Vendor ship 8.1.26 → 8.4.0 trong 4 tháng.

**Mức độ: High** — không phải một bug, mà là một **phụ thuộc không được bảo
đảm** nằm dưới hệ thống con phức tạp nhất trong codebase.

**Đề xuất, rẻ trước:**
1. **Pin và ghi phiên bản.** Tắt auto-update của dslrBooth trên máy booth, ghi
   phiên bản vào runbook, và coi việc nâng cấp là một thay đổi cần test lại 5
   kịch bản gate — chứ không phải một nút "Update" ai bấm cũng được.
2. **Một assertion runtime về hình dạng chuỗi.** Hệ thống đã có đủ dữ liệu:
   nếu một job đi tới `processing_start` lần thứ hai mà `attempt_no` vẫn là 1,
   thì giả định "retake = phiên mới" đã sai. Một dòng `error` + một số đếm vào
   `/health` là đủ để biến một thay đổi im lặng của vendor thành một cảnh báo.
3. **Xem §7.3** — có một lựa chọn làm *biến mất* vấn đề thay vì vá nó.

### 7.3. Lựa chọn chưa ai xét: **tắt nút Retake** ở booth

`Settings → Sharing Settings → Sharing Screen` có công tắc ON/OFF cho nút
Retake. Dự án **đã** phụ thuộc vào một cấu hình booth-side bắt buộc
(auto-print **TẮT**, DEPLOYMENT §7d — vì nếu bật thì `printing` không còn phân
biệt được tấm lấy với tấm bỏ). Đây là cấu hình thứ hai cùng loại — nhưng nó
**xoá** độ phức tạp thay vì thêm.

Tắt Retake thì:

| Mất đi | Vì sao |
|---|---|
| Lý do tồn tại của cửa sổ ân hạn | D11-06 mở grace vì một `session_end` chưa duyệt **có thể** là retake. Không có retake → `session_end` chưa duyệt chỉ có một nghĩa: khách bỏ đi → nhả booth ngay, **0 giây** thay vì 20 giây mỗi khách |
| Upload của tấm bị loại | Không còn tấm bị loại. Bất biến "never send a discarded attempt's URL" trở thành vô điều kiện đúng |
| Nhánh retake trong `sessionAckedFromEvent()`, `attempt_no >= 1` discriminator | Không còn phiên thứ hai cho cùng một job |
| Phụ thuộc không-cam-kết ở §7.2 | Không còn suy luận nào về hành vi retake để mà sai |

| Giữ lại | Vì sao |
|---|---|
| `printing` là cửa duyệt (door 1) | Vẫn cần, vì auto-print vẫn TẮT |
| `pending_print` + `compositeStem()` | Vẫn cần cho C4′ và cho in lại từ thư viện (§E) |
| Cửa `grace` và cửa `operator` | Vẫn cần, nhưng tụt xuống hàng edge-case: khách bỏ đi không bấm gì, và operator can thiệp |
| Stray `session_end` (§B), gallery reprint (§E) | Không liên quan retake, vẫn còn |

**Lợi ích vận hành đo được ngay:** hàng chờ chạy nhanh hơn
`RETAKE_GRACE_MS = 20s` cho **mỗi** khách bỏ đi không in. Với 60 khách một sự
kiện, đó là tới 20 phút booth.

**Trade-off — và đây là quyết định thương mại, không phải kỹ thuật:** khách
không ưng tấm ảnh thì vẫn phải nhận nó. Với một buồng chụp bán vé, trải nghiệm
đó có thể đắt hơn 20 phút booth. **Tôi không có cơ sở để quyết định điều này** —
nó thuộc về người bán sản phẩm. Điều tôi khẳng định được là: nếu câu trả lời
thương mại là "được, tắt", thì nó đóng được nhiều rủi ro hơn bất kỳ thay đổi mã
nguồn nào trong danh sách này, và nó **không cần viết một dòng code nào**.

> Đề nghị: **đừng xoá mã Phase 11.** Nó đã được trả tiền, có 1041 test, và sẽ
> cần lại nếu câu trả lời thương mại là "không". Chỉ cần ghi rõ trong runbook
> rằng mô hình attempt **chỉ hoạt động khi** Retake bật, và rằng tắt Retake là
> một cấu hình được hỗ trợ với hành vi đơn giản hơn.

### 7.4. Hai sửa đổi cho chính các tài liệu của dự án

1. **`/api/cancel`: dự án ghi "v8.3.0", release notes ghi `v8.2.0` (2026-06-09).**
   `07-EVIDENCE-dslrbooth-triggers.md:228` và `11-RESEARCH-OPERATOR.md:17` đều
   nói ≥ v8.3.0. Trang release notes liệt kê mục đó dưới **v8.2.0**. Hai nguồn
   lệch nhau; cách giải quyết không phải chọn một bên mà là **đọc phiên bản
   trên máy booth** — nếu nó ≥ 8.3.x thì đã vượt cả hai mốc và câu hỏi tự hết.

   #### Đính chính 2026-10-11

   Mục 1 ở trên (giữ nguyên như đã ghi ngày 2026-10-02) khẳng định trang
   release notes liệt kê `/api/cancel` dưới `v8.2.0` (2026-06-09) và rằng hai
   nguồn "lệch nhau". Khẳng định đó **sai**, và tài liệu này đã tự mâu thuẫn:
   dòng 52 ở trên trích đúng, "Release notes v8.3.0 … chỉ đáng tin từ 8.3.0".

   Đọc lại ngày 2026-10-11 từ https://dslrbooth.com/releases/lumabooth_windows/ (`releases.lumabooth.com` chuyển
   hướng về đó):

   1. `/api/cancel` xuất hiện đúng một lần trên trang `v8.3.0/` (2026-08-10) và
      không lần nào trên trang `v8.2.0/`. Câu của hãng: "Booth API's
      `/api/cancel` command now works correctly instead of returning 'Invalid
      command specified'".
   2. Mức sàn `>= v8.3.0` mà dự án ghi vì vậy **khớp** với hãng; không có hai
      nguồn lệch nhau để chọn một bên. Phần còn lại của câu hỏi là phiên bản
      chạy thật trên booth — marker hoãn MEA-01: chưa ai đo, theo dõi ở hàng
      UAT `A-14` của `.planning/UAT-PENDING-v1.1.md` và ở `19-05-PLAN.md`.
   3. Nguồn gốc nhầm lẫn là **giả thuyết**, không phải bằng chứng: trang
      `v8.2.0/` có câu "The cancel button now appears during photo review …" —
      một nút giao diện chứ không phải lệnh API — và có thể đã bị đọc lẫn với
      `/api/cancel`.
   4. Cùng nguyên nhân, một nhầm lẫn thứ hai ở §7.1: các bảng ở đó gắn câu
      "cancel button now appears during photo review" với **v8.1.26**
      (2026-05-12). Trên trang của hãng câu đó nằm ở **v8.2.0** (2026-06-09) và
      không có trên trang `v8.1.26/`. Các mốc retake đọc lại được là v8.2.0,
      v8.1.28 và v8.3.1, không phải v8.1.26.

   Chưa viết ra như sự thật: hành vi của `/api/cancel` trước v8.3.0. Ghi chú của
   hãng ("instead of returning 'Invalid command specified'") gợi ý lệnh có tồn
   tại và trả lỗi; đó là **suy luận từ câu chữ**, chưa được kiểm chứng.
2. **fotoshare.co đang bị chính nhà sản xuất gọi là "legacy".** Release notes
   v8.1.10 (2026-04-03): *"The share status page now opens in the **LumaBooth
   dashboard** instead of the **legacy fotoshare.co** site"*. Trong khi đó
   **100%** dữ liệu production đang trỏ vào đó: 23/23 `event_photo.photo_url`
   là `https://fotoshare.co/i/…`, 23/23 `image_url` là
   `https://cdn-bz-op.fotoshare.co/b/…`.
   - Làm **H7** nặng hơn: bên thứ ba giữ toàn bộ bytes ảnh đang được chính chủ
     của nó khai tử dần.
   - **Và nó đổi cách sửa M9:** đề xuất "allow-list host cho `photoUrl`"
     **không được hardcode `fotoshare.co`** — nếu làm vậy thì ngày LumaBooth
     chuyển domain, mọi ảnh bị từ chối ở cổng vào. Phải là một khoá `.env`
     dạng danh sách.
   - Điểm sáng: `isFetchableShareUrl()` **không** có host allow-list (chỉ chặn
     địa chỉ private), và `extractDirectImageUrl()` thử cả `og:image` **và**
     `twitter:image`. Hai chỗ đó đã sẵn sàng cho việc đổi nhà cung cấp —
     **đừng làm chúng chặt hơn.**
