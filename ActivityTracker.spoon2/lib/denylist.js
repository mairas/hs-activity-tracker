// @ts-check
// Title scrubbing for privacy-sensitive apps and titles. A scrubbed title is
// logged as null, never omitted.

/** @typedef {{ bundleIds: string[], patterns: string[] }} DenylistRules */

/**
 * The title to log, or null to scrub it. Null and empty titles pass through.
 * @param {string | null} bundleId
 * @param {string | null} title
 * @param {DenylistRules} rules patterns are regular-expression sources
 * @returns {string | null}
 */
function scrub(bundleId, title, rules) {
  if (title === null || title === '') return title
  if (bundleId !== null && rules.bundleIds.includes(bundleId)) return null
  if (rules.patterns.some(p => new RegExp(p).test(title))) return null
  return title
}

module.exports = { scrub }
