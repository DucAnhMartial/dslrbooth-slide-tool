import { escapeHtml } from './cmsPages';
import { page, LOGOUT_FORM } from './cmsEventPages';

/**
 * The CMS booth-release page (D11-08).
 *
 * The chrome, the design tokens and the ONE in-flight implementation come
 * from `cmsEventPages.ts` by import rather than by a second copy — same
 * discipline `cmsAgentPages.ts` follows, for the same reason: G1's promise
 * is that no mutating control anywhere in the console can be
 * double-submitted, and a duplicated handler is a second place for that to
 * quietly stop being true.
 */

// ---------------------------------------------------------------------------
// Copy
// ---------------------------------------------------------------------------

export const BOOTH_RELEASE_BUTTON = 'Kết thúc khách này';

export const BOOTH_RELEASE_SUCCESS = 'Đã kết thúc lượt khách này';

/** The all-or-nothing body refusal (T-11-12). */
export const BOOTH_RELEASE_INVALID = 'Yêu cầu không hợp lệ — vui lòng tải lại trang.';

/**
 * The race where the job id the page rendered no longer owns the booth by
 * the time the operator clicked — someone else's session started, or a
 * retake was already under way. Distinct wording from the already-finished
 * case below so an operator staring at two refusals in the log can tell
 * them apart.
 */
export const BOOTH_RELEASE_WRONG_JOB = 'Khách này không còn ở booth — trang sẽ tự làm mới.';

/**
 * The race where the job DID own the booth but finalized (printing or
 * grace) in the gap between render and click. Nothing was double-sent —
 * that is exactly what this refusal, rather than a silent success, proves.
 */
export const BOOTH_RELEASE_ALREADY_FINISHED = 'Lượt khách này đã kết thúc trước đó.';

export const BOOTH_NO_GUEST_HEADING = 'Không có khách nào đang ở booth';
export const BOOTH_NO_GUEST_BODY = 'Trang sẽ tự làm mới khi có khách mới.';

export interface CmsBoothPageData {
  jobId: string;
  guestName: string;
  waitingSinceMs: number;
}

/**
 * How often the page reloads itself, in seconds. A full page reload —
 * driven by the browser, not a client-side timer — is what keeps the
 * elapsed time honest: the value is recomputed server-side on every render
 * from a durable timestamp, the same reasoning DisplayServer's own
 * `justCaptured` projection is built on (D-09/D-10). No script advances
 * this number; the flagged assumption in 11-03-PLAN.md accepts up to one
 * refresh interval of staleness, which cannot affect correctness because
 * the release POST carries the job id and the server re-checks it.
 */
const REFRESH_SECONDS = 5;

/**
 * The page. Two states only — no guest, or a guest with their given name,
 * their elapsed time in whole seconds, and one form posting the job id.
 * No other guest contact detail is ever rendered: `stall.guestName` is
 * already the given-name projection by the time it reaches this function.
 */
export function renderCmsBoothPage(stall: CmsBoothPageData | null, booth: { id: string; name: string }): string {
  const refreshTag = `<meta http-equiv="refresh" content="${REFRESH_SECONDS}">`;

  const content = stall
    ? (() => {
        const seconds = Math.max(0, Math.round(stall.waitingSinceMs / 1000));
        return `<main>
  <header>
    <h1>Kết thúc lượt khách — ${escapeHtml(booth.name)}</h1>
    ${LOGOUT_FORM}
  </header>
  <div class="card">
    <div class="actions" style="margin-bottom:var(--sp-lg)">
      <a class="btn secondary" href="/cms/booths">Quay lại danh sách booth</a>
    </div>
    <h2>${escapeHtml(stall.guestName)}</h2>
    <p class="muted">Đã ở booth ${seconds} giây</p>
    <p class="ok" id="releaseOk" role="status" hidden></p>
    <p class="error" id="releaseError" role="alert" hidden></p>
    <form id="releaseForm">
      <input type="hidden" id="jobId" value="${escapeHtml(stall.jobId)}">
      <div class="actions">
        <button type="submit" id="releaseBtn" class="destructive" data-mutating
          data-inflight-label="Đang kết thúc…">${escapeHtml(BOOTH_RELEASE_BUTTON)}</button>
      </div>
    </form>
  </div>
</main>`;
      })()
    : `<main>
  <header>
    <h1>Kết thúc lượt khách — ${escapeHtml(booth.name)}</h1>
    ${LOGOUT_FORM}
  </header>
  <div class="card">
    <div class="actions" style="margin-bottom:var(--sp-lg)">
      <a class="btn secondary" href="/cms/booths">Quay lại danh sách booth</a>
    </div>
    <h2>${BOOTH_NO_GUEST_HEADING}</h2>
    <p class="muted">${BOOTH_NO_GUEST_BODY}</p>
  </div>
</main>`;

  const body = refreshTag + content;

  // Only the guest state carries a submit handler — the no-guest state has
  // no form to wire up. Follows `cmsAgentPages.ts`'s own collect/post shape,
  // using the shared cmsBusy/cmsRelease/cmsHandleAuth the page() chrome
  // already provides so this one control is not a second implementation of
  // G1's in-flight rule.
  const script = stall
    ? `
  var form = document.querySelector('#releaseForm');
  var okBox = document.querySelector('#releaseOk');
  var errBox = document.querySelector('#releaseError');

  function report(ok, message){
    okBox.hidden = true; errBox.hidden = true;
    var box = ok ? okBox : errBox;
    box.textContent = message;
    box.hidden = false;
  }

  form.addEventListener('submit', async function(e){
    e.preventDefault();
    var button = document.querySelector('#releaseBtn');
    if (!cmsBusy(button)) return;
    try {
      var res = await fetch(${JSON.stringify(`/cms/api/booths/${encodeURIComponent(booth.id)}/release`)}, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: document.querySelector('#jobId').value })
      });
      var payload = await res.json().catch(function(){ return {}; });
      if (cmsHandleAuth(res)) return;
      report(res.ok, payload.message || payload.error || ${JSON.stringify(BOOTH_RELEASE_INVALID)});
      if (res.ok) setTimeout(function(){ location.reload(); }, 600);
    } catch (err) {
      report(false, ${JSON.stringify(BOOTH_RELEASE_INVALID)});
    }
    cmsRelease(button);
  });
`
    : '';

  return page('Kết thúc lượt khách', '', body, script);
}

