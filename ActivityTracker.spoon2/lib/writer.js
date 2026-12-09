// @ts-check
// Event writer: one open event file, lazy open, UTC daily rotation bracketed by
// `tracker day_rotated` on both files, 0700 directories and 0600 files, and a
// diagnostic log for failures. The only module that writes the event stream.
// File access goes through `ops` so tests can run it on Node's fs.

const format = require('./format.js')

/** @typedef {import('./format.js').Field} Field */
/** @typedef {{ write(text: string): boolean, close(): void }} AppendHandle */
/**
 * @typedef {{
 *   ensureDir(path: string, mode: number): void,
 *   openAppend(path: string, mode: number): AppendHandle | string,
 * }} FileOps openAppend returns an error message on failure
 */

const DIR_MODE = 0o700
const FILE_MODE = 0o600
/** @type {Field[]} */
const DAY_ROTATED = [['event', 'day_rotated']]

/** @param {string} path */
function dirOf(path) {
  const i = path.lastIndexOf('/')
  return i > 0 ? path.slice(0, i) : '.'
}

class Writer {
  /**
   * @param {{ logDir: string, diagnosticLog: string, ops: FileOps,
   *           onRotation?: (writer: Writer) => void }} opts
   */
  constructor(opts) {
    this.logDir = opts.logDir
    this.diagnosticLog = opts.diagnosticLog
    this.ops = opts.ops
    this.onRotation = opts.onRotation
    /** @type {AppendHandle | null} */
    this.handle = null
    /** @type {string | null} */
    this.handleDate = null
    /** @type {AppendHandle | null} */
    this.diagHandle = null
  }

  /** @param {string} message */
  diag(message) {
    if (!this.diagHandle) {
      this.ops.ensureDir(dirOf(this.diagnosticLog), DIR_MODE)
      const opened = this.ops.openAppend(this.diagnosticLog, FILE_MODE)
      if (typeof opened === 'string') return
      this.diagHandle = opened
    }
    const stamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
    this.diagHandle.write(`${stamp} ${message}\n`)
  }

  /** @param {string} date */
  openForDate(date) {
    this.ops.ensureDir(this.logDir, DIR_MODE)
    const path = `${this.logDir}/${date}.jsonl`
    const opened = this.ops.openAppend(path, FILE_MODE)
    if (typeof opened === 'string') {
      this.diag(`cannot open ${path}: ${opened}`)
      return false
    }
    this.handle = opened
    this.handleDate = date
    return true
  }

  /**
   * @param {number} ts
   * @param {string} type
   * @param {Field[]} fields
   */
  writeRaw(ts, type, fields) {
    if (!this.handle) return false
    try {
      if (!this.handle.write(format.line(ts, type, fields))) throw new Error('write failed')
      return true
    } catch (e) {
      this.diag(`write failed (${type}): ${e}`)
      return false
    }
  }

  /**
   * Write one event. A later UTC date rotates forward; an earlier one is
   * written into the open file, since rotating backward would replay state
   * with a past timestamp and rotate again without end.
   * @param {number} ts
   * @param {string} type
   * @param {Field[]} fields
   */
  write(ts, type, fields) {
    const date = format.dateString(ts)
    if (!this.handle || this.handleDate === null) {
      if (!this.openForDate(date)) {
        this.diag(`dropping event ${type}`)
        return false
      }
      return this.writeRaw(ts, type, fields)
    }
    if (date > this.handleDate) {
      this.writeRaw(ts, 'tracker', DAY_ROTATED)
      this.handle.close()
      this.handle = null
      if (!this.openForDate(date)) {
        this.diag(`dropping event ${type}`)
        return false
      }
      this.writeRaw(ts, 'tracker', DAY_ROTATED)
      if (this.onRotation) this.onRotation(this)
    }
    return this.writeRaw(ts, type, fields)
  }

  close() {
    this.handle?.close()
    this.handle = null
    this.diagHandle?.close()
    this.diagHandle = null
  }
}

module.exports = { Writer }
