// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const idle = require('../ActivityTracker.spoon2/lib/idle.js')

/** @typedef {import('../ActivityTracker.spoon2/lib/idle.js').IdleState} IdleState */
/** @typedef {import('../ActivityTracker.spoon2/lib/idle.js').IdleEvent} IdleEvent */

const config = { idleMinThresholdSeconds: 15 }

/**
 * @param {[number, number][]} samples (now, idleTime) pairs
 * @returns {[IdleState, IdleEvent[]]}
 */
function run(samples) {
  let state = idle.initialState()
  /** @type {IdleEvent[]} */
  const all = []
  for (const [now, idleTime] of samples) {
    const [next, events] = idle.step(state, now, idleTime, config)
    state = next
    all.push(...events)
  }
  return [state, all]
}

test('emits nothing while active and no idle period is open', () => {
  const [state, events] = idle.step(idle.initialState(), 1000, 0, config)
  assert.equal(state.lastLoggedIdleStart, null)
  assert.deepEqual(events, [])
})

test('emits idle_start at the time of the last input when the threshold is crossed', () => {
  const [state, events] = idle.step(idle.initialState(), 1000, 30, config)
  assert.deepEqual(events, [{ type: 'idle_start', ts: 970 }])
  assert.equal(state.lastLoggedIdleStart, 970)
})

test('does not re-emit while the idle stretch continues', () => {
  const [state, events] = run([[1000, 30], [1015, 45], [1030, 60]])
  assert.deepEqual(events, [{ type: 'idle_start', ts: 970 }])
  assert.equal(state.lastLoggedIdleStart, 970)
})

test('a late sample does not end the idle period', () => {
  // Read at 1015 with 45 s idle, but its continuation ran at 1020.
  const [state, events] = run([[1000, 30], [1020, 45], [1030, 60]])
  assert.deepEqual(events, [{ type: 'idle_start', ts: 970 }])
  assert.equal(state.lastLoggedIdleStart, 970)
})

test('an idle clock slower than the wall clock stays one idle period', () => {
  // While the screen is locked, HIDIdleTime advances about 14 s per 15 s poll.
  /** @type {[number, number][]} */
  const samples = []
  for (let i = 0; i < 240; i++) samples.push([1000 + 15 * i, 30 + 14 * i])
  const [state, events] = run(samples)
  assert.deepEqual(events, [{ type: 'idle_start', ts: 970 }])
  assert.equal(state.lastLoggedIdleStart, 970)
})

test('emits active_resumed when the user returns', () => {
  const [state, events] = run([[1000, 30], [1015, 45], [1100, 5]])
  assert.deepEqual(events.slice(1), [{ type: 'active_resumed', ts: 1095 }])
  assert.equal(state.lastLoggedIdleStart, null)
})

test('emits active_resumed then idle_start when input happened between ticks', () => {
  const [state, events] = run([[1000, 30], [1015, 45], [1100, 20]])
  assert.deepEqual(events.slice(1), [
    { type: 'active_resumed', ts: 1080 },
    { type: 'idle_start', ts: 1080 },
  ])
  assert.equal(state.lastLoggedIdleStart, 1080)
})

test('does not mutate the input state', () => {
  const [state] = idle.step(idle.initialState(), 1000, 30, config)
  const copy = { ...state }
  idle.step(state, 1100, 5, config)
  assert.deepEqual(state, copy)
})