// ---------------------------------------------------------------------------
// The booth list (multi-event §5.2)
// ---------------------------------------------------------------------------

export const BOOTH_NAME_INVALID = 'Tên booth không hợp lệ (1–100 ký tự).';
export const BOOTH_EVENT_TAKEN = 'Sự kiện này đã có booth khác — gỡ booth kia trước.';
export const BOOTH_TOKEN_ONCE =
  'Mã kết nối chỉ hiện một lần. Chép ngay vào Agent trên máy booth — tải lại trang là mất, chỉ có thể đổi mã mới.';
export const BOOTH_ROTATE_CONFIRM =
  'Đổi mã kết nối? Agent đang dùng mã cũ sẽ không kết nối lại được cho tới khi nhập mã mới.';

const STATE_LABELS: Record<string, string> = {
  IDLE: 'Rảnh',
  ANNOUNCING: 'Đang gọi khách',
  BUSY: 'Đang chụp',
};

export interface CmsBoothListRow {
  id: string;
  name: string;
  eventId: string | null;
  online: boolean;
  state: string;
  queued: number;
  /** Operator-only: the room screen shows a steady paused state, never this reason. */
  fault: string | null;
}

/**
 * The connect code is never part of this page's HTML: it arrives once in the
 * create/rotate response and the script shows it in place, so a reload — or a
 * cached copy of the page — cannot show it again.
 */
