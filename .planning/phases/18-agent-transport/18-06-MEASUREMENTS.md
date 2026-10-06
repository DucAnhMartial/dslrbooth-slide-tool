# 18-06 — Measurements (AGT-12, trigger server của Agent)

18-06 BASE: e414d2315906168ddee3bfeb2a7dea317c97b00c

Baseline đo trước khi sửa bất kỳ dòng mã nào (2026-10-06, HEAD = e414d23): Agent `22 files / 305 tests`, đều xanh.
Đây là sàn để so, không phải con số 19/280 của plan (18-03, 18-04 và 18-05 đã thêm file).

## AGT-12 — nhánh đã chọn và bằng chứng (18-06)

18-06 BASE: e414d2315906168ddee3bfeb2a7dea317c97b00c
18-06 BRANCH: branch-a-loopback

### Nhánh do một CON NGƯỜI chọn, và MEA-06 chưa có kết quả

Task 1 của plan là một `checkpoint:decision` với `gate="blocking-human"` và không `auto_select`. Agent trước dừng ở đó; người dùng trả lời
`branch-a-loopback`.

**MEA-06 chưa có kết quả, và người dùng vẫn chọn.** MEA-06 là *Operator xác nhận có hay không máy nào khác đang mở
`http://<booth-ip>:3001/display`*; Phase 13 vẫn treo ở checkpoint truy cập booth (`.planning/UAT-PENDING-v1.1.md` § A, dòng A-3).
Nên lựa chọn này được đưa ra **mà không biết liệu hiện có máy nào khác trong LAN đang mở `/display` hay không.** Ghi như vậy, không ghi
khác đi: ROADMAP § Phase 18 nói tường minh "nếu MEA-06 chưa có thì đó là thứ duy nhất phase còn chờ", và quyết định này đã đi trước nó.

**Chi phí của nhánh A, đã ghi nhận như một rủi ro được chấp nhận kèm lựa chọn của người dùng:** nhánh A bỏ khả năng mở `/display` từ MỘT MÁY
KHÁC trong LAN. Đó chính là điều MEA-06 sẽ cho biết có đang được dùng hay không. Nếu có một máy đang dùng, nhánh A làm hỏng một thứ đang chạy
(nó chỉ lộ ra ở booth, sau khi cài). Dòng UAT A-12 đòi người vận hành xác nhận không ai cần `/display` từ xa TRƯỚC KHI coi việc cài là chung cuộc.

### Đính chính tiêu chí 4 của ROADMAP (không sửa ROADMAP.md — việc đó là của người dùng)

Tiêu chí 4 viết "trigger chỉ loopback, `/display` giữ allow-list". **Vế sau không đúng với mã hôm nay.** Lệnh và kết quả nguyên văn, chạy ở
gốc repo trước khi sửa mã:

```
$ grep -rniE "whitelist|allowlist|remoteAddress|req.ip" dslrbooth-agent/src
(không có dòng nào; exit 1)
```

Zero dòng, **không phải hai**. Plan và ROADMAP/RESEARCH đều nói "hai dòng comment trong `liveConfig.ts`"; hôm nay lệnh đúng chữ đó không
trả dòng nào (có thể do 18-04 đã viết lại các comment đó). Kết luận không đổi mà còn mạnh hơn: Agent không có allow-list IP nào, không có
comment nào nhắc tới một cái. Tìm rộng hơn bằng `grep -rniE "allow-?list" dslrbooth-agent/src` chỉ ra bốn dòng comment ở `liveConfig.ts`
(10, 32, 51, 52) và tất cả nói về **allow-list khoá cấu hình** (`READ_ONLY_AGENT_CONFIG_FIELDS`), không phải IP. `DISPLAY_IP_WHITELIST` là của
**service** (`/display-screen`). Ở nhánh A điều này không phát sinh việc phải làm (không có allow-list nào để "giữ" hay để mất), nhưng người đọc
tiêu chí 4 không được suy ra rằng `/display` của Agent đã từng được bảo vệ bằng IP: trước 18-06 nó mở cho cả LAN không xác thực.

### Một dòng, và test đi trước nó (RED trên mã HEAD)

`dslrbooth-agent/src/triggers/server.ts:86`: `app.listen(config.port, '0.0.0.0', …)` → `app.listen(config.port, '127.0.0.1', …)`. Giữ nguyên
`config.port`, callback `logger.info`, `server.on('error', …)` ngay sau `listen` trong cùng khối đồng bộ, và `config.onError?.(err)`. Thêm một khối comment
nêu bốn điều plan đòi (bề mặt nghe là phép kiểm truy cập duy nhất; `/display` từ máy khác là cái mất; occupant `0.0.0.0` vẫn cho `EADDRINUSE`; không `await`
giữa `listen` và `server.on('error')`).

