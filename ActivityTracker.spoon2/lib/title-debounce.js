// @ts-check
// Leading-edge debounce of window_title events per window. Every observation,
// emitted or not, restarts the window, so an animated title (spinner, progress
// counter) stays silent after its first frame. The settled title at the end of
// a burst is lost; a trailing flush would need a timer for little gain.

/** @typedef {Record<number, number>} DebounceState window id -> last observation (s) */

/** @returns {DebounceState} */
function initialState() {
  return {}
}

/**
 * @param {DebounceState} state
 * @param {number} windowId
 * @param {number} ts
 * @param {number} debounceSeconds 0 disables suppression
 * @returns {[DebounceState, boolean]}
 */
function shouldEmit(state, windowId, ts, debounceSeconds) {
  const last = state[windowId]
  const emit = last === undefined || debounceSeconds <= 0 || ts - last >= debounceSeconds
  return [{ ...state, [windowId]: ts }, emit]
}

/**
 * Record an observation without asking whether to emit; window_focus calls
 * this so the title burst that follows a focus change is suppressed.
 * @param {DebounceState} state
 * @param {number} windowId
 * @param {number} ts
 */
function mark(state, windowId, ts) {
  return { ...state, [windowId]: ts }
}

module.exports = { initialState, shouldEmit, mark }
