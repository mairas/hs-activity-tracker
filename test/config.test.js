// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const config = require('../ActivityTracker.spoon2/lib/config.js')

/** @param {string[]} errors the key each message starts with */
const errorKeys = errors => errors.map(e => e.split(/[ :]/)[0])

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
  assert.deepEqual(errorKeys(errors), ['pollIntervalSeconds', 'windowTitleDebounceSeconds'])
})

test('validate rejects empty paths and invalid patterns', () => {
  const errors = config.validate({ ...config.DEFAULTS, logDir: '', titleDenylistPatterns: ['('] })
  assert.deepEqual(errorKeys(errors), ['logDir', 'titleDenylistPatterns'])
})

test('validate accepts a zero debounce', () => {
  assert.deepEqual(config.validate({ ...config.DEFAULTS, windowTitleDebounceSeconds: 0 }), [])
})

for (const key of /** @type {const} */ (['titleDenylistBundleIds', 'titleDenylistPatterns'])) {
  test(`validate rejects ${key} given as a string`, () => {
    const errors = config.validate({ ...config.DEFAULTS, [key]: /** @type {string[]} */ (/** @type {unknown} */ ('Secret')) })
    assert.deepEqual(errorKeys(errors), [key])
  })

  test(`validate rejects ${key} holding a non-string`, () => {
    const errors = config.validate({ ...config.DEFAULTS, [key]: /** @type {string[]} */ (/** @type {unknown} */ ([42])) })
    assert.deepEqual(errorKeys(errors), [key])
  })
}
