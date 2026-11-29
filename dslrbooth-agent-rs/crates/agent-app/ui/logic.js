'use strict'
// Pure display logic, kept apart from the DOM so `node --test` can check it
// (ui/logic.test.js). Loaded as a plain script in the window.

/** The one headline for the banner, from the relay status (and a start error the status cannot carry). */
function describeStatus(status, startError) {
  const s = status || {}
  if (!s.running) {
    const error = s.lastError || startError
    if (error) {
      return { tone: 'danger', icon: 'i-x', title: 'KHÔNG CHẠY ĐƯỢC', detail: error }
    }
    return { tone: 'neutral', icon: 'i-off', title: 'ĐÃ DỪNG', detail: 'Bấm “Bắt đầu” để chạy relay.' }
  }
  if (s.socketState !== 'connected') {
    return { tone: 'danger', icon: 'i-x', title: 'MẤT KẾT NỐI MÁY CHỦ', detail: 'Đang tự kết nối lại… Kiểm tra mạng Internet của máy.' }
  }
  if (s.dslrBoothReachable === 'unreachable') {
    return { tone: 'warn', icon: 'i-warn', title: 'KHÔNG THẤY DSLRBOOTH', detail: 'Mở dslrBooth trên máy này và bật Local API.' }
  }
  if (s.dslrBoothReachable === 'unknown') {
    return { tone: 'neutral', icon: 'i-wait', title: 'ĐANG KIỂM TRA…', detail: 'Đã kết nối máy chủ, đang tìm dslrBooth.' }
  }
  return { tone: 'ok', icon: 'i-ok', title: 'SẴN SÀNG', detail: 'Đã kết nối máy chủ · dslrBooth đang hoạt động.' }
}

/** The three detail rows: [tone, icon, text] for relay, server, booth. */
function describeChecks(status) {
  const s = status || {}
  const relay = s.running ? ['ok', 'i-ok', 'Đang chạy'] : ['neutral', 'i-off', 'Đã dừng']
  const server = !s.running
    ? ['neutral', 'i-off', 'Chưa kết nối']
    : s.socketState === 'connected' ? ['ok', 'i-ok', 'Đã kết nối'] : ['danger', 'i-x', 'Mất kết nối']
  const booth = !s.running || s.dslrBoothReachable === 'unknown'
    ? ['neutral', 'i-wait', 'Chưa kiểm tra']
    : s.dslrBoothReachable === 'reachable' ? ['ok', 'i-ok', 'Đang hoạt động'] : ['warn', 'i-warn', 'Không phản hồi']
  return { relay, server, booth }
}

const PORT_MESSAGE = 'Cổng phải là số nguyên từ 1 đến 65535.'

/**
 * The same rules as agent-core's parse_config_values, worded for the
 * operator. `hasStored` says whether a secret field already holds a value
 * (blank then means "keep it"). Returns '' when the value is fine.
 */
function validateField(field, value, hasStored) {
  const v = typeof value === 'string' ? value.trim() : value
  switch (field) {
    case 'extensionServiceWsUrl':
      if (!v) return 'Cần nhập địa chỉ máy chủ.'
      if (!/^wss?:\/\//.test(v)) return 'Địa chỉ phải bắt đầu bằng ws:// hoặc wss://'
      return ''
    case 'extensionServiceWsToken':
      return !v && !hasStored ? 'Cần nhập mã kết nối (token).' : ''
    case 'dslrBoothPassword':
      return !v && !hasStored ? 'Cần nhập mật khẩu dslrBooth.' : ''
    case 'dslrBoothApiPort':
    case 'triggerServerPort': {
      if (v === '' || v === undefined || v === null) return ''
      const n = Number(v)
      return Number.isInteger(n) && n >= 1 && n <= 65535 ? '' : PORT_MESSAGE
    }
    default:
      return ''
  }
}

/** A server-side field error, in Vietnamese where the rule is known. */
function translateError(field, message) {
  if (/Missing required value/.test(message)) return validateField(field, '', false) || message
  if (/must start with ws/.test(message)) return 'Địa chỉ phải bắt đầu bằng ws:// hoặc wss://'
  if (/between 1 and 65535/.test(message)) return PORT_MESSAGE
  if (/Unknown configuration field/.test(message)) return 'Trường cấu hình không hợp lệ: ' + field
  return message
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}

if (typeof module !== 'undefined') {
  module.exports = { describeStatus, describeChecks, validateField, translateError, formatDuration }
}
