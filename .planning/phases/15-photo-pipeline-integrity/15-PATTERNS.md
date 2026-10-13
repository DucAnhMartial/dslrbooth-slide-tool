# Phase 15: Photo Pipeline Integrity - Pattern Map

**Mapped:** 2026-10-13 (HEAD `d778c00`)
**Files analyzed:** 14 file mới/sửa
**Analogs found:** 11 có analog / 14 (3 chỉ có analog một phần hoặc không có)

Mọi đường dẫn dưới đây tương đối so với gốc repo. Hai cây mã tách biệt: `mirror-request/` (server) và `dslrbooth-agent/` (Agent). Mọi analog nằm trong git-tracked source (đã kiểm `git ls-files` cho `queueService.ts`, `loopbackOnlyFetch.ts`, `agent.ts`). Không dùng `.planning/codebase/*.md`.

## Đối chiếu số dòng của 15-RESEARCH.md với HEAD

Phần lớn số dòng **đúng**. Sai lệch / điểm cần để ý:

| Mục research | Research ghi | HEAD | Ghi chú |
|---|---|---|---|
| `compositeStem` | `queueService.ts:675` private | `:675`, `private compositeStem` | đúng |
| `onFileUpload` | `:1506` (research) / `:1512` (CONTEXT) | hàm ở `:1506`, dòng `photoUrl` ở `:1512` | cả hai đúng, khác đối tượng |
| `recordWalkInUpload` / `recordWalkInPhoto` | `:1582` / `:1589` | đúng; dòng `photoUrl` lặp ở `:1585` | đúng |
| `recordPhotoHistory` | `:1632` | `:1632` | đúng |
| `resolvePhotoImageUrl` | `:1702` | `:1702-1712` | đúng |
| `sessionEnded()` | không có số | định nghĩa ở `:434`, comment 0,5s/1s ở khoảng `:463-468` (CONTEXT ghi 465-467) | đúng xấp xỉ |
| `serveUploadedAsset` | `:309` | `:309-374` | đúng |
| `sniffImageKind` / `EXTENSION_FOR_KIND` / `ALLOWED_TYPES` | `:106` / `:64` / `:44` | đúng | `EXTENSION_FOR_KIND` và `ALLOWED_TYPES` đều **không export**, `type AllowedKind` cũng không export (`:51`) |
| `toCSV` | `config.ts:88` | `:88-92` | đúng |
| `CMS_UPLOAD_DIR` / `MAX_BYTES` | `:175` | `:175-176` | đúng |
| `fail-fast production` | `config.ts:149-153` | `:149-154` | đúng (lệch 1 dòng cuối) |
| `NOTIFY_SWEEP_LIMIT` | `:265` | `:265` | đúng |
| `getDueNotifications` | `:1953` | `:1953-1961` | đúng |
| `sweeping` flag | `:22`, `:97-98`, `:123` | đúng | đúng |
| `healthRoute` cửa sổ fail-closed | `:263-281` | `:263-278` mở nhánh, `:278` mở `else`; đọc ở `:282-301` | OBS-02 ở `:295-301` (CONTEXT ghi 295-300) |
| `app.ts` mount `/uploads` | `:266-275` | `:265-276` | đúng |
| `agent.ts` session_end | `:211-213` | `:211-213` | đúng |
| `agent.ts` stamp | `:253` | `:253` | đúng |
| `commands.ts` stamp | `:107` | `:107` (`:89`, `:139` cũng gọi `setActiveJobId(undefined)`) | đúng |
| `triggers/server.ts` | `:60`, `:66` | đúng | đúng |
| `imageUrlResolver.ts` | `MAX_BODY_BYTES :34`, `:37`, `redirect :128` | `:34`, `:37`, **`:128`** | research ghi `:127`, thực tế `:128` (lệch 1) |
| `localStore.ts` comment D-10 cần sửa | `:840-852` | các dòng comment "photo_url is a URL, not bytes" và "NO AUTOMATIC DELETE" nằm ở `:842-852` | đúng |
| `deleteEventPhotos` / `deleteEventPhoto` / `deleteEvent` | `:2496` / `:2548` / `:2572` | đúng | đúng |
| `getPendingPrint` cảnh báo "không lọc status" | `:2060-2065` | `:2058-2065` | đúng |

