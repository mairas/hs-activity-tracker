// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const idle = require('../ActivityTracker.spoon2/lib/idle.js')

const config = { idleMinThresholdSeconds: 15, idleTimestampToleranceSeconds: 2 }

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
  const [state, events] = idle.step({ lastLoggedIdleStart: 970 }, 1030, 60, config)
  assert.deepEqual(events, [])
  assert.equal(state.lastLoggedIdleStart, 970)
})

test('tolerates jitter within the tolerance', () => {
  const [, events] = idle.step({ lastLoggedIdleStart: 970 }, 1030, 59, config)
  assert.deepEqual(events, [])
})

test('emits active_resumed when the user returns', () => {
  const [state, events] = idle.step({ lastLoggedIdleStart: 970 }, 1100, 5, config)
  assert.deepEqual(events, [{ type: 'active_resumed', ts: 1095 }])
  assert.equal(state.lastLoggedIdleStart, null)
})

test('emits active_resumed then idle_start when input happened between ticks', () => {
  const [state, events] = idle.step({ lastLoggedIdleStart: 970 }, 1100, 20, config)
  assert.deepEqual(events, [
    { type: 'active_resumed', ts: 1080 },
    { type: 'idle_start', ts: 1080 },
  ])
  assert.equal(state.lastLoggedIdleStart, 1080)
})

test('does not mutate the input state', () => {
  const state = { lastLoggedIdleStart: 970 }
  idle.step(state, 1100, 5, config)
  assert.equal(state.lastLoggedIdleStart, 970)
})
