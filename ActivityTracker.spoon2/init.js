// @ts-check
// ActivityTracker: records macOS application, window and idle activity to a
// JSONL event log. The only file that touches hs.*; the logic is in lib/.
// See docs/design.md for the event schema.

const configMod = require('./lib/config.js')
const denylist = require('./lib/denylist.js')
const idle = require('./lib/idle.js')
const ioreg = require('./lib/ioreg.js')
const titleDebounce = require('./lib/title-debounce.js')
const { Writer } = require('./lib/writer.js')

/** @typedef {import('./lib/format.js').Field} Field */
/** @typedef {import('./lib/config.js').Config} Config */

const IOREG = '/usr/sbin/ioreg'
const IOREG_ARGS = ['-c', 'IOHIDSystem', '-d', '1', '-r']

/** @type {[HSPowerEvent, string][]} */
const SYSTEM_EVENTS = [
  ['screensDidLock', 'screen_locked'],
  ['screensDidUnlock', 'screen_unlocked'],
  ['systemWillSleep', 'will_sleep'],
  ['systemDidWake', 'did_wake'],
  ['screensDidWake', 'screen_on'],
  ['screensDidSleep', 'screen_off'],
]

/** @type {import('./lib/writer.js').FileOps} */
const hsFileOps = {
  ensureDir(path, mode) {
    hs.fs.mkdir(path)
    hs.fs.setPermissions(path, mode)
  },
  openAppend(path, mode) {
    const file = hs.fs.open(path, 'a', mode)
    if (!file) {
      const error = hs.fs.lastError
      return error ? `${error.code}: ${error.message}` : 'unknown error'
    }
    file.setPermissions(mode)
    return {
      write: text => file.write(text),
      close: () => { file.close() },
    }
  },
}

const now = () => Date.now() / 1000

class ActivityTracker {
  constructor() {
    this.running = false
    /** @type {Config} */
    this.config = configMod.merge()
    /** @type {InstanceType<typeof Writer> | null} */
    this.writer = null
    this.idleState = idle.initialState()
    this.debounceState = titleDebounce.initialState()
    this.idleSampleInFlight = false
    /** @type {HSWindowFilter | null} */
    this.windowFilter = null
    /** @type {HSTimer[]} */
    this.timers = []
    /** @type {(() => void)[]} */
    this.unsubscribers = []
  }

  /**
   * Runs a callback so that an exception, or the rejection of the promise it
   * returns, goes to the diagnostic log and the console instead of into
   * Hammerspoon.
   * @param {string} what
   * @param {() => void | Promise<void>} fn
   */
  guard(what, fn) {
    /** @param {unknown} e */
    const report = e => {
      console.log(`[ActivityTracker] ${what}: ${e}`)
      this.writer?.diag(`${what} failed: ${e}`)
    }
    try {
      const result = fn()
      if (result instanceof Promise) result.catch(report)
    } catch (e) { report(e) }
  }

  /**
   * @param {string} type
   * @param {Field[]} fields
   * @param {number} [ts]
   */
  emit(type, fields, ts = now()) {
    this.writer?.write(ts, type, fields)
  }

  /**
   * @param {string | null} bundleId
   * @param {string | null} title
   */
  scrub(bundleId, title) {
    return denylist.scrub(bundleId, title, {
      bundleIds: this.config.titleDenylistBundleIds,
      patterns: this.config.titleDenylistPatterns,
    })
  }

  /**
   * @param {HSApplication} app
   * @returns {Field[]}
   */
  appFields(app) {
    return [['app', app.name], ['bundle_id', app.bundleID], ['pid', app.pid]]
  }

  /**
   * @param {HSWindow} win
   * @returns {Field[]}
   */
  windowFields(win) {
    const app = win.application
    const bundleId = app?.bundleID ?? null
    return [
      ['app', app?.name ?? null],
      ['bundle_id', bundleId],
      ['window_id', win.id],
      ['title', this.scrub(bundleId, win.title)],
    ]
  }

  /** @param {HSWindow} win */
  emitWindowFocus(win) {
    const ts = now()
    this.emit('window_focus', this.windowFields(win), ts)
    this.debounceState = titleDebounce.mark(this.debounceState, win.id, ts)
  }

  /** @param {HSWindow} win */
  emitWindowTitle(win) {
    const ts = now()
    const [state, emit] = titleDebounce.shouldEmit(
      this.debounceState, win.id, ts, this.config.windowTitleDebounceSeconds)
    this.debounceState = state
    if (emit) this.emit('window_title', this.windowFields(win), ts)
  }

  // Makes the current file readable on its own: written after `tracker started`
  // and after each day rotation. An idle period that is already open is
  // repeated with its original start.
  /** @param {number} ts */
  replayState(ts) {
    const app = hs.application.frontmost()
    if (app) {
      this.emit('app_focus', this.appFields(app), ts)
      const win = app.focusedWindow
      if (win) {
        this.emit('window_focus', this.windowFields(win), ts)
        this.debounceState = titleDebounce.mark(this.debounceState, win.id, ts)
      }
    }
    const idleStart = this.idleState.lastLoggedIdleStart
    if (idleStart !== null) this.emit('idle_start', [['idle_started_at', idleStart]], idleStart)
  }

