// @ts-check
// Idle state machine over (state, now, idleTime). See docs/design.md, "Idle handling".
// Timestamps come from now - idleTime, so they are exact rather than poll-quantized.
// An idle period ends only when the sampled idle time goes down: HIDIdleTime
// is reset by input and by nothing else, while the derived start drifts when
// the counter runs slower than the wall clock or a sample is handled late.

/** @typedef {{ lastLoggedIdleStart: number | null, lastIdleTime: number }} IdleState */
/** @typedef {{ type: 'idle_start' | 'active_resumed', ts: number }} IdleEvent */
/** @typedef {{ idleMinThresholdSeconds: number }} IdleConfig */

/** @returns {IdleState} */
function initialState() {
  return { lastLoggedIdleStart: null, lastIdleTime: 0 }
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
      ? [{ lastLoggedIdleStart: idleStart, lastIdleTime: idleTime }, [{ type: 'idle_start', ts: idleStart }]]
      : [{ lastLoggedIdleStart: null, lastIdleTime: idleTime }, []]
  }
  if (idleTime >= state.lastIdleTime) {
    return [{ lastLoggedIdleStart: last, lastIdleTime: idleTime }, []]
  }
  /** @type {IdleEvent[]} */
  const events = [{ type: 'active_resumed', ts: idleStart }]
  if (!idleNow) return [{ lastLoggedIdleStart: null, lastIdleTime: idleTime }, events]
  events.push({ type: 'idle_start', ts: idleStart })
  return [{ lastLoggedIdleStart: idleStart, lastIdleTime: idleTime }, events]
}

module.exports = { initialState, step }