`test/trigger-bind.test.ts` được viết TRƯỚC khi đổi dòng đó. Chạy trên mã cũ (bind `0.0.0.0`), nguyên văn:

```
 × AGT-12: the trigger server listens on loopback only > a connect to the host's non-loopback IPv4 on the trigger port is refused
   → expected 'connected' to be 'ECONNREFUSED' // Object.is equality
 Tests  1 failed | 4 passed (5)
```

Đỏ vì **kết nối được** (`Received: "connected"`), đúng một ca đỏ; bốn ca còn lại (đối chứng, loopback, hai ca `EADDRINUSE`/thứ tự) xanh trên cả mã cũ lẫn mã mới.
Sau khi đổi: `Tests 5 passed (5)`, và `agent-lifecycle.test.ts` `10 passed` — hai ca `EADDRINUSE` ở dòng 276 và 309 (occupant bind `0.0.0.0`) **vẫn xanh**,
tức phép đo của research đứng vững trên host này.

Host này có IPv4 không-loopback (`ens18 192.168.12.100`, và `tailscale0 100.92.253.51`; probe lấy cái đầu tiên theo thứ tự `os.networkInterfaces()` là `192.168.12.100`),
nên cặp probe **chạy thật, không `it.skip`**: `5 passed`, `0 skipped`.

### Hình dạng test khác plan ở hai chỗ (ghi lại, không giấu)

1. **Năm ca, không sáu.** Plan liệt kê Test 4 là một ca `it.skip` riêng. Test 1 và Test 2 dùng `it.skipIf(<host không có IPv4 không-loopback>)` và **tiêu đề của chúng mang
   lý do** (`[SKIPPED: this host has no non-loopback IPv4 address, so there is NO automated evidence for AGT-12 here — rely on UAT A-12]`), cộng một `console.warn` mức module
   khi điều kiện đó đúng. Một ca thứ sáu chỉ để "báo" thì buộc phải có một assertion rỗng — một ca giả xanh đúng loại D-05 cấm — nên không viết nó.
2. **Hai server bind `0.0.0.0` trong file, không một.** Plan nói đúng một server (đối chứng) bind `0.0.0.0` (prohibition và gate `nZero<=2`), nhưng chính Test 5 của plan
   lại đòi occupant bind `0.0.0.0`: đó là phép đo thật "occupant trên `0.0.0.0:P` vẫn làm `127.0.0.1:P` trả `EADDRINUSE`", và nó chỉ đo được bằng một occupant như thế
   (occupant `127.0.0.1` thì hiển nhiên và không chứng minh gì cho hai ca `agent-lifecycle`). Hai plan-text mâu thuẫn nhau; tôi theo phép đo. Giảm nhẹ: hai server chỉ ở
   cổng ephemeral, mỗi cái đóng trong `finally` của chính ca của nó, vitest chạy tuần tự trong một file nên chúng không bao giờ sống cùng lúc, và file chỉ có MỘT
   chuỗi `0.0.0.0` (hằng `EVERY_INTERFACE`) — đúng cách `agent-lifecycle.test.ts` đã làm hai lần. Ca thứ ba của file (thứ tự handler) dùng occupant `127.0.0.1`.

Hai gate nguồn/hình dạng ghi trong plan **không sai** trên mã plan quy định (khác 18-03 và 18-05): chạy cả hai trên mã mới cho
`AGT-12 SOURCE OK` và `AGT-12 TEST SHAPE OK` (`co 1 tham chieu 0.0.0.0`).

### Mutation (D-05)

Bản `HEAD` của file lưu ở scratchpad TRƯỚC khi phá (`git show HEAD:dslrbooth-agent/src/triggers/server.ts > $SCRATCH/server.new.head`, HEAD = `70a678a`, mã đã đổi).
Khôi phục bằng `git checkout --`, KHÔNG `git stash`. Sau mỗi lần: `cmp` sạch và `git status --short` chỉ còn hai đường GSD ghi (`.planning/state.json`, `.planning/milestone.lock`).

#### MUT-A12-i — trả `'127.0.0.1'` về `'0.0.0.0'`

