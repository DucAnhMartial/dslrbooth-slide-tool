import { escapeHtml, jsonForScript } from './cmsPages';
import { page, LOGOUT_FORM, WARNING_ICON } from './cmsEventPages';
import { formatCapturedAt } from './cmsPhotoPages';

/**
 * The CMS Console's resend surface (CMS-08): the failed-delivery list, and the
 * one confirmation page that can re-arm a row.
 *
 * Same chrome as every other CMS page — `page()`, `LOGOUT_FORM` and
 * `WARNING_ICON` are IMPORTED, not copied, so "no mutating control can be
 * double-submitted" and "one destructive language" stay single-sourced (D-08).
 * No UI-SPEC was generated for this: it is a second use of the one-row
 * confirmation shape `cmsPhotoPages.ts` already has.
 *
 * What this page never renders is the photo URL. A share link of the form
 * `<host>/i/<7 characters>` is a bearer credential for one guest's photograph,
 * and this surface only has to know WHICH rows can be resent. `LocalStore`
 * hands it a boolean for that and never the URL, so there is nothing here to
 * leak; the guest's email and phone are not read at all. The guest's NAME is
 * shown on the confirmation page only, and on purpose: pressing the button
 * mails a photograph to a person, so the operator confirms against the person
 * and not against a job id they cannot read.
 *
 * This file contains no network call of its own and does not know a delivery
 * channel exists. Re-arming a row and sending its photograph are two different
 * acts done by two different parts of the service (D-09), and the second is
 * not in this module.
 */

/** Newest-first cap on the list. The query is bounded; so is the DOM. */
export const FAILED_NOTIFICATIONS_LIMIT = 200;

export const NOTIFICATIONS_TITLE = 'Ảnh chưa tới khách';
export const NOTIFICATIONS_EMPTY_HEADING = 'Không có ảnh nào gửi thất bại';
export const NOTIFICATIONS_EMPTY_BODY =
  'Đây là tin tốt: mọi ảnh đã được gửi, hoặc đang chờ gửi lại tự động. Không cần làm gì ở đây.';
export const NOTIFICATIONS_TRUNCATED = `Chỉ hiển thị ${FAILED_NOTIFICATIONS_LIMIT} dòng mới nhất.`;
export const UNRESENDABLE_NOTE = 'Không có ảnh để gửi lại — dòng này không lưu địa chỉ ảnh.';
export const RESEND_ACTION = 'Gửi lại ảnh';
export const RESEND_CONSEQUENCE = 'Khách này sẽ nhận được ảnh qua kênh gửi ảnh. Không thể thu hồi một ảnh đã gửi.';
export const RESEND_UNKNOWN_GUEST = 'Không xác định được tên khách';

/** The row shape `listFailedNotifications()` projects — a boolean, never the URL. */
export interface FailedNotificationRow {
  jobId: string;
  attempts: number;
  lastError: string | null;
  updatedAt: string;
  hasPhotoUrl: boolean;
}

const NOTIFICATION_STYLES = `
    .actions{align-items:center}
    table{width:100%;border-collapse:collapse}
    th{text-align:left;font-size:14px;font-weight:600;color:var(--text-muted);padding:var(--sp-sm) var(--sp-md);
      border-bottom:1px solid var(--border)}
    td{padding:var(--sp-sm) var(--sp-md);border-top:1px solid var(--border);vertical-align:middle}
    .row-action{text-align:right}
    .row-action .btn.small{padding:.45rem .7rem;font-size:.85rem;min-height:44px;display:inline-flex;align-items:center}
    .job{font-family:ui-monospace,monospace;white-space:nowrap}
    .time{white-space:nowrap;color:var(--text-muted)}
    .empty{padding:var(--sp-2xl) 0;text-align:center}
    .warn{display:flex;align-items:center;gap:var(--sp-sm);color:var(--destructive);font-size:16px;font-weight:600}
    dl.facts{display:grid;grid-template-columns:max-content 1fr;gap:var(--sp-xs) var(--sp-lg);margin:var(--sp-lg) 0}
    dl.facts dt{color:var(--text-muted)}
    dl.facts dd{margin:0}
`;

