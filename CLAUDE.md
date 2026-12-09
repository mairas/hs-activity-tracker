# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `./run setup` — `npm install` and link `hammerspoon.d.ts` from the installed Hammerspoon 2 app (needed by `./run check`).
- `./run test` — `node --test` over `test/`, then `python3 analysis/test_app_usage.py`.
- `node --test test/idle.test.js` — run one test file.
- `./run check` — `tsc` type check of the Spoon and the tests against `hammerspoon.d.ts`.

There is no CI; correctness rests on the tests, the type check and the manual scenarios in `docs/design.md`.

- `python3 analysis/app_usage.py <App> --since YYYY-MM-DD` — per-app active-use periods from the event log. Add `--title-contains <substr>` to isolate one document (e.g. a KiCad project) by window title. Omit the app and pass `--title-matches <regex>` (optionally `--title-excludes <regex>`) to count a project across every app, with a per-app breakdown. Stdlib only; methodology and data gotchas in `docs/analysis.md`.
- `python3 analysis/test_app_usage.py` — scenario checks for the `app_usage.py` interval logic (stdlib asserts, no pytest).

## Architecture

This is a Hammerspoon 2 Spoon in plain JavaScript (`// @ts-check`, no build step). The only file that touches `hs.*` is `ActivityTracker.spoon2/init.js`. Everything under `ActivityTracker.spoon2/lib/` is pure and unit-tested with `node --test`, which has no `hs.*`; `test/init.test.js` runs `init.js` under a stub `hs` whose file API writes through Node's `fs`. Put testable logic (state machines, formatters, matchers) in `lib/` and keep `init.js` as the glue that wires watchers and timers to writer calls.

- `init.js` exports one `ActivityTracker` instance: `start(overrides)`, `stop(event)`, and `shutdown(reason)`, which `hs.spoons` calls before a reload (`tracker reloaded`) or quit (`tracker stopped`). It wires `hs.application.on('didActivate')`, an `hs.windowfilter` (`windowFocused`, `windowTitleChanged`) and `hs.power.on`, runs the idle and heartbeat timers, and replays state. Watcher and timer callbacks go through `guard`, which sends exceptions and promise rejections to the diagnostic log and the console.
- Idle time comes from `ioreg -c IOHIDSystem` (`HIDIdleTime`), run through `hs.task` on each poll, because Hammerspoon 2 has no `hs.host.idleTime()`. `lib/ioreg.js` parses it.
- `lib/writer.js` owns the open event file: lazy open, UTC daily rotation (bracketing `tracker day_rotated` markers, then `onRotation` so `init.js` can replay state), `0700`/`0600` permissions, and the diagnostic log. File access goes through an injected `FileOps`; `init.js` passes `hs.fs`, the tests pass Node's `fs`.
- `lib/format.js` — `line(ts, type, fields)` takes ordered `[key, value]` pairs so field order is stable; floats keep 14 significant digits, as the Lua tracker wrote them.
- `lib/idle.js` — `step(state, now, idleTime, config)` returns `[state, events]`; `idle_start` and `active_resumed` timestamps are `now - idleTime`, not poll-quantized. An open idle period ends only when the sampled idle time goes down, so a slow HID counter or a late sample cannot split it.
- `lib/title-debounce.js` — leading-edge per-window debounce for `window_title`. Every observation extends the suppression, so an animated title stays silent after its first frame; `window_focus` seeds it via `mark`.
- `lib/denylist.js` — title scrubbing by bundle ID and regular expression. `lib/config.js` — defaults, merge and validation.

`docs/design.md` is the authoritative spec for the event schema, switch-event ordering, idle state machine, file self-containment rules, and out-of-scope items. Treat it as the source of truth when behavior is ambiguous; update it when behavior changes.

### Event schema invariants worth preserving

- One JSON object per line, UTF-8, `\n`-terminated, no pretty printing. Each event is written unbuffered as it happens (crash safety > throughput); no per-event `fsync`.
- All timestamps are UTC ISO-8601 with `Z` and millisecond precision. Local-time rendering is an analysis-stage concern.
- Denylisted titles are set to `null`, never omitted — absent fields would be ambiguous.
- Every JSONL file must be analyzable in isolation: it opens with a `tracker` lifecycle line followed by state replay (`app_focus`, `window_focus`, `idle_start` if applicable), and ideally closes with a matching `tracker stopped`/`reloaded`/`day_rotated`.

## Configuration

Defaults are `DEFAULTS` in `lib/config.js`. Overrides are passed to `start(overrides)` from the Hammerspoon config; `merge` is shallow, so a list such as `titleDenylistPatterns` replaces the default list. `validate` runs in `start()`, and an invalid config logs the problems and starts nothing. (Hammerspoon 2 gives a Spoon no documented way to find its own directory, so there is no `config.local` file.)

## Conventions

- Tests live in `test/`, named `<module>.test.js`, and `require` the modules from `ActivityTracker.spoon2/` (`init.test.js` for `init.js`). `tsconfig.test.json` includes `hammerspoon.d.ts` with `skipLibCheck`, because it and `@types/node` both declare `console`.
- The `./run` script is the convention used across hatlabs/mairas repos: bash dispatcher, `#@ Description` / `#@ Category:` docstrings, awk-based help auto-generation. Match this style when adding commands.
