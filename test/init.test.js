// @ts-check
// init.js under a stub `hs`: the file API is backed by Node's fs in a temporary
// directory, ioreg output and the frontmost app are set per test, and timer
// callbacks are captured so a test can fire them.
const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const IDLE_SECONDS = 4439
const IOREG_WITH_IDLE = `{\n  "HIDIdleTime" = ${IDLE_SECONDS}000000000\n}\n`

const stub = {
  ioregStdout: IOREG_WITH_IDLE,
  /** @type {() => unknown} */
  frontmost: () => null,
  /** @type {{ seconds: number, fn: () => void }[]} */
  timers: [],
  /** @type {{ code: string, message: string } | null} */
  lastError: null,
  fsyncSucceeds: true,
  ioregFails: false,
}

const hsStub = {
  task: { runAsync: async () => {
    if (stub.ioregFails) throw new Error('ioreg failed')
    return { exitCode: 0, stdout: stub.ioregStdout, stderr: '' }
  } },
  application: { frontmost: () => stub.frontmost(), on() {}, off() {} },
  windowfilter: { create: () => ({ on() {}, off() {} }) },
  power: { on() {}, off() {} },
  timer: {
    /** @param {number} seconds @param {() => void} fn */
    doEvery(seconds, fn) {
      stub.timers.push({ seconds, fn })
      return { stop() {} }
    },
  },
  fs: {
    get lastError() { return stub.lastError },
    /** @param {string} p */
    mkdir(p) { fs.mkdirSync(p, { recursive: true }); return true },
    /** @param {string} p @param {number} mode */
    setPermissions(p, mode) { fs.chmodSync(p, mode); return true },
    /** @param {string} p @param {string} flags @param {number} mode */
    open(p, flags, mode) {
      let fd
      try { fd = fs.openSync(p, flags, mode) } catch (e) {
        const err = /** @type {NodeJS.ErrnoException} */ (e)
        stub.lastError = { code: err.code ?? 'EIO', message: err.message.replace(/^\w+: /, '') }
        return null
      }
      return {
        /** @param {string} text */
        write(text) { fs.writeSync(fd, text); return true },
        flush() { return stub.fsyncSucceeds },
        /** @param {number} m */
        setPermissions(m) { fs.fchmodSync(fd, m); return true },
        close() { fs.closeSync(fd); return true },
      }
    },
  },
}
Object.assign(globalThis, { hs: hsStub })

const tracker = require('../ActivityTracker.spoon2/init.js')

/** @type {string} */
let tmp

/** Lets the awaited ioreg sample and the code after it run. */
const settle = () => new Promise(resolve => setImmediate(resolve))

function start() {
  tracker.start({ logDir: `${tmp}/events`, diagnosticLog: `${tmp}/tracker.log` })
}

/** @returns {{ type: string, [key: string]: unknown }[]} */
function events() {
  const dir = `${tmp}/events`
  return fs.readdirSync(dir).flatMap(f =>
    fs.readFileSync(`${dir}/${f}`, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)))
}

function diagLines() {
  const file = `${tmp}/tracker.log`
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : []
}

/** @param {number} seconds */
function fireTimer(seconds) {
  const timer = stub.timers.find(t => t.seconds === seconds)
  assert.ok(timer, `no timer every ${seconds} s`)
  timer.fn()
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-init-'))
  stub.ioregStdout = IOREG_WITH_IDLE
  stub.frontmost = () => null
  stub.timers = []
  stub.lastError = null
  stub.fsyncSucceeds = true
  stub.ioregFails = false
})

afterEach(() => {
  tracker.stop()
  fs.rmSync(tmp, { recursive: true, force: true })
})

test('the first idle sample opens an idle period', async () => {
  start()
  await settle()
  assert.deepEqual(events().map(e => e.type), ['tracker', 'idle_start'])
})

test('ioreg output without HIDIdleTime writes no idle event and one diagnostic line', async () => {
  stub.ioregStdout = '+-o IOHIDSystem\n{}\n'
  start()
  await settle()
  assert.deepEqual(events().map(e => e.type), ['tracker'])
  const diag = diagLines()
  assert.equal(diag.length, 1)
  assert.match(diag[0], /no HIDIdleTime/)
})

for (const [reason, event] of [['reload', 'reloaded'], ['quit', 'stopped']]) {
  test(`shutdown('${reason}') ends the file with tracker ${event}`, async () => {
    start()
    await settle()
    tracker.shutdown(/** @type {'reload' | 'quit'} */ (reason))
    const last = events().at(-1)
    assert.equal(last?.type, 'tracker')
    assert.equal(last?.event, event)
  })
}

test('an open failure logs the hs.fs error code and message', async () => {
  fs.mkdirSync(`${tmp}/events/${new Date().toISOString().slice(0, 10)}.jsonl`, { recursive: true })
  start()
  await settle()
  assert.match(diagLines()[0], /cannot open \S+\.jsonl: EISDIR: illegal operation on a directory/)
})

test('an open failure without hs.fs.lastError logs unknown error', async () => {
  const open = hsStub.fs.open
  hsStub.fs.open = (p, flags, mode) => p.endsWith('.jsonl') ? null : open(p, flags, mode)
  try {
    start()
    await settle()
  } finally {
    hsStub.fs.open = open
  }
  assert.match(diagLines()[0], /cannot open \S+\.jsonl: unknown error$/)
})

test('a write that succeeds is not reported as failed when fsync fails', async () => {
  stub.fsyncSucceeds = false
  start()
  await settle()
  assert.deepEqual(events().map(e => e.type), ['tracker', 'idle_start'])
  assert.deepEqual(diagLines(), [])
})

test('an exception in the heartbeat body goes to the diagnostic log', async () => {
  start()
  await settle()
  stub.frontmost = () => { throw new Error('boom') }
  fireTimer(300)
  await settle()
  assert.ok(diagLines().some(l => /heartbeat failed: Error: boom/.test(l)), diagLines().join('\n'))
})

test('a failed idle sample is logged and the next tick samples again', async () => {
  stub.ioregFails = true
  start()
  await settle()
  assert.ok(diagLines().some(l => /idle sample failed: Error: ioreg failed/.test(l)), diagLines().join('\n'))
  stub.ioregFails = false
  fireTimer(15)
  await settle()
  assert.deepEqual(events().map(e => e.type), ['tracker', 'idle_start'])
})