```
$ sed -i "s/app.listen(config.port, '127.0.0.1'/app.listen(config.port, '0.0.0.0'/" dslrbooth-agent/src/triggers/server.ts
$ npx vitest run test/trigger-bind.test.ts
 × AGT-12: the trigger server listens on loopback only > a connect to the host's non-loopback IPv4 on the trigger port is refused 88ms
   → expected 'connected' to be 'ECONNREFUSED' // Object.is equality
AssertionError: expected 'connected' to be 'ECONNREFUSED' // Object.is equality
Expected: "ECONNREFUSED"
Received: "connected"
 Tests  1 failed | 4 passed (5)
```

**Test 1 đỏ vì KẾT NỐI ĐƯỢC** (`Received: "connected"`), không vì `EHOSTUNREACH`, DNS, hay timeout — probe trả tên lỗi OS nguyên văn và `TIMEOUT` riêng, nên một lý do mạng
khác sẽ hiện thành một chuỗi khác. **Test 2 (đối chứng) vẫn XANH** ở mutation này (cả bốn ca còn lại xanh), và đó là bằng chứng duy nhất rằng cặp probe đo đúng một biến:
cùng helper địa chỉ, cùng kiểu cổng, cùng `net.connect`, chỉ địa chỉ bind khác. Gate nguồn của plan cũng đỏ trên mutation này:
`app.listen VAN BIND 0.0.0.0: /dslrbooth-event khong xac thuc gi, nen be mat nghe LA phep kiem truy cap duy nhat (audit M12, ASVS V4)`, rc 1.

`RESTORED_CMP_OK`

#### MUT-A12-ii — đưa `server.on('error', …)` ra sau một `setTimeout`

```
$ python3: server.on('error', …) → setTimeout(() => server.on('error', …), 0)
$ npx vitest run test/trigger-bind.test.ts
 × … a port already held on every interface still reaches onError as EADDRINUSE (the two agent-lifecycle cases keep their meaning) 25ms
   → expected [] to have a length of 1 but got +0
 × … onError fires within ONE turn of the event loop of createTriggerServer returning (the handler is registered in the same synchronous block as listen) 7ms
   → expected false to be true // Object.is equality
 Tests  2 failed | 3 passed (5)
Vitest caught 2 unhandled errors during the test run.
Error: listen EADDRINUSE: address already in use 127.0.0.1:42655
```

**Plan dự đoán sai một chỗ: đỏ hai ca, không một.** Plan nói chỉ Test 6 (thứ tự handler) đỏ. Đo được: Test 6 đỏ **và cả ca `EADDRINUSE` (Test 5)** đỏ, vì Test 5 cũng assert `onError` sau
đúng một `setImmediate` — hai ca kiểm cùng một tính chất từ hai phía (occupant `0.0.0.0` và occupant `127.0.0.1`). Test 1, Test 2 và Test 3 (loopback) vẫn XANH như plan nói. Không bẻ gate hay mã
theo lời plan. Thêm một quan sát có thật: vì sự kiện `error` phát ra khi chưa có listener, Node ném `Uncaught Exception: listen EADDRINUSE` — **đúng thứ mà `onError` được thêm vào để ngăn** (header
`TriggerServerConfig`: một cổng đang bị chiếm là một exception không bắt), và vitest báo nó thành `unhandled errors` nên chạy sẽ exit non-zero kể cả khi không có assertion nào đỏ. Gate nguồn đỏ:
`CO MOT BIEN BAT DONG BO GIUA app.listen VA server.on(error): handler phai duoc dang ky trong CUNG khoi dong bo`, rc 1.

`RESTORED_CMP_OK`

### Nửa phía Node của rủi ro `::1`, đo trong scratchpad (không phải test)

`::1` là rủi ro **sống và chưa kiểm** mà lựa chọn nhánh A mang theo. Đo trên host này (Node v24.15.0), server bind `127.0.0.1`:

```
127.0.0.1 -> connected
::1       -> ECONNREFUSED
localhost -> connected          (lookup localhost = [{"address":"127.0.0.1","family":4}] — host Linux này; nói gì về Windows thì KHÔNG)
```

Vậy nếu dslrBooth được cấu hình `localhost` và Windows phân giải `localhost` ra `::1` trước, trigger sẽ bị `ECONNREFUSED` và **mất hẳn**. Nửa phía dslrBooth/.NET (có làm thế không) vẫn
`[ASSUMED]` — 18-RESEARCH A4, nguồn Tertiary, mức tin cậy thấp nhất — và README của Agent ghi URL là `127.0.0.1` nên cấu hình được tài liệu hoá không dính, chỉ cấu hình tay `localhost` mới dính.
Dòng UAT A-12(a) đòi đọc URL nguyên văn TRƯỚC khi cài.

