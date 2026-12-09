# hs-activity-tracker — Design

**Status:** Approved 2026-05-20
**Scope:** Capture first. A first small reporting tool now lives in-repo (see *Out of scope* and `docs/analysis.md`); the capture layer remains the focus.

## Purpose

Record macOS desktop and application activity to a local append-only event log so historical activity can be reviewed ("what was I doing on Tuesday afternoon?") and aggregated later ("how much time in app X this week?"). The capture layer is intentionally dumb: it produces a clean event stream and nothing else. Reporting will live in a separate project once there is real data to design against.

## Architecture

A single Hammerspoon 2 Spoon, loaded from the config's `init.js`:

- **Location:** `Spoons/ActivityTracker` in the Hammerspoon 2 config directory, a symlink to `ActivityTracker.spoon2/` in this repo so edits are live after a reload.
- **Components (internal):**
  - **Watchers** — thin wrappers around `hs.application.on("didActivate")`, an `hs.windowfilter`, and `hs.power.on`. Each translates OS callbacks into normalized event records and hands them to the writer.
  - **Idle detector** — an `hs.timer` ticking every 15s that reads the HID idle time and runs the idle-state machine (see *Idle handling* below), and a second timer for the liveness heartbeat every 5 minutes.
  - **Writer** — owns the open JSONL file handle. Formats events, writes each one unbuffered, rotates by UTC date.
- **Pure boundary:** formatting, denylist matching, the idle state machine, config validation, `ioreg` parsing and the writer's rotation logic live in `lib/` modules that use nothing from `hs.*` and are unit-tested with `node --test`. Only `init.js` touches Hammerspoon APIs.

**Idle time source:** Hammerspoon 2 has no `idleTime()`. Each sample runs `ioreg -c IOHIDSystem -d 1 -r` through `hs.task` and reads `HIDIdleTime`, nanoseconds since the last keyboard, mouse or trackpad input (the counter `idleTime()` read in Hammerspoon 1). A sample takes about 20 ms. Below, `idleTime()` means this value in seconds.

## Event schema

Each event is one JSON object on its own line. Common envelope:

```
{"ts": "2026-05-20T06:57:12.345Z", "type": "...", ...type-specific fields...}
```

All timestamps are **UTC**, ISO 8601 with `Z` suffix, millisecond precision. Raw data is not consumed by humans; rendering to local time is an analysis-stage concern.

| Type | Fields | When emitted |
|---|---|---|
| `app_focus` | `app`, `bundle_id`, `pid` | Frontmost application changes (different bundle ID becomes frontmost). |
| `window_focus` | `app`, `bundle_id`, `window_id`, `title` | A different window gains keyboard focus (within or across apps). Includes the current title for self-contained context. |
| `window_title` | `app`, `bundle_id`, `window_id`, `title` | The currently focused window's title text changes (browser tab switch, save indicator, terminal command change). |
| `idle_start` | `idle_started_at` (= `ts`) | User input ceased; `ts` is the precise timestamp of the last HID input (`now - idleTime()`). |
| `active_resumed` | `resumed_at` (= `ts`) | User input resumed after an idle period; `ts` is the precise timestamp of that input. |
| `heartbeat` | `idle_seconds`, `focused_app`, `focused_title` | Liveness signal every 5 minutes regardless of activity. `idle_seconds` is whole seconds, or `null` when the idle sample failed. |
| `system` | `event` ∈ {`screen_locked`, `screen_unlocked`, `will_sleep`, `did_wake`, `screen_on`, `screen_off`} | From `hs.power.on`. |
| `tracker` | `event` ∈ {`started`, `stopped`, `reloaded`, `day_rotated`} | Lifecycle bookends. See *File self-containment*. |

### Title denylist

`window_focus` and `window_title` events for apps on the denylist set `title` to `null` (do not omit; absent fields are ambiguous). Default denylist: the system password prompt (`com.apple.SecurityAgent`) and titles matching `"Private Browsing"` or `"Incognito"`. Tunable via config.

### Switch-event semantics

