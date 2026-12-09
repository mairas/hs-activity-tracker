// @ts-check
const { test, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Writer } = require('../ActivityTracker.spoon2/lib/writer.js')

/** @type {import('../ActivityTracker.spoon2/lib/writer.js').FileOps} */
const nodeOps = {
  ensureDir(dir, mode) {
    fs.mkdirSync(dir, { recursive: true })
    fs.chmodSync(dir, mode)
  },
  openAppend(file, mode) {
    try {
      const fd = fs.openSync(file, 'a', mode)
      fs.fchmodSync(fd, mode)
      return {
        write: text => { fs.writeSync(fd, text); return true },
        close: () => fs.closeSync(fd),
      }
    } catch (e) {
      return String(e)
    }
  },
}

const DAY1 = 1779260232 // 2026-05-20T06:57:12Z
const DAY2 = DAY1 + 86400

/** @type {string} */
let tmp
/** @type {InstanceType<typeof Writer>} */
let w

/** @param {Partial<ConstructorParameters<typeof Writer>[0]>} [extra] */
function makeWriter(extra = {}) {
  return new Writer({ logDir: `${tmp}/events`, diagnosticLog: `${tmp}/tracker.log`, ops: nodeOps, ...extra })
}

/** @param {string} date */
function lines(date) {
  const file = `${tmp}/events/${date}.jsonl`
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean) : null
}

/** @param {string} p */
const mode = p => (fs.statSync(p).mode & 0o777).toString(8)

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-'))
  w = makeWriter()
})

afterEach(() => {
  w.close()
  fs.rmSync(tmp, { recursive: true, force: true })
})

test('writes events as lines appended to the day file', () => {
  w.write(DAY1, 'tracker', [['event', 'started']])
  w.write(DAY1 + 60, 'heartbeat', [['idle_seconds', 5]])
  const out = lines('2026-05-20')
  assert.equal(out?.length, 2)
  assert.ok(out?.[0].includes('"event":"started"'))
})

test('creates the directory 0700 and the file 0600', () => {
  w.write(DAY1, 'tracker', [['event', 'started']])
  assert.equal(mode(`${tmp}/events`), '700')
  assert.equal(mode(`${tmp}/events/2026-05-20.jsonl`), '600')
})

test('rotates on UTC date rollover with day_rotated on both files', () => {
  w.write(DAY1, 'app_focus', [['app', 'X']])
  w.write(DAY2, 'app_focus', [['app', 'Y']])
  const old = lines('2026-05-20') ?? []
  const next = lines('2026-05-21') ?? []
  assert.equal(old.length, 2)
  assert.ok(old[1].includes('"event":"day_rotated"'))
  assert.equal(next.length, 2)
  assert.ok(next[0].includes('"event":"day_rotated"'))
  assert.ok(next[1].includes('"app":"Y"'))
})

test('runs onRotation between the new file marker and the triggering event', () => {
  w = makeWriter({ onRotation: writer => writer.write(DAY2, 'app_focus', [['app', 'Replay']]) })
  w.write(DAY1, 'app_focus', [['app', 'X']])
  w.write(DAY2, 'app_focus', [['app', 'Triggering']])
  const next = lines('2026-05-21') ?? []
  assert.equal(next.length, 3)
  assert.ok(next[1].includes('"app":"Replay"'))
  assert.ok(next[2].includes('"app":"Triggering"'))
})

test('writes a past-dated event into the open file without rotating', () => {
  let rotations = 0
  w = makeWriter({ onRotation: () => { rotations++ } })
  w.write(DAY2, 'tracker', [['event', 'started']])
  w.write(DAY1, 'idle_start', [['idle_started_at', DAY1]])
  assert.equal(rotations, 0)
  assert.equal(lines('2026-05-20'), null)
  assert.equal(lines('2026-05-21')?.length, 2)
})

test('does not recurse when onRotation writes a past-dated event', () => {
  let rotations = 0
  w = makeWriter({
    onRotation: writer => {
      rotations++
      writer.write(DAY1, 'idle_start', [['idle_started_at', DAY1]])
    },
  })
  w.write(DAY1, 'tracker', [['event', 'started']])
  w.write(DAY2, 'app_focus', [['app', 'X']])
  assert.equal(rotations, 1)
})

test('drops the event and logs to the diagnostic log when the file cannot be opened', () => {
  fs.mkdirSync(`${tmp}/events`)
  fs.mkdirSync(`${tmp}/events/2026-05-20.jsonl`)
  assert.equal(w.write(DAY1, 'tracker', [['event', 'started']]), false)
  w.close()
  const diag = fs.readFileSync(`${tmp}/tracker.log`, 'utf8')
  assert.match(diag, /cannot open .*2026-05-20\.jsonl/)
  assert.match(diag, /dropping event tracker/)
})

test('a write the handle reports as failed returns false and logs write failed', () => {
  /** @type {import('../ActivityTracker.spoon2/lib/writer.js').FileOps} */
  const failingWrites = {
    ensureDir: nodeOps.ensureDir,
    openAppend(file, fileMode) {
      const opened = nodeOps.openAppend(file, fileMode)
      if (typeof opened === 'string' || file.endsWith('tracker.log')) return opened
      return { write: () => false, close: opened.close }
    },
  }
  w = makeWriter({ ops: failingWrites })
  assert.equal(w.write(DAY1, 'tracker', [['event', 'started']]), false)
  w.close()
  assert.match(fs.readFileSync(`${tmp}/tracker.log`, 'utf8'), /write failed \(tracker\)/)
})

test('an open failure at rotation closes day 1, drops the event, and reopens later', () => {
  w.write(DAY1, 'app_focus', [['app', 'X']])
  fs.mkdirSync(`${tmp}/events/2026-05-21.jsonl`)
  assert.equal(w.write(DAY2, 'app_focus', [['app', 'Dropped']]), false)

  const day1 = lines('2026-05-20') ?? []
  assert.ok(day1.at(-1)?.includes('"event":"day_rotated"'))
  const diag = fs.readFileSync(`${tmp}/tracker.log`, 'utf8')
  assert.match(diag, /cannot open .*2026-05-21\.jsonl/)
  assert.match(diag, /dropping event app_focus/)

  fs.rmdirSync(`${tmp}/events/2026-05-21.jsonl`)
  assert.equal(w.write(DAY2 + 60, 'app_focus', [['app', 'Y']]), true)
  const day2 = lines('2026-05-21') ?? []
  assert.equal(day2.length, 1)
  assert.ok(day2[0].includes('"app":"Y"'))
  assert.equal(lines('2026-05-20')?.length, day1.length)
})