Không có số dòng nào lệch quá 1-2 dòng. Hai điều research nói **đã kiểm**: `app.ts` mount và `healthRoute` đều khớp.

## File Classification

| File mới/sửa | Role | Data Flow | Analog gần nhất | Chất lượng |
|---|---|---|---|---|
| `mirror-request/src/queue/compositeStem.ts` (mới, tách hàm) hoặc export trong `queueService.ts` | utility | transform | `queueService.ts:675-680` (chính nó) | exact |
| `mirror-request/src/queue/queueService.ts` (sửa `onFileUpload`, `recordWalkInUpload`) | service | request-response | `queueService.ts:1506-1606` | exact (tự sửa) |
| `mirror-request/src/state/localStore.ts` (hàm đọc cửa sổ, hàm đọc theo stem, `listEventPhotoJobIds`) | model/store | CRUD | `getDueNotifications` `:1953`, `countCompletedWithoutNotification` `:1769` | role-match |
| `mirror-request/src/photos/photoUrlPolicy.ts` (PHO-05) | utility | transform | `isFetchableShareUrl` `imageUrlResolver.ts:54` + `toCSV` | role-match |
| `mirror-request/src/photos/photoAssetStore.ts` (PHO-03) | service | file-I/O + streaming | KHÔNG CÓ analog (xem mục dưới) | none |
| `mirror-request/src/cms/uploadHandler.ts` (export `EXTENSION_FOR_KIND`) | utility | transform | chính nó | exact |
| `mirror-request/src/app.ts` (route `/photos/:filename`) | route | request-response | `app.ts:265-276` | exact |
| `mirror-request/src/photos/photoImageSweeper.ts` (PHO-04) | service | batch | `notifications/notificationService.ts:74-125` | exact (khuôn) |
| `mirror-request/src/config.ts` + `types.ts` + `.env.example` + `vitest.config.ts` | config | n/a | `config.ts:88-92,127-153,175-176,265` | exact |
| `mirror-request/src/ops/healthRoute.ts` (PHO-06 + sửa chữ OBS-02) | route | request-response | `healthRoute.ts:263-301` | exact |
| `mirror-request/src/display/imageUrlResolver.ts` + `localStore.ts:842-852` (sửa comment D-10) | docs | n/a | chính chúng | n/a |
| `mirror-request/.gitignore` | config | n/a | dòng `data/uploads/` | exact |
| `dslrbooth-agent/src/agent.ts` (D-04 lớp Agent) | service | event-driven | KHÔNG CÓ analog về timer compare-and-clear | partial |
| `mirror-request/test/*.test.ts` mới | test | n/a | `test/queue-file-upload-print.test.ts`, `test/event-photo-image-url.test.ts`, `test/helpers/loopbackOnlyFetch.ts` | role-match |

## Pattern Assignments

### `compositeStem` (PHO-01 Nhánh A) — export khỏi `queueService.ts`

**Analog:** `mirror-request/src/queue/queueService.ts:675-680` (hiện `private`, thân hàm không dùng `this`).

```typescript
  private compositeStem(compositePath: string): string {
    const normalized = compositePath.replace(/\\/g, '/').trim();
    const base = normalized.split('/').pop() ?? normalized;
    const withoutExtension = base.replace(/\.[^./]+$/, '');
    return withoutExtension.replace(/_\d+x$/i, '');
  }
```

Dùng hiện tại ở `:760`: `if (this.compositeStem(compositePath) !== this.compositeStem(heldPath)) {`. Hàm thuần nên tách thành hàm module-level export, giữ method private gọi vào nó (không đổi hành vi `:760`). Research xác nhận không test nào gọi trực tiếp.

**Cảnh báo cho planner:** `extractCompositePath` (`:639`) quét cả `param2` (là URL) nên **không** dùng cho `file_upload`; đọc `payload.param1` trực tiếp.

### `queueService.ts` — `onFileUpload` / `recordWalkInUpload` (PHO-01, PHO-05)

**Điểm chen:** dòng `queueService.ts:1512` và `:1585` cùng biểu thức, phải gom về MỘT hàm chấp nhận URL:

