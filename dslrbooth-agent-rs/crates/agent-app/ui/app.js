'use strict'
// DOM glue for the operator window. Every value written into the page goes
// through textContent / .value, never innerHTML: log lines and paths stay text.

const { invoke } = window.__TAURI__.core
const { listen } = window.__TAURI__.event

const FIELDS = ['extensionServiceWsUrl', 'dslrBoothApiPort', 'triggerServerPort', 'logLevel', 'logDir', 'autoOpenDisplay']
const SECRET_FIELDS = ['extensionServiceWsToken', 'dslrBoothPassword']
const PRESENCE = { extensionServiceWsToken: 'hasExtensionServiceWsToken', dslrBoothPassword: 'hasDslrBoothPassword' }
// Mirrors SAFE_AGENT_CONFIG_FIELDS: the server overwrites these on every connect.
const CMS_MANAGED = ['logLevel', 'autoOpenDisplay', 'dslrBoothApiPort', 'dslrBoothPassword']
const CMS_NOTICE = 'Do CMS quản lý: máy chủ ghi đè giá trị này mỗi lần relay kết nối. Muốn đổi lâu dài, sửa trong /cms/agent.'
const LOG_CAP = 500

const $ = (id) => document.getElementById(id)
let status = null
let snapshot = null
let startError = ''
let busy = false

function setIcon(useEl, icon) {
  useEl.setAttribute('href', '#' + icon)
}

function render() {
  const d = describeStatus(status, startError)
  const banner = $('banner')
  banner.dataset.tone = d.tone
  setIcon($('banner-icon'), d.icon)
  $('banner-title').textContent = d.title
  $('banner-detail').textContent = d.detail

  const checks = describeChecks(status)
  for (const [key, id] of [['relay', 'check-relay'], ['server', 'check-server'], ['booth', 'check-booth']]) {
    const [tone, icon, text] = checks[key]
    const li = $(id)
    li.dataset.tone = tone
    setIcon(li.querySelector('use'), icon)
    li.querySelector('.check-value').textContent = text
  }

  const running = Boolean(status && status.running)
  const button = $('toggle-button')
  button.textContent = running ? 'Dừng relay' : 'Bắt đầu'
  button.dataset.running = String(running)
  button.disabled = busy

  const facts = []
  if (running && status.triggerPort) facts.push('Cổng trigger ' + status.triggerPort)
  if (status && status.lastEventAt) facts.push('Sự kiện gần nhất ' + new Date(status.lastEventAt).toLocaleTimeString('vi-VN'))
  $('facts').textContent = facts.join(' · ')
  $('uptime').textContent = running && status.startedAt ? 'Đã chạy ' + formatDuration(Date.now() - status.startedAt) : ''
}

function renderMissingSecrets() {
  const missing = []
  if (snapshot && !snapshot.hasExtensionServiceWsToken) missing.push('mã kết nối máy chủ')
  if (snapshot && !snapshot.hasDslrBoothPassword) missing.push('mật khẩu dslrBooth')
  if (snapshot && !snapshot.extensionServiceWsUrl) missing.unshift('địa chỉ máy chủ')
  $('missing-secrets').hidden = missing.length === 0
  $('missing-secrets-text').textContent = 'Chưa có ' + missing.join(', ') + '. Nhập trong Cài đặt để relay chạy được.'
}

async function refreshStatus() {
  status = await invoke('agent_status')
  render()
}

// ---- tabs ------------------------------------------------------------------
const TABS = [['tab-log', 'panel-log'], ['tab-settings', 'panel-settings']]
function selectTab(tabId, focus) {
  for (const [t, p] of TABS) {
    const on = t === tabId
    $(t).setAttribute('aria-selected', String(on))
    $(t).tabIndex = on ? 0 : -1
    $(p).hidden = !on
  }
  if (focus) $(tabId).focus()
}
function wireTabs() {
  for (const [t] of TABS) $(t).addEventListener('click', () => selectTab(t, false))
  document.querySelector('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const i = TABS.findIndex(([t]) => t === document.activeElement.id)
    if (i < 0) return
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0]
    selectTab(next, true)
    e.preventDefault()
  })
}

// ---- log pane --------------------------------------------------------------
function appendLog(line) {
  const pre = $('log-lines')
  const atBottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 4
  pre.appendChild(document.createTextNode(line + '\n'))
  while (pre.childNodes.length > LOG_CAP) pre.removeChild(pre.firstChild)
  if (atBottom) pre.scrollTop = pre.scrollHeight
}

// ---- settings form ---------------------------------------------------------
function setFieldError(field, message) {
  const el = $('error-' + field)
  const input = $(field)
  if (el) el.textContent = message
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false')
}

function clearErrors() {
  for (const f of [...FIELDS, ...SECRET_FIELDS]) setFieldError(f, '')
  $('save-error').textContent = ''
}

function showErrors(errors) {
  clearErrors()
  const general = []
  let first = null
  for (const [field, message] of Object.entries(errors || {})) {
    if ($('error-' + field)) {
      setFieldError(field, translateError(field, String(message)))
      first = first || field
    } else {
      general.push(String(message))
    }
  }
  $('save-error').textContent = general.join(' ')
  if (first) {
    selectTab('tab-settings', false)
    $(first).focus()
  }
}

function hasStored(field) {
  return Boolean(snapshot && snapshot[PRESENCE[field]])
}

