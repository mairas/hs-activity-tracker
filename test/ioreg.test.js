// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const ioreg = require('../ActivityTracker.spoon2/lib/ioreg.js')

const SAMPLE = `+-o IOHIDSystem  <class IOHIDSystem, id 0x100000abc, registered, matched, active, busy 0 (0 ms), retain 30>
    {
      "IOClass" = "IOHIDSystem"
      "HIDIdleTime" = 4439000000123
      "HIDParameters" = {"HIDDefaultParameters"=Yes}
    }
`

test('extracts HIDIdleTime in seconds', () => {
  assert.equal(ioreg.parseHidIdleSeconds(SAMPLE), 4439.000000123)
})

test('returns null when HIDIdleTime is absent', () => {
  assert.equal(ioreg.parseHidIdleSeconds('+-o IOHIDSystem\n{}\n'), null)
  assert.equal(ioreg.parseHidIdleSeconds(''), null)
})