```typescript
    const photoUrl = String(payload.photoUrl ?? payload.param2 ?? '');
    if (!photoUrl) {
      queueLogger.warn(`Print upload for ${jobId} carried no URL in photoUrl or param2`);
      return;
    }
```

Bảng đường đi sau khi sửa Nhánh A (research §Bảng đường đi): dòng 4 (`:1553` `setPendingPrintPhotoUrl(jobId, photoUrl)` khi `jobId` đóng dấu = B nhưng ảnh của A) là chỗ phải chặn. Kỷ luật idempotency nằm trong SQL (PROJECT.md): 0 dòng khớp stem -> không định danh; 1 dòng -> gán; >1 dòng -> từ chối + log, không đoán. Lưu ý `getPendingPrint` cố ý **không lọc status** (`localStore.ts:2058-2065`, trích):

```
  // Deliberately unfiltered by status. ... Do NOT add a `WHERE status = 'awaiting'` or an expiry predicate
  // here: filtering expired rows out would make a late-but-legitimate print
  // indistinguishable from a photo produced with no session awaiting one, and
  // the service would drop a real guest's photo.
```

Hàm tra stem mới trong `LocalStore` phải giữ nguyên nguyên tắc này.

Từ chối ghi log: pattern có sẵn `queueLogger.warn(...)` / `queueLogger.info(...)` (`:1514`, `:1555`). Không đưa URL vào log (D-13; `mask()` không che URL). Ghi lý do + hostname.

Nhánh B (D-03, one-way, cần `checkpoint:decision`): ở nhánh `:1188-1193`

```typescript
} else if (eventType === 'file_upload' && payload) {
  if (jobId) {
    this.onFileUpload(jobId, payload);
  } else if (this.store.getBoothCurrentJobId() === undefined) {
    this.recordWalkInUpload(payload);
```

Nhánh B bỏ `recordWalkInUpload` và từ chối kèm một dòng log. Trường hợp "S undefined, C có job" (dòng 2 của bảng) hôm nay bỏ im lặng không log; nhánh log này mới phải thêm. Lớp server của D-04 (từ chối `file_upload` có `jobId` của phiên đã `session_end` quá N giây) cần ngưỡng đọc từ cùng khoá `.env` với Agent (xem mục Agent bên dưới).

### `localStore.ts` — hàm sweep PHO-04 và cửa sổ

**Analog 1 (LIMIT vô điều kiện):** `localStore.ts:1953-1961`

```typescript
  getDueNotifications(now: number, limit: number): Array<{ jobId: string; photoUrl: string; attempts: number }> {
    const safeLimit = Number.isFinite(limit) && limit >= 1 ? Math.floor(limit) : 1;
    return this.db.prepare(`
      SELECT jobId, photoUrl, attempts FROM notification_record
      WHERE status IN ('pending','retrying','sending') AND dueAt <= ? AND photoUrl IS NOT NULL
      ORDER BY attempts ASC, dueAt ASC
      LIMIT ?
    `).all(now, safeLimit) as Array<{ jobId: string; photoUrl: string; attempts: number }>;
  }
```

Copy: kẹp `safeLimit` về >=1, `LIMIT ?` nằm trong chuỗi SQL, không tuỳ chọn.

**Analog 2 (cửa sổ hai cận trong WHERE):** `localStore.ts:1751` header ("The window [fromMs, toMs] is REQUIRED and lives INSIDE the WHERE") và `countCompletedWithoutNotification(fromMs, toMs)` `:1769`. Hàm sweep mới có predicate dạng `image_url IS NULL AND captured_at >= ? AND captured_at <= ? ORDER BY captured_at DESC LIMIT ?` (cộng `event_id = ?` vì chỉ mục `idx_event_photo_event_captured` mở đầu bằng `event_id`).

Theo CONTEXT Claude's Discretion 2: predicate phải mở rộng thành "NULL hoặc không bắt đầu bằng tiền tố route local" nếu tải bytes lỗi mà `image_url` = URL CDN.

**Ghi:** khuôn `setEventPhotoImageUrl` `:2422-2427` (`UPDATE event_photo SET image_url = ? WHERE jobId = ?`, trả `changes === 1`).

