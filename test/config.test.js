// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const config = require('../ActivityTracker.spoon2/lib/config.js')

test('merge replaces only the keys given', () => {
  const merged = config.merge({ titleDenylistPatterns: ['Secret'] })
  assert.deepEqual(merged.titleDenylistPatterns, ['Secret'])
  assert.equal(merged.pollIntervalSeconds, config.DEFAULTS.pollIntervalSeconds)
})

test('the defaults are valid', () => {
  assert.deepEqual(config.validate(config.DEFAULTS), [])
})

test('validate rejects non-positive intervals and a negative debounce', () => {
  const errors = config.validate({ ...config.DEFAULTS, pollIntervalSeconds: 0, windowTitleDebounceSeconds: -1 })
  assert.equal(errors.length, 2)
})

test('validate rejects empty paths and invalid patterns', () => {
  const errors = config.validate({ ...config.DEFAULTS, logDir: '', titleDenylistPatterns: ['('] })
  assert.equal(errors.length, 2)
})

test('validate accepts a zero debounce', () => {
  assert.deepEqual(config.validate({ ...config.DEFAULTS, windowTitleDebounceSeconds: 0 }), [])
})
