// @ts-check
const { test } = require('node:test')
const assert = require('node:assert/strict')
const debounce = require('../ActivityTracker.spoon2/lib/title-debounce.js')

test('emits on the first observation of a window', () => {
  const [state, emit] = debounce.shouldEmit(debounce.initialState(), 42, 1000, 2)
  assert.equal(emit, true)
  assert.equal(state[42], 1000)
})

test('suppresses inside the window and still records the observation', () => {
  const [state, emit] = debounce.shouldEmit({ 42: 1000 }, 42, 1001, 2)
  assert.equal(emit, false)
  assert.equal(state[42], 1001)
})

test('emits again once the window has elapsed since the last observation', () => {
  const [, emit] = debounce.shouldEmit({ 42: 1000 }, 42, 1002, 2)
  assert.equal(emit, true)
})

test('keeps a sustained sub-debounce stream suppressed', () => {
  let [state, emit] = debounce.shouldEmit(debounce.initialState(), 42, 1000, 2)
  assert.equal(emit, true)
  for (let i = 1; i <= 10; i++) {
    ;[state, emit] = debounce.shouldEmit(state, 42, 1000 + i, 2)
    assert.equal(emit, false, `tick ${i}`)
  }
  ;[state, emit] = debounce.shouldEmit(state, 42, 1013, 2)
  assert.equal(emit, true)
})

test('tracks windows independently', () => {
  const [state, emit] = debounce.shouldEmit({ 42: 1000 }, 99, 1000, 2)
  assert.equal(emit, true)
  assert.deepEqual(state, { 42: 1000, 99: 1000 })
})

test('always emits when the debounce is zero', () => {
  const [, emit] = debounce.shouldEmit({ 42: 1000 }, 42, 1000, 0)
  assert.equal(emit, true)
})

test('mark seeds and overwrites without mutating its input', () => {
  const before = { 42: 900 }
  const after = debounce.mark(before, 42, 1000)
  assert.equal(after[42], 1000)
  assert.equal(before[42], 900)
})

test('shouldEmit does not mutate its input', () => {
  const before = { 42: 1000 }
  debounce.shouldEmit(before, 42, 1001, 2)
  assert.deepEqual(before, { 42: 1000 })
})
