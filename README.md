# hs-activity-tracker

A [Hammerspoon 2](https://github.com/Hammerspoon/Hammerspoon2) Spoon that records macOS desktop and application activity to a local JSONL event log for personal history and analysis.

Capture only. Reporting and aggregation are intentionally out of scope; `analysis/` holds a few stdlib scripts over the log.

See [docs/design.md](docs/design.md) for the design and event schema.

## Install

Hammerspoon 2 loads Spoons from `Spoons/` in its config directory. Link the Spoon there under its name:

```sh
ln -s "$(pwd)/ActivityTracker.spoon2" ~/.config/Hammerspoon2/Spoons/ActivityTracker
```

Then add to the config's `init.js`:

```js
hs.spoons.load("ActivityTracker").start()
```

Reload the config. Events stream to `~/.local/share/hs-activity-tracker/events/<YYYY-MM-DD>.jsonl`; tracker diagnostics (errors, drops) go to `~/.local/share/hs-activity-tracker/tracker.log`.

Hammerspoon 2 needs Accessibility permission for window events.

## Configuration

Defaults are in `ActivityTracker.spoon2/lib/config.js`. Pass overrides to `start()`; keys you don't set keep their defaults, and list values replace the default list:

```js
hs.spoons.load("ActivityTracker").start({
  pollIntervalSeconds: 30,
  titleDenylistPatterns: ["Private Browsing", "Incognito", "Banking"],
})
```

Denylist patterns are JavaScript regular-expression sources.

## Development

```sh
./run setup   # npm install; link hammerspoon.d.ts from the installed app
./run test    # node --test unit tests, then the analysis checks
./run check   # type-check with tsc against hammerspoon.d.ts
./run help    # list commands
```

The Spoon is plain JavaScript with `// @ts-check`; there is no build step. Unit tests cover the pure modules in `ActivityTracker.spoon2/lib/`, and `init.js`, the only file using `hs.*`, under a stub `hs`. What the stub cannot show is verified by running through the scenarios in [docs/design.md](docs/design.md) (see *Testing*).
