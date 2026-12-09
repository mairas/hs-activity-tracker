// @ts-check
// Idle time from `ioreg -c IOHIDSystem`: HIDIdleTime is nanoseconds since the
// last keyboard, mouse or trackpad input, the value Hammerspoon 1's
// hs.host.idleTime() read. Hammerspoon 2 has no API for it.

const NANOSECONDS_PER_SECOND = 1e9

/**
 * @param {string} stdout
 * @returns {number | null} seconds, or null when the output has no HIDIdleTime
 */
function parseHidIdleSeconds(stdout) {
  const match = /"HIDIdleTime" = (\d+)/.exec(stdout)
  return match ? Number(match[1]) / NANOSECONDS_PER_SECOND : null
}

module.exports = { parseHidIdleSeconds }