**Xoá bản local (H7):** `deleteEventPhotos(eventId)` `:2496` chỉ trả số dòng, không trả `jobId`; `deleteEvent` `:2572-2581` là một transaction. Cần `listEventPhotoJobIds(eventId)` đọc **trước** khi xoá, xoá file **sau** khi transaction commit, best-effort + log. Ba đường xoá: `cmsPhotoRoutes.ts:196` (clear), `:259` (delete một ảnh), `cmsEventRoutes.ts:528` (`deleteEvent`).

### `photos/photoImageSweeper.ts` (PHO-04)

**Analog:** `mirror-request/src/notifications/notificationService.ts:22,74-125` (khuôn start/stop/sweep + cờ re-entrancy).

```typescript
  private timer: NodeJS.Timeout | null = null;
  private sweeping = false;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.sweep();
    }, this.sweepIntervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async sweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const now = Date.now();
      const due = this.store.getDueNotifications(now, this.sweepLimit);
      for (const row of due) {
        ...
        try {
          await this.attemptDelivery(row);
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          notifyLogger.warn(`Notification sweep: unexpected error on job ${row.jobId}, continuing: ${reason}`);
        }
      }
    } finally {
      this.sweeping = false;
    }
  }
```

Cấu hình: `config.ts:253` (`NOTIFY_SWEEP_INTERVAL_MS`, mặc định `3_000`) và `:265` `NOTIFY_SWEEP_LIMIT: toNum('NOTIFY_SWEEP_LIMIT', 5)` là khuôn tên khoá (`PHOTO_SWEEP_*`). Lưu ý comment `notificationService.ts:86-92`: cờ `sweeping` chỉ là defence in depth, tính đúng đắn nằm ở predicate SQL; PHO-04 cũng vậy, thêm tập `inFlight` theo `jobId` như research đề xuất (**không có analog** cho `inFlight`, mới hoàn toàn).

Vòng đời đăng ký: `index.ts:71-72` (`queue.start(); notifier.start();`) và `:81-82` (`stop()`). Timer `unref()`: khuôn `agentServer.ts:17,81,349` (`this.replayPurgeTimer.unref()`).

**Dùng chung hàm với đường chính:** sweep phải gọi `resolvePhotoImageUrl` (hoặc hàm tách chung), không viết bản thứ hai. Hiện `resolvePhotoImageUrl` là `private` method của `QueueService` (`:1702-1712`) và dùng `this.resolveImageUrl` (seam `bindImageUrlResolver` `:413`, mặc định `:204-205`). Planner cần chọn: để sweeper nhận một callback `(jobId, shareUrl) => Promise<void>` do `QueueService` truyền vào, hoặc đưa logic xuống lớp dùng chung.

### `queueService.ts` `resolvePhotoImageUrl` — điểm chen PHO-03

**Analog / hiện trạng:** `queueService.ts:1702-1712`

```typescript
  private async resolvePhotoImageUrl(jobId: string, shareUrl: string): Promise<void> {
    try {
      const direct = await this.resolveImageUrl(shareUrl);
      if (!direct) return;
      if (this.store.setEventPhotoImageUrl(jobId, direct)) {
        queueLogger.info(`Resolved display image for ${jobId}`);
      }
    } catch (err) {
      queueLogger.warn(`Image resolution failed for ${jobId}: ${(err as Error).message}`);
    }
  }
```

PHO-03 chen sau `const direct = ...` (dòng `:1704`), trước `setEventPhotoImageUrl`. Cả đường khách (`:1682` `void this.resolvePhotoImageUrl(jobId, photoUrl)`) và walk-in (`:1604`) đều đi qua đây.

**Kỷ luật "history fails alone"** (copy cho PHO-03): `queueService.ts:1632-1646`

```typescript
  private recordPhotoHistory(jobId: string, photoUrl: string): void {
    try {
      this.writePhotoHistory(jobId, photoUrl);
    } catch (err) {
      // ... History is the strictly less important of the two; it fails alone.
      queueLogger.warn(
        `Print upload for ${jobId} could not be recorded to photo history: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