export function renderCmsBoothListPage(data: {
  booths: CmsBoothListRow[];
  events: Array<{ id: string; name: string }>;
}): string {
  const eventName = new Map(data.events.map((e) => [e.id, e.name]));

  const rows = data.booths.map((b) => {
    const id = escapeHtml(b.id);
    const options = [`<option value=""${b.eventId ? '' : ' selected'}>— Chưa gắn sự kiện —</option>`]
      .concat(data.events.map((e) =>
        `<option value="${escapeHtml(e.id)}"${e.id === b.eventId ? ' selected' : ''}>${escapeHtml(e.name)}</option>`))
      .join('');
    const online = b.online
      ? '<span class="online">● Đang kết nối</span>'
      : '<span class="offline">● Mất kết nối</span>';
    const fault = b.fault ? `<p class="error">Lỗi booth: ${escapeHtml(b.fault)}</p>` : '';
    return `<section class="card booth" data-booth="${id}">
    <h2>${escapeHtml(b.name)}</h2>
    <p class="status">${online}
      <span>Trạng thái: <strong>${escapeHtml(STATE_LABELS[b.state] ?? b.state)}</strong></span>
      <span>Đang chờ: <strong>${b.queued}</strong></span>
      <span class="muted">Sự kiện: ${b.eventId ? escapeHtml(eventName.get(b.eventId) ?? b.eventId) : 'chưa gắn'}</span>
    </p>
    ${fault}
    <div class="field">
      <label for="event-${id}">Gắn với sự kiện</label>
      <select id="event-${id}" class="attachSelect">${options}</select>
    </div>
    <p class="ok msgOk" role="status" hidden></p>
    <p class="error msgErr" role="alert" hidden></p>
    <div class="token" hidden></div>
    <div class="actions">
      <button type="button" class="attachBtn" data-mutating data-inflight-label="Đang lưu…">Lưu sự kiện</button>
      <button type="button" class="secondary rotateBtn" data-mutating data-inflight-label="Đang đổi mã…">Đổi mã kết nối</button>
      <a class="btn secondary" href="/cms/booths/${id}/agent">Cấu hình Agent</a>
      <a class="btn secondary" href="/cms/booths/${id}/release">Kết thúc khách</a>
    </div>
  </section>`;
  }).join('\n  ');

  const empty = data.booths.length ? '' : `<div class="card empty">
    <h2>Chưa có booth nào</h2>
    <p class="muted">Tạo booth, rồi nhập mã kết nối vào Agent trên máy booth.</p>
  </div>`;

  const body = `<main>
  <header>
    <h1>Booth</h1>
    ${LOGOUT_FORM}
  </header>
  <div class="card">
    <div class="actions" style="margin-bottom:var(--sp-lg)">
      <a class="btn secondary" href="/cms/events">Quay lại danh sách sự kiện</a>
    </div>
    <form id="createForm">
      <div class="field">
        <label for="boothName">Tên booth mới</label>
        <input type="text" id="boothName" name="name" maxlength="100" required>
      </div>
      <p class="ok msgOk" role="status" hidden></p>
      <p class="error msgErr" role="alert" hidden></p>
      <div class="token" hidden></div>
      <div class="actions">
        <button type="submit" id="createBtn" data-mutating data-inflight-label="Đang tạo…">Tạo booth</button>
      </div>
    </form>
  </div>
  ${empty}
  ${rows}
</main>`;

  const styles = `
    .online{color:#1d6b4f;font-weight:600}
    .offline{color:var(--destructive);font-weight:600}
    .status{display:flex;flex-wrap:wrap;gap:var(--sp-md);margin:0 0 var(--sp-md)}
    .token{margin:0 0 var(--sp-md);padding:var(--sp-md);border:1px solid var(--accent);border-radius:6px;background:var(--bg)}
    .token code{display:block;font-size:18px;word-break:break-all;margin:var(--sp-sm) 0;user-select:all}
    .empty{text-align:center}
`;

  const script = `
  var TOKEN_ONCE = ${JSON.stringify(BOOTH_TOKEN_ONCE)};
  var ROTATE_CONFIRM = ${JSON.stringify(BOOTH_ROTATE_CONFIRM)};
  var FAIL = ${JSON.stringify(BOOTH_RELEASE_INVALID)};

  function report(scope, ok, message){
    var okBox = scope.querySelector('.msgOk'), errBox = scope.querySelector('.msgErr');
    okBox.hidden = true; errBox.hidden = true;
    var box = ok ? okBox : errBox;
    box.textContent = message;
    box.hidden = false;
  }

  function showToken(scope, token){
    var box = scope.querySelector('.token');
    box.textContent = '';
    var note = document.createElement('p'); note.textContent = TOKEN_ONCE;
    var code = document.createElement('code'); code.textContent = token;
    box.appendChild(note); box.appendChild(code);
    box.hidden = false;
  }

  async function post(url, button, body){
    if (!cmsBusy(button)) return null;
    try {
      var res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var payload = await res.json().catch(function(){ return {}; });
      if (cmsHandleAuth(res)) return null;
      return { ok: res.ok, payload: payload };
    } catch (err) {
      return { ok: false, payload: {} };
    } finally {
      cmsRelease(button);
    }
  }

  document.querySelector('#createForm').addEventListener('submit', async function(e){
    e.preventDefault();
    var form = e.currentTarget;
    var r = await post('/cms/api/booths', document.querySelector('#createBtn'), { name: document.querySelector('#boothName').value });
    if (!r) return;
    if (r.ok) { report(form, true, 'Đã tạo booth.'); showToken(form, r.payload.token); }
    else report(form, false, r.payload.error || FAIL);
  });

  document.querySelectorAll('.booth').forEach(function(card){
    var base = '/cms/api/booths/' + encodeURIComponent(card.dataset.booth);
    card.querySelector('.attachBtn').addEventListener('click', async function(e){
      var value = card.querySelector('.attachSelect').value;
      var r = await post(base + '/attach', e.currentTarget, { eventId: value === '' ? null : value });
      if (!r) return;
      report(card, r.ok, r.ok ? 'Đã lưu.' : (r.payload.error || FAIL));
      if (r.ok) setTimeout(function(){ location.reload(); }, 600);
    });
    card.querySelector('.rotateBtn').addEventListener('click', async function(e){
      if (!confirm(ROTATE_CONFIRM)) return;
      var r = await post(base + '/rotate', e.currentTarget, {});
      if (!r) return;
      if (r.ok) { report(card, true, 'Đã đổi mã kết nối.'); showToken(card, r.payload.token); }
      else report(card, false, r.payload.error || FAIL);
    });
  });
`;

  return page('Booth', styles, body, script);
}
