// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const format = require('../ActivityTracker.spoon2/lib/format.js')

const TS = 1779260232 // 2026-05-20T06:57:12Z

test('iso8601UtcMs formats a known UTC timestamp', () => {
  assert.equal(format.iso8601UtcMs(TS + 0.345), '2026-05-20T06:57:12.345Z')
})

test('iso8601UtcMs pads milliseconds to three digits', () => {
  assert.equal(format.iso8601UtcMs(TS + 0.001), '2026-05-20T06:57:12.001Z')
})

test('iso8601UtcMs rounds sub-millisecond fractions', () => {
  assert.equal(format.iso8601UtcMs(TS + 0.3456), '2026-05-20T06:57:12.346Z')
})

test('iso8601UtcMs carries millisecond overflow into seconds', () => {
  assert.equal(format.iso8601UtcMs(TS + 0.9999), '2026-05-20T06:57:13.000Z')
})

test('dateString returns the UTC date and crosses at UTC midnight', () => {
  assert.equal(format.dateString(1779321599), '2026-05-20')
  assert.equal(format.dateString(1779321601), '2026-05-21')
})

test('encodeValue encodes null, booleans and numbers', () => {
  assert.equal(format.encodeValue(null), 'null')
  assert.equal(format.encodeValue(undefined), 'null')
  assert.equal(format.encodeValue(true), 'true')
  assert.equal(format.encodeValue(false), 'false')
  assert.equal(format.encodeValue(0), '0')
  assert.equal(format.encodeValue(-7), '-7')
  assert.equal(format.encodeValue(1.5), '1.5')
})

test('encodeValue writes floats with 14 significant digits', () => {
  assert.equal(format.encodeValue(1796769987.148412), '1796769987.1484')
})

test('encodeValue escapes quotes, backslashes and control characters', () => {
  assert.equal(format.encodeValue('a"b'), '"a\\"b"')
  assert.equal(format.encodeValue('a\\b'), '"a\\\\b"')
  assert.equal(format.encodeValue('a\nb\tc'), '"a\\nb\\tc"')
  assert.equal(format.encodeValue('\u0001'), '"\\u0001"')
})

test('encodeValue rejects NaN and infinity', () => {
  assert.throws(() => format.encodeValue(NaN))
  assert.throws(() => format.encodeValue(Infinity))
})

test('line puts ts and type first and keeps field order', () => {
  const line = format.line(TS + 0.345, 'app_focus', [
    ['app', 'Ghostty'],
    ['bundle_id', 'com.mitchellh.ghostty'],
    ['pid', 12345],
  ])
  assert.equal(line,
    '{"ts":"2026-05-20T06:57:12.345Z","type":"app_focus","app":"Ghostty","bundle_id":"com.mitchellh.ghostty","pid":12345}\n')
})

test('line writes a scrubbed title as null', () => {
  const line = format.line(TS, 'window_title', [['title', null]])
  assert.ok(line.includes('"title":null'))
})

test('line rejects unknown event types', () => {
  assert.throws(() => format.line(TS, 'nonsense', []))
})