```

Ghi file local nằm trong `try/catch` **lồng riêng** bên trong `resolvePhotoImageUrl`, sao cho lỗi đĩa/tải không ngăn việc đặt `image_url` = URL CDN như hôm nay. Thứ tự "dòng đã an toàn rồi mới đi hỏi bên thứ ba" đã có ở `writePhotoHistory` (`recordEventPhoto` `:1658` rồi `void this.resolvePhotoImageUrl` `:1682`); không được `await` mạng trong đường sự kiện.

### `photos/photoAssetStore.ts` (PHO-03) — KHÔNG CÓ ANALOG

Không file nào trong repo tải một URL do bên thứ ba quyết định rồi ghi xuống đĩa. Khuôn gần nhất là hai nửa rời nhau, đều khác ở điểm quan trọng:

- **Nửa ghi:** `cms/uploadHandler.ts` (`:265` `const filename = \`${randomUUID()}.${EXTENSION_FOR_KIND[kind]}\``, `:285` log chỉ ghi `safeId`) nhận bytes từ client đã xác thực qua base64, kích thước đo từ `decoded.length` rồi mới sniff. Khác: nguồn bytes là request đã có sẵn trong bộ nhớ, không phải luồng từ mạng ngoài; không có redirect, không có SSRF, không có trần đo theo luồng.
- **Nửa fetch:** `display/imageUrlResolver.ts:114-140` (`resolveDirectImageUrl`) có `AbortController` + timeout, nhưng `redirect: 'follow'` ở `:128` (PHO-03 phải `manual`) và `(await res.text()).slice(0, MAX_BODY_BYTES)` ở `:133` đọc **toàn bộ** thân rồi mới cắt (PHO-03 phải đo theo luồng, huỷ ngay khi vượt trần). Không copy hai điểm đó.

Phần dùng lại được:

```typescript
export function sniffImageKind(head: Buffer): AllowedKind | undefined { ... }   // uploadHandler.ts:106
const SNIFF_LENGTH = 12;                                                        // :92
const EXTENSION_FOR_KIND: Record<AllowedKind, string> = { png:'png', jpeg:'jpg', gif:'gif', webp:'webp' }; // :64-69
```

Việc cần làm ở `uploadHandler.ts`: export `EXTENSION_FOR_KIND` (và `AllowedKind` hoặc một helper `extensionForKind(kind)`). Tên file `data/photos/<jobId>.jpg` trong ROADMAP chỉ đúng với JPEG; đuôi phải theo kind đã sniff. Kiểm `^[A-Za-z0-9_-]{1,64}$` trước khi dùng `jobId` làm tên file (walk-in là `WALKIN-<hex>`, `queueService.ts:1595`).

Hình dạng cần xây mới (theo CONTEXT/research, không có mã mẫu): allow-list host áp cho **URL ảnh** (khớp trùng hoặc tên miền con); `redirect: 'manual'` và kiểm lại allow-list ở mỗi hop; trần dung lượng theo luồng; `sniffImageKind` trên 12 byte đầu **trước khi ghi**; ghi `wx` hoặc tạm + `rename`. Fixture test: dùng `installLoopbackOnlyFetch()` (xem phần Test), nhưng nhớ giới hạn (a) trong header của helper: wrapper `globalThis.fetch` **không thấy** hop redirect khi `redirect: 'follow'`; vì PHO-03 dùng `manual`, mỗi hop là một lần gọi `fetch` riêng nên helper sẽ thấy, và đó là điểm test redirect-sang-host-lạ có giá trị.

### `app.ts` — route `/photos/:filename` (PHO-03)

**Analog:** `mirror-request/src/app.ts:265-276`

```typescript
  app.get(
    '/uploads/:filename',
    (req, res, next) => {
      const ip = clientIp(req);
      if (!isWhitelisted(ip, [...config.DISPLAY_IP_WHITELIST, ...config.CMS_IP_WHITELIST])) {
        log.warn(`Blocked /uploads from non-whitelisted IP: ${ip}`);
        return res.status(403).json({ error: 'Forbidden' });
      }
      next();
    },
    serveUploadedAsset(config.CMS_UPLOAD_DIR),
  );
```

