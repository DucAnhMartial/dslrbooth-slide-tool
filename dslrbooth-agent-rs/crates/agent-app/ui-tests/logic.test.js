'use strict'
// node --test crates/agent-app/ui-tests/logic.test.js
const test = require('node:test')
const assert = require('node:assert')
const { describeStatus, describeChecks, validateField, translateError, formatDuration } = require('../ui/logic.js')

const running = { running: true, socketState: 'connected', dslrBoothReachable: 'reachable', lastError: null }

test('the banner names the single most urgent state', () => {
  assert.strictEqual(describeStatus(null).title, 'ĐÃ DỪNG')
  assert.strictEqual(describeStatus({ running: false, lastError: 'listen 127.0.0.1:3001: in use' }).tone, 'danger')
  assert.strictEqual(describeStatus({ running: false }, 'Thiếu cấu hình').detail, 'Thiếu cấu hình')
  assert.strictEqual(describeStatus({ ...running, socketState: 'disconnected' }).title, 'MẤT KẾT NỐI MÁY CHỦ')
  assert.strictEqual(describeStatus({ ...running, dslrBoothReachable: 'unreachable' }).title, 'KHÔNG THẤY DSLRBOOTH')
  assert.strictEqual(describeStatus({ ...running, dslrBoothReachable: 'unknown' }).tone, 'neutral')
  assert.deepStrictEqual(describeStatus(running).tone, 'ok')
})

test('every state carries an icon and words, not colour alone', () => {
  for (const s of [null, running, { ...running, socketState: 'disconnected' }]) {
    const d = describeStatus(s)
    assert.ok(d.icon && d.title && d.detail)
    for (const [tone, icon, text] of Object.values(describeChecks(s))) assert.ok(tone && icon && text)
  }
})

test('validation mirrors parse_config_values', () => {
  assert.notStrictEqual(validateField('extensionServiceWsUrl', ''), '')
  assert.notStrictEqual(validateField('extensionServiceWsUrl', 'http://x'), '')
  assert.strictEqual(validateField('extensionServiceWsUrl', 'wss://x/agent'), '')
  assert.notStrictEqual(validateField('dslrBoothPassword', '', false), '')
  assert.strictEqual(validateField('dslrBoothPassword', '', true), '', 'blank keeps the stored secret')
  for (const bad of ['0', '65536', '1.5', 'abc']) assert.notStrictEqual(validateField('triggerServerPort', bad), '')
  for (const ok of ['1', '3001', '65535', '']) assert.strictEqual(validateField('dslrBoothApiPort', ok), '')
})

test('server errors are shown in Vietnamese', () => {
  assert.strictEqual(translateError('triggerServerPort', 'triggerServerPort must be an integer between 1 and 65535'), 'Cổng phải là số nguyên từ 1 đến 65535.')
  assert.strictEqual(translateError('dslrBoothPassword', 'Missing required value: dslrBoothPassword'), 'Cần nhập mật khẩu dslrBooth.')
  assert.strictEqual(formatDuration(3_723_000), '01:02:03')
})