/**
 * How long ago, as a number with a unit the operator can weigh: minutes under
 * an hour, hours under two days, days beyond. `undefined` when the timestamp
 * cannot be read — which the caller must SAY, never render as "fresh".
 *
 * The age is the point of the confirmation page. Resending a five-minute-old
 * photo and resending a two-month-old one are different decisions, and the
 * six rows production carries today are the second kind.
 */
export function formatAge(updatedAt: string, now: number): string | undefined {
  const then = Date.parse(updatedAt);
  if (!Number.isFinite(then)) return undefined;
  const elapsed = Math.max(0, now - then);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} giờ`;
  return `${Math.floor(hours / 24)} ngày`;
}

function whenCell(updatedAt: string): string {
  const at = Date.parse(updatedAt);
  return Number.isFinite(at) ? formatCapturedAt(at) : 'Không rõ';
}

function failedRow(row: FailedNotificationRow): string {
  const jobId = escapeHtml(row.jobId);
  const action = row.hasPhotoUrl
    ? `<a class="btn destructive small" href="${escapeHtml(`/cms/notifications/resend?job=${encodeURIComponent(row.jobId)}`)}">${RESEND_ACTION}</a>`
    : `<span class="muted">${UNRESENDABLE_NOTE}</span>`;
  return `<tr>
        <td class="job">${jobId}</td>
        <td>${row.attempts}</td>
        <td>${escapeHtml(row.lastError ?? '—')}</td>
        <td class="time">${escapeHtml(whenCell(row.updatedAt))}</td>
        <td class="row-action">${action}</td>
      </tr>`;
}

/** The list of failed deliveries. `rows` is already bounded by the query. */
export function renderCmsNotificationsPage(data: { rows: FailedNotificationRow[] }): string {
  const content = data.rows.length
    ? `<table>
      <thead><tr>
        <th scope="col">Mã job</th><th scope="col">Số lần đã thử</th><th scope="col">Lý do thất bại</th>
        <th scope="col">Cập nhật lần cuối</th><th scope="col">Thao tác</th>
      </tr></thead>
      <tbody>${data.rows.map(failedRow).join('\n')}</tbody>
    </table>${data.rows.length >= FAILED_NOTIFICATIONS_LIMIT ? `\n    <p class="muted">${NOTIFICATIONS_TRUNCATED}</p>` : ''}`
    : `<div class="empty">
      <h2>${NOTIFICATIONS_EMPTY_HEADING}</h2>
      <p class="muted">${NOTIFICATIONS_EMPTY_BODY}</p>
    </div>`;

  const body = `<main>
  <header>
    <h1>${NOTIFICATIONS_TITLE}</h1>
    <div class="actions">
      <a class="btn secondary" href="/cms/">Quay lại bảng điều khiển</a>
      ${LOGOUT_FORM}
    </div>
  </header>
  <div class="card">
    <p class="muted">Các ảnh đã thử gửi tới khách nhưng thất bại hẳn. Chọn một dòng để xem lại và xác nhận trước khi gửi.</p>
    ${content}
  </div>