Copy nguyên khuôn, đổi path thành `/photos/:filename` và `config.PHOTO_STORE_DIR`. `serveUploadedAsset(uploadDir)` (`uploadHandler.ts:309-374`) nhận thư mục làm tham số nên dùng lại không cần sửa: `path.basename` -> kiểm `path.dirname(resolved) !== root` -> `statSync/openSync` -> đọc 12 byte -> `sniffImageKind` -> `Content-Type` từ `ALLOWED_TYPES` + `X-Content-Type-Options: nosniff`; mọi lỗi là `genericNotFound`. Không dùng `express.static`. Không dùng `STORED_ASSET_URL_RE` (`:93`, chỉ tên UUID). `cmsPhotoPages.ts:112-116` `isRenderableImageUrl` đã chấp nhận `url.startsWith('/')` nên thumbnail CMS hiện được `image_url` dạng `/photos/...`.

### `photos/photoUrlPolicy.ts` (PHO-05)

**Analog 1 (hình dạng hàm thuần chặn URL):** `display/imageUrlResolver.ts:54` `isFetchableShareUrl(raw)`: chặn scheme ngoài http(s), loopback và dải riêng. **Không được sửa** (ROADMAP cấm), nhưng là khuôn kiểu chữ ký `(raw: string) => boolean`. Khác: nó không có allow-list host. `extractDirectImageUrl` (`:90`) cũng cấm sửa.

**Analog 2 (khoá danh sách `.env`):** `config.ts:88-92`

```typescript
  const toCSV = (key: string, fallback: string[]): string[] => {
    const val = get(key);
    if (!val) return fallback;
    return val.split(',').map(s => s.trim()).filter(Boolean);
  };
```

Dùng: `config.ts:127,132,139`. Tiền lệ fail-fast production `config.ts:149-151`:

```typescript
  if (isProduction && displayIpWhitelist.length === 0) {
    errors.push('DISPLAY_IP_WHITELIST must be configured in production with the real display-machine addresses (D-09, Assumption A4)');
  }
```

Copy cho allow-list host: rỗng ở production -> lỗi khởi động, ở dev/test -> cho mọi host https. Module chính nhận danh sách qua tham số (không đọc config bên trong), literal `fotoshare.co` chỉ ở `.env.example`, không ở mã (gate tĩnh SC4 chỉ quét module này và `config.ts`, vì comment ở `localStore.ts:858,863` và 4 file khác có literal). Kiểu khai báo: `types.ts:296-297` cạnh `CMS_UPLOAD_*`.

### Khoá `.env` `PHOTO_STORE_DIR` (config)

**Analog:** `config.ts:175-176`

```typescript
    CMS_UPLOAD_DIR: get('CMS_UPLOAD_DIR') ?? './data/uploads',
    CMS_UPLOAD_MAX_BYTES: toNum('CMS_UPLOAD_MAX_BYTES', 5_242_880),
```

Thêm `PHOTO_STORE_DIR: get('PHOTO_STORE_DIR') ?? './data/photos'` (và một khoá trần byte, có thể mượn tên theo mẫu `CMS_UPLOAD_MAX_BYTES`). `.env.example:78-85` có comment "CMS_UPLOAD_DIR must stay OUTSIDE the code directory" và giá trị mẫu. `vitest.config.ts` pin sẵn env cho test: thêm khoá mới có mặc định an toàn ở đó (không dựa `.env` máy). `mirror-request/.gitignore` hiện **chỉ** có `data/uploads/` (kèm một khối comment dài giải thích lý do); thêm `data/photos/` **trong cùng commit** tạo thư mục, theo cùng phong cách comment (ảnh khách là dữ liệu cá nhân).

### `healthRoute.ts` — PHO-06 và OBS-02

**Analog (fail-closed + cảnh báo trong cửa sổ):** `ops/healthRoute.ts:263-301`

```typescript
  const windowFrom = nowMs - deps.config.HEALTH_RECONCILE_LOOKBACK_MS;
  const windowTo = nowMs - deps.config.HEALTH_RECONCILE_GRACE_MS;
  if (!Number.isFinite(windowFrom) || !Number.isFinite(windowTo) || windowTo <= windowFrom) {
    warnings.push('The reconciliation check is disabled: its window is empty or invalid ...');
  } else {
    ...
    const printNoPhoto = deps.store.countResolvedPendingPrintsWithoutPhotoUrl(windowFrom, windowTo);
    if (printNoPhoto > 0) {
      warnings.push(
        `${printNoPhoto} print slot(s) were resolved with no photo link: the signature of an upload that ` +
          'arrived late and was attributed to the wrong customer.',
      );
    }
  }
```