| Scenario | Events emitted, in order |
|---|---|
| App A → App B | `app_focus` (B), then `window_focus` (B's focused window) |
| Window switch within app A | `window_focus` |
| Title change in current window | `window_title` |
| App with no windows becomes frontmost | `app_focus` only |

`app_focus` and `window_focus`/`window_title` are independent observation streams; each event is self-contained (`window_focus`/`window_title` carry `app` and `bundle_id`) so analysis does not need to walk back to find context.

### Title debounce

Animated titles (CLI spinner glyphs, browser progress counters, save indicators) make the window filter's `windowTitleChanged` callback fire many times per second. To keep the event log readable, `window_title` is debounced per `window_id`: a change is emitted only if **no other observation** (emitted or suppressed) landed within `windowTitleDebounceSeconds` (default 2 s). Each observation extends the suppression, so a sustained sub-debounce stream stays silent indefinitely after its first frame; an isolated change followed by silence emits immediately. `window_focus` events seed the same observation timestamp so the post-focus animation burst is suppressed correctly. Setting `windowTitleDebounceSeconds: 0` disables suppression for users who want the raw stream.

Tradeoff: when a noisy stream eventually settles, the final stable title is part of the burst and is therefore suppressed — its value is lost until the next genuine change. That's the cost of leading-edge debounce; capturing the settled title would require a trailing-edge timer-flush variant that we judged not worth the added complexity.

## Idle handling

Polled by a single 15s timer.

**State variables:** `last_logged_idle_start` (timestamp or `nil`) and `last_idle_time`, the `idleTime()` of the previous sample.

**Constants:**
- `poll_interval = 15s`
- `idle_min_threshold = 15s` (avoid logging trivial sub-tick blips)

**Each tick:**
1. Compute `current_idle_start = now - idleTime()`. This is the precise timestamp of the last HID input.
2. If `last_logged_idle_start` is `nil`:
   - If `idleTime() >= idle_min_threshold`: emit `idle_start` with `ts = current_idle_start`. Set `last_logged_idle_start = current_idle_start`.
   - Else: do nothing.
3. If `last_logged_idle_start` is set:
   - If `idleTime() >= last_idle_time`: still in the same idle stretch. Do nothing; `last_logged_idle_start` keeps the value from when the period opened.
   - Else (idle time went down, so input happened since the last tick):
     - Emit `active_resumed` with `ts = current_idle_start`.
     - If `idleTime() >= idle_min_threshold` (user went idle again between ticks): emit a new `idle_start` with `ts = current_idle_start` and set `last_logged_idle_start = current_idle_start`.
     - Else: clear `last_logged_idle_start`.
4. Set `last_idle_time = idleTime()`.

**Why idle time and not the derived start:** HIDIdleTime goes down on input and on nothing else, but it does not advance in step with the wall clock. While the screen is locked it gains about 14 s per 15 s poll, so `current_idle_start` creeps forward about 1 s per tick; a sample handled late (the `ioreg` result is awaited) shifts it the same way. Comparing derived starts against a fixed tolerance would split one locked-screen idle period into hundreds of `active_resumed`/`idle_start` pairs a few seconds apart; comparing idle times does not.

**Limit:** input followed by a longer quiet stretch than the previous sample's idle time, all between two samples, is not seen. With 15 s polls and a period that opens at 15 s or more, that needs a sample whose timer fires late in awake time, such as after a main-thread stall or timer coalescing. Sleep does not cause it, because HIDIdleTime stops during sleep too. The input is lost and the period continues with its original start.

**Properties:**
- Both `idle_start.ts` and `active_resumed.ts` are precise (derived from `idleTime()`), not poll-quantized. Detection latency is at most one poll interval but stored timestamps are accurate.
- One pair of events per idle period regardless of how long it lasts.
- Analysis can apply any idle threshold post-hoc.

**Liveness heartbeat:** independent of the idle state machine. Every 5 minutes, emit `heartbeat` with the current `idle_seconds` and focused app/title. Distinguishes "tracker quiet because nothing happened" from "tracker dead".

## Storage

**Location:** `~/.local/share/hs-activity-tracker/`

```
events/
  2026-05-20.jsonl
  2026-05-19.jsonl
  ...
tracker.log    # diagnostic log (errors, rotation events) — not the event stream
```

**Permissions:** directory `0700`, files `0600`. Personal log.

**Rotation:** one file per UTC date. On every write, check if the date component of `now` differs from the open file's date; if so, close the old handle and open the new one. No race conditions because writes are serialized through the single writer.

**Write discipline:**
- `\n`-terminated JSON, no pretty printing.
- Write every event straight to the file: `HSFile` writes are unbuffered, so a crash loses nothing already written. No `fsync` per event; that would block the main thread for durability against power loss only.
- Append mode (`"a"`); safe across reloads.

**Retention:** none in v1. ~1–5 MB/day uncompressed; ~1–2 GB/year worst case. Compression of old files can be added later.

**Backup:** `~/.local/share/` is covered by the existing Borg backup of the home directory. No extra configuration.

## File self-containment

Every JSONL file is analyzable in isolation, without reading earlier files.

**File start:** the first lines of every file are, in order:

1. `tracker` with `event` ∈ {`started`, `reloaded`, `day_rotated`} — explains why the file started.
2. Replayed current state, using the normal event types:
   - `app_focus` for the current frontmost app
   - `window_focus` for the currently focused window (if any)
   - `idle_start` for an idle period already in progress: after a day rotation, the open period with its original start; at `started`, the first idle sample (taken right after the replay) opens it if the user is idle

The `tracker` event preceding the replayed state lines signals to consumers that what follows is state replay, not a real transition. Consumers that count transitions should suppress events immediately following a lifecycle marker, or dedup adjacent identical events.

**File end:** when the tracker stops or Hammerspoon reloads cleanly, the last line is `tracker` with `event ∈ {stopped, reloaded, day_rotated}`. A file lacking a closing lifecycle marker indicates an unclean shutdown (crash, kill, power loss).

## Configuration & lifecycle

**Config:** defaults in `lib/config.js`, overridden by the object passed to `start()`:

| Key | Default |
|---|---|
| `pollIntervalSeconds` | `15` |
| `heartbeatIntervalSeconds` | `300` |
| `idleMinThresholdSeconds` | `15` |
| `windowTitleDebounceSeconds` | `2` |
| `logDir` | `~/.local/share/hs-activity-tracker/events` |
| `diagnosticLog` | `~/.local/share/hs-activity-tracker/tracker.log` |
| `titleDenylistBundleIds` | `["com.apple.SecurityAgent"]` |
| `titleDenylistPatterns` | `["Private Browsing", "Incognito"]` (regular expressions) |

**Lifecycle:**

- Loaded from the Hammerspoon 2 config's `init.js`:
  ```
  hs.spoons.load("ActivityTracker").start()
  ```
- `start(overrides)` — validates the config, emits `tracker started` followed by state replay (creating the log directory `0700` and today's file `0600` on that first write), wires watchers, starts timers, and takes the first idle sample. Does nothing if already running.
- `stop(event)` — emits `tracker <event>` (`stopped` by default), tears down watchers and timers, closes the file. Does nothing if not running.
- `shutdown(reason)` — called by `hs.spoons` before the config is torn down; emits `tracker reloaded` on a reload and `tracker stopped` on quit.

**Error handling:**
- Watcher and timer callbacks catch exceptions and log them to the diagnostic log and the Hammerspoon console; Hammerspoon never sees an exception from this Spoon.
- If the event file cannot be opened, the error and the dropped event go to the diagnostic log, and the next event tries again.

## Testing

**Unit tests** (`node --test`, `./run test`) cover the `lib/` modules: event formatting, the idle state machine over synthetic `(now, idleTime)` samples, the title debounce, denylist matching, config validation, `ioreg` parsing, and the writer (permissions, rotation, replay ordering, open and write failures) against a temporary directory. `init.js` runs under a stub `hs` for the idle tick, open-failure messages, exceptions in timer bodies, and the `tracker reloaded`/`stopped` ending.

**Integration testing (manual):** with `tail -f` on the current JSONL file, switch apps and windows, change a window title, go idle and come back, lock and unlock the screen, and reload the config; each should produce the events in *Event schema*, and the reload should end with `tracker reloaded` followed by `tracker started` and the replay.

**CI:** none.

## Out of scope (v1)

- ~~Reporting, aggregation, or visualization~~ — partially revisited: `analysis/app_usage.py`
  (per-app active-use periods) now lives in-repo, documented in `docs/analysis.md`.
  Richer reporting/visualization remains out of scope for the capture layer.
- Browser tab URL capture beyond what window titles already expose
- Per-display tracking, mouse/keystroke counts, network/SSID, calendar correlation
- Compression or retention pruning
- Detection of deep terminal state (foreground process via PTY introspection) — relies on shell-set window titles instead