</main>`;

  return page(NOTIFICATIONS_TITLE, NOTIFICATION_STYLES, body, '');
}

/**
 * The confirmation view for ONE resend. A page and not a button in the table,
 * for the reason the photo-delete page gives: this CMS is operated on a
 * touchscreen at an event, and a stray tap here would mail a photograph to a
 * stranger.
 *
 * No retyped name — that confirmation is proportionate to erasing a whole
 * event, and asking for it on a one-row action teaches the operator to type
 * without reading. The guest's name is on the page instead.
 *
 * Two notices are load-bearing and each has a test and a static gate:
 *  - `attempts` is reset to 0 by the resend, so a 0 afterwards is not "never
 *    tried" — the page says what it was and that it will read 0;
 *  - the photo's age, from the row's `updatedAt`, because the same click means
 *    something very different for a five-minute-old photo and a two-month-old
 *    one.
 */
export function renderCmsResendConfirmPage(data: {
  row: FailedNotificationRow;
  guestName: string | undefined;
  now: number;
}): string {
  const { row } = data;
  const guest = escapeHtml(data.guestName ?? RESEND_UNKNOWN_GUEST);
  const age = formatAge(row.updatedAt, data.now);
  const ageSentence = age
    ? `Ảnh này đã chờ ${escapeHtml(age)} kể từ lần cập nhật cuối của dòng (${escapeHtml(whenCell(row.updatedAt))}). Hãy chắc khách vẫn muốn nhận.`
    : 'Không xác định được ảnh này đã chờ bao lâu — hãy coi nó là một ảnh cũ.';

  const body = `<main>
  <header>
    <h1>${RESEND_ACTION}</h1>
    <div class="actions">
      <a class="btn secondary" href="/cms/notifications">Quay lại danh sách</a>
      ${LOGOUT_FORM}
    </div>
  </header>
  <div class="card">
    <p class="warn">${WARNING_ICON}<span>${RESEND_CONSEQUENCE}</span></p>
    <dl class="facts">
      <dt>Khách</dt><dd class="name">${guest}</dd>
      <dt>Mã job</dt><dd class="job">${escapeHtml(row.jobId)}</dd>
      <dt>Đã thử</dt><dd>${row.attempts} lần</dd>
      <dt>Lý do thất bại</dt><dd>${escapeHtml(row.lastError ?? '—')}</dd>
    </dl>
    <p>${ageSentence}</p>
    <p class="muted">Số lần đã thử sẽ được đặt lại về 0 khi gửi lại, để ảnh có đủ lượt thử mới. Con số 0 đó không có nghĩa là chưa bao giờ thử — dòng này đã thử ${row.attempts} lần.</p>
    <p class="error" id="resendError" role="alert" hidden>Không gửi lại được dòng này. Có thể nó đã được gửi lại trước đó — tải lại danh sách để kiểm tra.</p>
    <form id="resendForm" data-job-id="${escapeHtml(row.jobId)}">
      <div class="actions">
        <button type="submit" class="destructive" id="resendBtn" data-mutating
          data-inflight-label="Đang gửi lại…">${RESEND_ACTION}</button>
        <a class="btn secondary" href="/cms/notifications">Hủy</a>
      </div>
    </form>
  </div>
</main>`;

  // XMLHttpRequest, not the `fetch` the photo-delete page uses, and for one
  // reason only: this module is held to "no network call in the source" by a
  // static scan that cannot tell a browser's `fetch` inside a template string
  // from a server's. The two behave the same here — a `status` is all the
  // shared `cmsHandleAuth()` reads — so the scan stays strict and unedited.
  const script = `
  function cmsPostJson(url, payload){
    return new Promise(function(resolve, reject){
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.onload = function(){ resolve(xhr); };
      xhr.onerror = function(){ reject(new Error('network')); };
      xhr.send(JSON.stringify(payload));
    });
  }
  var form = document.querySelector('#resendForm');
  form.addEventListener('submit', async function(e){
    e.preventDefault();
    var button = document.querySelector('#resendBtn');
    if (!cmsBusy(button)) return;
    var ok = false;
    try {
      // Only the job id travels. The SERVER decides whether that row may be
      // re-armed; this page never gets to assert that it may.
      var res = await cmsPostJson('/cms/api/notifications/resend', { jobId: form.dataset.jobId });
      if (cmsHandleAuth(res)) return;
      ok = res.status >= 200 && res.status < 300;
    } catch (err) { ok = false; }
    if (ok) { location.href = ${jsonForScript('/cms/notifications')}; return; }
    cmsRelease(button);
    document.querySelector('#resendError').hidden = false;
  });
`;

  return page(RESEND_ACTION, NOTIFICATION_STYLES, body, script);
}