Chú ý: (1) `status` tính từ `warnings.length` **bên trong** khối return (`:384` `status: warnings.length === 0 ? 'ok' : 'degraded'`), một `push` đặt sau return không đổi `status`; (2) chỉ COUNT, không trả id; (3) cảnh báo PHO-06 phải có chuỗi riêng, vì OBS-02 (`:295-301`) đã cảnh báo trên cùng dữ liệu từ job đầu tiên nên SC5 "hai job thì chưa" không thể đúng ở mức `/health.warnings` chung. Chuỗi "attributed to the wrong customer" (`:298-299`) hết đúng sau Nhánh A, sửa ở cùng commit. PHO-06 là suy luận, nên chuỗi phải tự nhận điều đó (ROADMAP ghi chú 3). Chưa kiểm được: cách "N job liên tiếp" được đọc (store hiện chưa có hàm đọc N dòng cuối theo `photo_url`): hàm `LocalStore` mới theo khuôn count có cửa sổ ở trên.

### `dslrbooth-agent/src/agent.ts` — D-04 lớp Agent (KHÔNG CÓ ANALOG đầy đủ)

**Điểm chen hiện tại:** `dslrbooth-agent/src/agent.ts:211-213`

```typescript
          if (eventType === 'session_end') {
            triggerServer?.updateDisplay({ phase: 'idle', guestName: null, endsAt: null })
          }
```

Trạng thái liên quan: `agent.ts:98` `let activeJobId: string | undefined`; `:171` `setActiveJobId: (jobId) => { activeJobId = jobId }`; `:253` `jobId: activeJobId,`. Điểm B nhận nhãn: `commands.ts:107` `deps.setActiveJobId(jobId)` (comment `:98-106` giải thích vì sao đóng dấu trước `startSession`); `commands.ts:89` và `:139` đã có kiểu "xoá nhãn": `deps.setActiveJobId(undefined)` (kèm comment `:136` về misattribute).

**Khuôn gần nhất cho "hẹn xoá có điều kiện":** counter `localSessionGeneration` ở `agent.ts:210` (`if (eventType === 'session_start') localSessionGeneration += 1`), chính là kiểu "so sánh một thẻ ghi lúc đặt với giá trị hiện tại thay vì so timestamp" (comment `commands.ts:108-109`: "no cancellation decision compares two timestamps"). Khác ở chỗ: nó là bộ đếm đồng bộ, **không có timer**, không có `setTimeout` nào hẹn xoá một biến. Compare-and-clear cần: lúc `session_end` ghi `const stamped = activeJobId`, `setTimeout(() => { if (activeJobId === stamped) activeJobId = undefined }, N)`. Đây là mã mới, không copy được từ đâu; `agentServer.ts:349` (`.unref()`) chỉ là khuôn timer phía server, không phải Agent. Ràng buộc: CLAUDE.md "Agent is a dumb relay only", chỉ xoá nhãn, không thêm quyết định nghiệp vụ. N đọc từ cùng nguồn cấu hình với lớp server (D-04): khuôn kênh cấu hình từ server xuống Agent ở đây là `live.getForwardedEventTypes()` (`agent.ts:222`, danh sách AGT-11 do service gửi xuống); đó là kênh duy nhất đã có để một giá trị server tới tay Agent, cần planner xác nhận có dùng được hay phải thêm trường (chưa đọc `live`).

Không có test Agent mới nào được kiểm ở đây; build exe `pkg dist/index.js --targets node18-win-x64` và cài lại là chi phí thật (D-04 reversibility: costly).

### Tests

