// @ts-check
// Idle state machine over (state, now, idleTime). See docs/design.md, "Idle handling".
// Timestamps come from now - idleTime, so they are exact rather than poll-quantized.

/** @typedef {{ lastLoggedIdleStart: number | null }} IdleState */
/** @typedef {{ type: 'idle_start' | 'active_resumed', ts: number }} IdleEvent */
/** @typedef {{ idleMinThresholdSeconds: number, idleTimestampToleranceSeconds: number }} IdleConfig */

/** @returns {IdleState} */
function initialState() {
  return { lastLoggedIdleStart: null }
}

/**
 * @param {IdleState} state
 * @param {number} now seconds since the epoch
 * @param {number} idleTime seconds since the last HID input
 * @param {IdleConfig} config
 * @returns {[IdleState, IdleEvent[]]}
 */
function step(state, now, idleTime, config) {
  const idleStart = now - idleTime
  const idleNow = idleTime >= config.idleMinThresholdSeconds
  const last = state.lastLoggedIdleStart

  if (last === null) {
    return idleNow
      ? [{ lastLoggedIdleStart: idleStart }, [{ type: 'idle_start', ts: idleStart }]]
      : [{ lastLoggedIdleStart: null }, []]
  }
  if (Math.abs(idleStart - last) <= config.idleTimestampToleranceSeconds) {
    return [{ lastLoggedIdleStart: last }, []]
  }
  /** @type {IdleEvent[]} */
  const events = [{ type: 'active_resumed', ts: idleStart }]
  if (!idleNow) return [{ lastLoggedIdleStart: null }, events]
  events.push({ type: 'idle_start', ts: idleStart })
  return [{ lastLoggedIdleStart: idleStart }, events]
}

module.exports = { initialState, step }
