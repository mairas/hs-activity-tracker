// @ts-check
// Event line formatting: one JSON object per line, ts and type first, then
// the fields in the order given.

/** @typedef {string | number | boolean | null | undefined} FieldValue */
/** @typedef {[string, FieldValue]} Field */

const EVENT_TYPES = new Set([
  'app_focus', 'window_focus', 'window_title', 'idle_start',
  'active_resumed', 'heartbeat', 'system', 'tracker',
])

// Matches the Lua tracker's %.14g so float fields read the same in old and new logs.
const FLOAT_SIGNIFICANT_DIGITS = 14
const MAX_EXACT_INTEGER_TEXT = 1e15

/**
 * Unix-epoch seconds as ISO 8601 UTC with milliseconds, e.g. 2026-05-20T06:57:12.345Z.
 * @param {number} ts
 */
function iso8601UtcMs(ts) {
  return new Date(Math.round(ts * 1000)).toISOString()
}

/**
 * UTC date of a Unix-epoch timestamp, e.g. 2026-05-20.
 * @param {number} ts
 */
function dateString(ts) {
  return new Date(Math.floor(ts) * 1000).toISOString().slice(0, 10)
}

/** @param {FieldValue} v */
function encodeValue(v) {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error(`cannot encode ${v}`)
    if (Number.isInteger(v) && Math.abs(v) < MAX_EXACT_INTEGER_TEXT) return String(v)
    return String(Number(v.toPrecision(FLOAT_SIGNIFICANT_DIGITS)))
  }
  return JSON.stringify(v)
}

/**
 * One event as a JSONL line, including the trailing newline.
 * @param {number} ts
 * @param {string} type
 * @param {Field[]} fields
 */
function line(ts, type, fields) {
  if (!EVENT_TYPES.has(type)) throw new Error(`invalid event type: ${type}`)
  /** @type {Field[]} */
  const items = [['ts', iso8601UtcMs(ts)], ['type', type], ...fields]
  return '{' + items.map(([k, v]) => `${JSON.stringify(k)}:${encodeValue(v)}`).join(',') + '}\n'
}

module.exports = { iso8601UtcMs, dateString, encodeValue, line }