async function loadConfig() {
  snapshot = await invoke('config_get')
  for (const f of FIELDS) {
    const el = $(f)
    if (el.type === 'checkbox') el.checked = Boolean(snapshot[f])
    else el.value = snapshot[f] == null ? '' : String(snapshot[f])
  }
  for (const f of SECRET_FIELDS) {
    $(f).value = ''
    $(f).placeholder = hasStored(f) ? 'Đã lưu — để trống để giữ nguyên' : 'Bắt buộc'
    $('hint-' + f).textContent = hasStored(f) ? 'Đã có giá trị (không hiển thị).' : 'Chưa có giá trị.'
  }
  $('trigger-port-echo').textContent = snapshot.triggerServerPort
  const offer = snapshot.isFirstRun && snapshot.legacyEnvPath
  $('import-panel').hidden = !offer
  if (offer) $('legacy-path').textContent = snapshot.legacyEnvPath
  renderMissingSecrets()
}

function collectPatch() {
  const patch = {}
  for (const f of FIELDS) {
    const el = $(f)
    if (el.type === 'checkbox') patch[f] = el.checked
    else if (el.type === 'number') { if (el.value !== '') patch[f] = Number(el.value) }
    else patch[f] = el.value.trim()
  }
  for (const f of SECRET_FIELDS) if ($(f).value) patch[f] = $(f).value
  return patch
}

function validateAll() {
  const errors = {}
  for (const f of ['extensionServiceWsUrl', ...SECRET_FIELDS, 'dslrBoothApiPort', 'triggerServerPort']) {
    const message = validateField(f, $(f).value, hasStored(f))
    setFieldError(f, message)
    if (message) errors[f] = message
  }
  return errors
}

function wireForm() {
  for (const f of CMS_MANAGED) $('notice-' + f).textContent = CMS_NOTICE
  for (const f of ['extensionServiceWsUrl', ...SECRET_FIELDS, 'dslrBoothApiPort', 'triggerServerPort']) {
    $(f).addEventListener('blur', () => setFieldError(f, validateField(f, $(f).value, hasStored(f))))
  }
  $('triggerServerPort').addEventListener('input', () => {
    $('trigger-port-echo').textContent = $('triggerServerPort').value || '…'
  })

  $('settings-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    $('save-result').textContent = ''
    $('restart-required-notice').hidden = true
    const local = validateAll()
    const first = Object.keys(local)[0]
    if (first) { $(first).focus(); return }
    $('save-button').disabled = true
    try {
      const result = await invoke('config_set', { patch: collectPatch() })
      if (!result || result.ok !== true) { showErrors(result && result.errors); return }
      clearErrors()
      startError = ''
      $('restart-required-notice').hidden = !result.restartRequired
      $('save-result').textContent = 'Đã lưu.'
      await loadConfig()
      await refreshStatus()
    } finally {
      $('save-button').disabled = false
    }
  })

  $('restart-button').addEventListener('click', async () => {
    await invoke('agent_stop')
    const result = await invoke('agent_start')
    if (result && result.ok) $('restart-required-notice').hidden = true
    else startError = (result && (result.error || 'Không khởi động lại được.')) || ''
    await refreshStatus()
  })

  $('import-button').addEventListener('click', async () => {
    const result = await invoke('config_import_legacy')
    if (!result || result.ok !== true) { showErrors(result && result.errors); return }
    $('import-result').textContent = 'Đã nhập: ' + result.importedFields.join(', ')
    await loadConfig()
  })

  $('goto-settings').addEventListener('click', () => selectTab('tab-settings', true))

  for (const f of ['startRelayOnLaunch', 'startWithWindows']) {
    $(f).addEventListener('change', async () => {
      const wanted = $(f).checked
      const result = await invoke('preferences_set', { patch: { [f]: wanted } })
      if (!result || result.ok !== true) {
        $(f).checked = !wanted // the box must show what was actually saved
        $('preferences-error').textContent = 'Không lưu được tuỳ chọn.'
        return
      }
      $('preferences-error').textContent = ''
    })
  }
}

// ---- start / stop ----------------------------------------------------------
function wireToggle() {
  $('toggle-button').addEventListener('click', async () => {
    busy = true
    render()
    $('action-error').textContent = ''
    try {
      if (status && status.running) {
        await invoke('agent_stop')
        startError = ''
      } else {
        const result = await invoke('agent_start')
        if (!result || result.ok !== true) {
          if (result && result.errors) {
            startError = 'Cấu hình chưa đủ — xem các ô báo đỏ trong Cài đặt.'
            showErrors(result.errors)
          } else {
            startError = (result && result.error) || 'Không chạy được relay.'
          }
        } else {
          startError = ''
        }
      }
    } finally {
      busy = false
      await refreshStatus()
    }
  })
}

async function init() {
  wireTabs()
  wireForm()
  wireToggle()
  render()
  // Recent lines first, then live ones: no gap worth worrying about, no duplicates.
  for (const l of (await invoke('log_recent').catch(() => [])) || []) appendLog(l)
  await listen('agent-status', (e) => { status = e.payload; render() })
  await listen('log-line', (e) => appendLog(e.payload))
  loadConfig().catch((err) => { $('save-error').textContent = String(err) })
  refreshStatus().catch(() => {})
  invoke('log_folder').then((dir) => { $('log-dir').textContent = dir }).catch(() => {})
  invoke('preferences_get').then((p) => {
    $('startRelayOnLaunch').checked = Boolean(p && p.startRelayOnLaunch)
    $('startWithWindows').checked = Boolean(p && p.startWithWindows)
  }).catch(() => {})
  setInterval(render, 1000) // uptime clock
}

document.addEventListener('DOMContentLoaded', () => { init() })
