// @ts-check
// Defaults, shallow merge of the overrides passed to start(), and validation.

/** @type {Readonly<Config>} */
const DEFAULTS = Object.freeze({
  pollIntervalSeconds: 15,
  heartbeatIntervalSeconds: 300,
  idleMinThresholdSeconds: 15,
  idleTimestampToleranceSeconds: 2,
  // Coalesces animated window titles into one event per burst; 0 disables.
  windowTitleDebounceSeconds: 2,
  logDir: '~/.local/share/hs-activity-tracker/events',
  diagnosticLog: '~/.local/share/hs-activity-tracker/tracker.log',
  titleDenylistBundleIds: ['com.apple.SecurityAgent'],
  // Regular-expression sources.
  titleDenylistPatterns: ['Private Browsing', 'Incognito'],
})

/**
 * @typedef {{
 *   pollIntervalSeconds: number,
 *   heartbeatIntervalSeconds: number,
 *   idleMinThresholdSeconds: number,
 *   idleTimestampToleranceSeconds: number,
 *   windowTitleDebounceSeconds: number,
 *   logDir: string,
 *   diagnosticLog: string,
 *   titleDenylistBundleIds: string[],
 *   titleDenylistPatterns: string[],
 * }} Config
 */

/**
 * Nested values such as the pattern list are replaced, not merged.
 * @param {Partial<Config>} [overrides]
 * @returns {Config}
 */
function merge(overrides = {}) {
  return {
    ...DEFAULTS,
    titleDenylistBundleIds: [...DEFAULTS.titleDenylistBundleIds],
    titleDenylistPatterns: [...DEFAULTS.titleDenylistPatterns],
    ...overrides,
  }
}

/**
 * @param {Config} config
 * @returns {string[]} one message per problem; empty when valid
 */
function validate(config) {
  const errors = []
  for (const key of /** @type {const} */ ([
    'pollIntervalSeconds', 'heartbeatIntervalSeconds',
    'idleMinThresholdSeconds', 'idleTimestampToleranceSeconds',
  ])) {
    const v = config[key]
    if (typeof v !== 'number' || !(v > 0)) errors.push(`${key} must be a positive number`)
  }
  const debounce = config.windowTitleDebounceSeconds
  if (typeof debounce !== 'number' || !(debounce >= 0)) {
    errors.push('windowTitleDebounceSeconds must be a non-negative number')
  }
  for (const key of /** @type {const} */ (['logDir', 'diagnosticLog'])) {
    if (typeof config[key] !== 'string' || config[key] === '') errors.push(`${key} must be a non-empty string`)
  }
  /** @param {unknown} v */
  const isStringArray = v => Array.isArray(v) && v.every(item => typeof item === 'string')
  if (!isStringArray(config.titleDenylistBundleIds)) {
    errors.push('titleDenylistBundleIds must be an array of strings')
  }
  if (!isStringArray(config.titleDenylistPatterns)) {
    errors.push('titleDenylistPatterns must be an array of strings')
  } else {
    for (const p of config.titleDenylistPatterns) {
      try { new RegExp(p) } catch { errors.push(`titleDenylistPatterns: invalid pattern ${JSON.stringify(p)}`) }
    }
  }
  return errors
}

module.exports = { DEFAULTS, merge, validate }