**Có bind cả hai dạng loopback không?** Cân nhắc và **KHÔNG làm**. Bind thêm `::1` nghĩa là một `listen` thứ hai (hoặc `http.createServer(app)` được lắng nghe hai lần), một handler `error`
thứ hai, một đường `close` thứ hai, và một ca lỗi mới trên host không có IPv6 (`EADDRNOTAVAIL`) mà `onError` hiện coi là "cổng đang bị chiếm" — tức nó sẽ làm `performStart` báo thất bại trên một host
vốn hoạt động. Nó cũng làm vô hiệu hoá cổng nguồn của plan (một `app.listen` duy nhất, một dòng) và vượt `files_modified`. Nó không làm yếu `ECONNREFUSED` từ địa chỉ LAN, nhưng "rẻ" thì không: nó là một bề mặt mới
để sai ở đúng chỗ plan này cố giữ nhỏ. Rủi ro được đóng bằng một dòng UAT (đọc URL), không bằng mã. Nếu A-12(a) thấy `localhost`, phương án rẻ nhất là sửa URL trong dslrBooth thành `127.0.0.1`, không phải sửa Agent.

## Còn chờ

- **Bằng chứng topology (A-12)**: `curl` từ một máy KHÁC trong LAN bị từ chối trong khi dslrBooth cục bộ vẫn gọi được. Test tự động chỉ chứng minh BIND.
- **`build:exe` chưa chạy** (D-03, và `npm run build` không chạy `pkg`). Plan này không đổi gì phụ thuộc `pkg`; `crypto.randomUUID` trong target `node18-win-x64` vẫn là `[ASSUMED]` từ 18-05 (A-11(a)). Không khẳng định kết quả `build:exe` nào.
- **MEA-06 vẫn chưa có kết quả.**

## AGT-12 — rủi ro dư (18-06)

Nhánh A **không** đóng hết. Ba điều, không thứ nào là việc plan này đã giải quyết:

1. **Một tiến trình CỤC BỘ trên máy booth vẫn gọi được `/dslrbooth-event`**, vẫn bơm được một event giả (`file_upload`, `session_end`, …), và vẫn tăng được **bộ đếm thế hệ AGT-08 của 18-05**
   (`agent.ts:210` tăng nó trong `onEvent` khi `eventType === 'session_start'`, TRƯỚC bộ lọc AGT-11, và `commands.ts` so nó với ảnh chụp lúc vào `start_session`; nên một `session_start` giả từ tiến trình cục bộ làm một vòng retry `start_session` đang chờ bị huỷ với ack
   `a local session started while waiting for the start screen`). Không nhánh nào đóng ca này; nó ngoài phạm vi AGT-12. Đây là rủi ro dư được CHẤP NHẬN, không phải rủi ro đã giải: kẻ tấn công phải đã chạy mã trên PC booth.
2. **`/display-state` — tác dụng phụ có lợi, chỉ với nhánh A.** Nó trả `guestName` và `upNext[].name` (tên khách) và trước 18-06 mở cho cả LAN không xác thực. Bind `127.0.0.1` đóng nó
   (T-18-17 `mitigate`). Nhánh B và route-gate sẽ GIỮ NGUYÊN nó; vì nhánh A được chọn nên không có lỗ riêng tư nào còn mở từ đây. Nó không phải mục tiêu của AGT-12 và không nên được kể là "đã làm".
3. **Chi phí đã chấp nhận của nhánh A: không còn mở `/display` từ máy khác được, và lựa chọn được đưa ra khi MEA-06 chưa có kết quả.** Nếu có một máy đang dùng, nó hỏng sau khi cài ở booth. Dòng UAT A-12(b) đòi xác nhận
   TRƯỚC khi coi việc cài là chung cuộc. Cộng rủi ro `::1` ở mục trước (chưa kiểm phía .NET).

Tiêu chí 4 của ROADMAP, đọc đúng chữ: "trigger chỉ loopback" — đạt ở mức bind (đã chứng minh trên host này); "`/display` giữ allow-list" — **vế này không đúng và không được làm** (không có allow-list IP nào trong Agent, xem đầu bản ghi),
và ROADMAP.md **không** được sửa trong plan này. Việc đổi chữ tiêu chí là của người dùng.

## Số liệu

- Agent: trước `22 files / 305 tests`; sau `23 files / 310 tests` (`+trigger-bind.test.ts`, 5 ca, 0 skipped). `tsc --noEmit` rc 0; `npm run build` rc 0.
- Server `mirror-request` không đổi dòng nào ở plan này nên suite server (116/1360) không chạy lại ở đây.
- Baseline production không chạm: không `pm2`, không `mirror-request/data/`, không crontab, không `state.sync`, không `build:exe`, không máy booth, không firewall.