  /** @returns {Promise<number | null>} seconds since the last HID input */
  async sampleIdleSeconds() {
    const result = await hs.task.runAsync(IOREG, IOREG_ARGS)
    return ioreg.parseHidIdleSeconds(result.stdout)
  }

  async idleTick() {
    if (this.idleSampleInFlight) return
    this.idleSampleInFlight = true
    try {
      const idleSeconds = await this.sampleIdleSeconds()
      if (!this.running) return
      if (idleSeconds === null) {
        this.writer?.diag('ioreg output had no HIDIdleTime')
        return
      }
      const [state, events] = idle.step(this.idleState, now(), idleSeconds, this.config)
      this.idleState = state
      for (const ev of events) {
        if (ev.type === 'idle_start') this.emit('idle_start', [['idle_started_at', ev.ts]], ev.ts)
        else this.emit('active_resumed', [['resumed_at', ev.ts]], ev.ts)
      }
    } finally {
      this.idleSampleInFlight = false
    }
  }

  async heartbeat() {
    let idleSeconds = null
    try { idleSeconds = await this.sampleIdleSeconds() } catch (e) {
      this.writer?.diag(`idle sample failed: ${e}`)
    }
    if (!this.running) return
    const app = hs.application.frontmost()
    const win = app?.focusedWindow ?? null
    this.emit('heartbeat', [
      ['idle_seconds', idleSeconds === null ? null : Math.floor(idleSeconds)],
      ['focused_app', app?.name ?? null],
      ['focused_title', this.scrub(app?.bundleID ?? null, win?.title ?? null)],
    ])
  }

  startWatchers() {
    /** @param {HSApplication | null} app */
    const onActivate = app => this.guard('app_focus', () => {
      if (app) this.emit('app_focus', this.appFields(app))
    })
    hs.application.on('didActivate', onActivate)
    this.unsubscribers.push(() => hs.application.off('didActivate', onActivate))

    const filter = hs.windowfilter.create()
    if (filter) {
      /** @param {HSWindow | null} win */
      const onFocus = win => this.guard('window_focus', () => { if (win) this.emitWindowFocus(win) })
      /** @param {HSWindow | null} win */
      const onTitle = win => this.guard('window_title', () => { if (win) this.emitWindowTitle(win) })
      filter.on('windowFocused', onFocus)
      filter.on('windowTitleChanged', onTitle)
      this.unsubscribers.push(() => {
        filter.off('windowFocused', onFocus)
        filter.off('windowTitleChanged', onTitle)
      })
      this.windowFilter = filter
    } else {
      this.writer?.diag('hs.windowfilter.create() returned null; no window events')
    }

    for (const [event, name] of SYSTEM_EVENTS) {
      const onPower = () => this.guard('system', () => this.emit('system', [['event', name]]))
      hs.power.on(event, onPower)
      this.unsubscribers.push(() => hs.power.off(event, onPower))
    }
  }

  startTimers() {
    this.timers.push(
      hs.timer.doEvery(this.config.pollIntervalSeconds, () => this.guard('idle sample', () => this.idleTick())),
      hs.timer.doEvery(this.config.heartbeatIntervalSeconds, () => this.guard('heartbeat', () => this.heartbeat())),
    )
  }

  /**
   * Start recording. Overrides are shallow-merged over the defaults in
   * lib/config.js. Does nothing if already running.
   * @param {Partial<Config>} [overrides]
   */
  start(overrides) {
    if (this.running) return this
    const config = configMod.merge(overrides)
    const errors = configMod.validate(config)
    if (errors.length > 0) {
      console.log(`[ActivityTracker] config invalid, not started: ${errors.join('; ')}`)
      return this
    }
    this.config = config
    this.idleState = idle.initialState()
    this.debounceState = titleDebounce.initialState()
    this.writer = new Writer({
      logDir: config.logDir,
      diagnosticLog: config.diagnosticLog,
      ops: hsFileOps,
      onRotation: () => this.replayState(now()),
    })
    this.running = true

    const ts = now()
    this.emit('tracker', [['event', 'started']], ts)
    this.replayState(ts)
    this.startWatchers()
    this.startTimers()
    this.guard('idle sample', () => this.idleTick())
    console.log(`[ActivityTracker] started; logDir=${config.logDir}`)
    return this
  }

  /**
   * Stop recording, ending the file with `tracker <event>`.
   * @param {'stopped' | 'reloaded'} [event]
   */
  stop(event = 'stopped') {
    if (!this.running) return this
    this.guard('stop', () => this.emit('tracker', [['event', event]]))
    for (const unsubscribe of this.unsubscribers) this.guard('unsubscribe', unsubscribe)
    this.unsubscribers = []
    this.windowFilter = null
    for (const timer of this.timers) timer.stop()
    this.timers = []
    this.writer?.close()
    this.writer = null
    this.running = false
    return this
  }

  /**
   * Called by hs.spoons before the config is torn down.
   * @param {'reload' | 'quit'} reason
   */
  shutdown(reason) {
    this.stop(reason === 'reload' ? 'reloaded' : 'stopped')
  }
}

module.exports = new ActivityTracker()