- Replay C4′ (SC1): `mirror-request/test/queue-file-upload-print.test.ts` + `test/helpers/pendingPrintRegistry.ts`; ưu tiên `new LocalStore(tmp)` thật như `test/event-photo-image-url.test.ts` để predicate SQL chạy thật. Hai slot (A `resolved` + `photo_url` NULL, B `awaiting`), `booth_state.current_job_id = B`.
- Chặn egress: `mirror-request/test/helpers/loopbackOnlyFetch.ts` export `installLoopbackOnlyFetch(): LoopbackOnlyFetch` (`:93`, interface `:66`); dùng ở `test/alert-channel-isolation.test.ts:10,61` và `test/notification-retry-window.test.ts:9`. So khớp bằng **set membership theo chuỗi**, không dùng prefix (header `:33-40`), hostname IPv6 có ngoặc `[::1]`.
- Không có `realSessionUploads.ts` để kết luận Nhánh A (CONTEXT cấm: đó là nguồn tranh cãi MEA-02).

## Shared Patterns

### Không PII trong log
**Nguồn:** `cms/uploadHandler.ts:285` (log dùng `safeId(...)`), `imageUrlResolver.ts:119` là **phản ví dụ**: `log.warn(\`Refusing to resolve a share URL ...: ${shareUrl}\`)` ghi nguyên URL. Dòng từ chối mới của PHO-05 chỉ ghi lý do + hostname.
**Áp dụng:** `photoUrlPolicy.ts`, `photoAssetStore.ts`, `queueService.ts` các nhánh từ chối, sweeper.

### Kỷ luật "fail alone" / nuốt lỗi bên thứ ba
**Nguồn:** `queueService.ts:1632-1646` và `:1702-1712`.
**Áp dụng:** `photoAssetStore` và sweeper: lỗi mạng/đĩa chỉ là `warn`, không ném ngược vào đường `sendNotification`.

### Idempotency trong predicate SQL
**Nguồn:** `notificationService.ts:86-92` (comment) + `claimNotification`; `setPendingPrintPhotoUrl` `localStore.ts:2155` (predicate `WHERE jobId = ? AND (status IN ('awaiting','expired') OR (status = 'resolved' AND photo_url IS NULL))`).
**Áp dụng:** luật khớp stem Nhánh A, sweep PHO-04.

### Mọi SQL ở `LocalStore`, fs ở module riêng
**Nguồn:** PROJECT.md Key Decisions; `localStore.ts` toàn bộ. **Áp dụng:** `photoAssetStore.ts` không chứa SQL.

## No Analog Found

| File / phần | Role | Data Flow | Lý do |
|---|---|---|---|
| Fetch ảnh có SSRF-hardening trong `photoAssetStore.ts` | service | streaming + file-I/O | Server chỉ fetch *trang* share (`MAX_BODY_BYTES = 256*1024` `imageUrlResolver.ts:34`, `redirect: 'follow'` `:128`, đọc `res.text()` rồi cắt `:133`). Không đâu fetch URL do bên thứ ba quyết định rồi ghi đĩa. Hai nửa gần nhất (`resolveDirectImageUrl` cho fetch+timeout, `uploadHandler.ts` cho sniff+ghi) khác ở: redirect, đo luồng, và nguồn bytes. |
| Timer compare-and-clear phía Agent (`agent.ts` ~`:211`) | service | event-driven | Không có `setTimeout` hẹn xoá biến nào trong Agent. Gần nhất là `localSessionGeneration` (`agent.ts:210`), một bộ đếm đồng bộ so thẻ, không có timer. |
| Tập `inFlight` theo `jobId` của sweeper PHO-04 | service | batch | `NotificationService` chỉ có cờ `sweeping` bool; chống trùng ở đó nằm trong `claimNotification()` SQL, không phải tập trong bộ nhớ. |
| Kênh cấu hình một nguồn cho ngưỡng N giữa server và Agent | config | request-response | Chưa đọc `live` để xác nhận; `getForwardedEventTypes()` (`agent.ts:222`) là kênh server -> Agent duy nhất đã thấy. Planner xác nhận trước khi dựa vào nó. |

## Metadata

**Analog search scope:** `mirror-request/src/{queue,state,cms,config.ts,notifications,display,ops,app.ts,agentServer.ts}`, `mirror-request/test/helpers`, `dslrbooth-agent/src/{agent.ts,commands.ts,triggers/server.ts}`.
**Pattern extraction date:** 2026-10-13
