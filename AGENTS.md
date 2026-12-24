# Agent Guidelines

## Maintain the README

Make sure to maintain the README.

Whenever you make a change, evaluate `README.md` and update it if the change affects documented setup, usage, configuration, architecture, or behavior.

## Isolated Testing

Use isolated testing only when isolation matters for your change. Pure docs edits, `npm run typecheck`, `npm run build`, and Vitest unit tests (`npm test`) do not collide across worktrees and do not need extra isolation.

When running Electron tests or interactive app sessions across parallel Git worktrees, isolate every shared state vector below so simultaneous agents do not interfere with each other or with the developer's real machine configuration:

1. **Separate Git worktrees and `node_modules/`**
   - `.gitignore` ignores `node_modules/` with a trailing slash, so install dependencies with `npm ci` inside each worktree instead of symlinking `node_modules` (a symlink appears as an untracked file in `git status`).
   - Confirm Electron's binary is extracted before running Electron tests:
     ```bash
     node -e "require('node:fs').accessSync(require('electron'))"
     ```

2. **Unit and core tests (`npm test`, `npm run typecheck`, `npm run build`)**
   - Vitest (`vitest.config.ts`) runs in Node and isolates filesystem and settings state with per-test `fs.mkdtemp(path.join(os.tmpdir(), ...))` directories and mocked Electron `app.getPath('userData')`, so parallel runs across worktrees do not collide.

3. **Electron UI and renderer tests**
   - **Headless background execution (default):** All Electron UI and renderer tests enable `HCA_HEADLESS=1` by default via `tests/renderer/headless.cjs` so the app uses offscreen rendering (`offscreen: true`, `show: false`, no `win.show()` / `win.showInactive()`, and `app.dock?.hide()` on macOS) and never pops up windows or steals focus. To watch a test visually while debugging, pass `HCA_SHOW_TEST_WINDOW=1` (for example `HCA_SHOW_TEST_WINDOW=1 npm run test:tour`, or `$env:HCA_SHOW_TEST_WINDOW='1'; npm.cmd run test:tour` in PowerShell).
   - Build first (`npm run build`), then run the packaged scripts (`npm run test:layout`, `npm run test:startup`, `npm run test:tour`, `npm run test:view-density`, `npm run test:compatibility`, `npm run test:agent-builder`) or direct Electron scripts (`npx electron tests/renderer/folder-expansion.cjs`, `npx electron tests/renderer/portable-checkout.cjs`, `npx electron tests/renderer/discovered-deletion.cjs`, `npx electron tests/renderer/delete-confirmation.cjs`, `npx electron tests/renderer/library.cjs`).
   - Run the startup check with `npm run test:startup` or, after building, `node tests/renderer/startup.cjs` so the parent process can clean up the isolated profile after Electron exits.
   - `npm run test:tour` relaunches the app with a fresh temporary profile per scenario and sends mouse and keyboard input to its offscreen window in the background (if you pass `HCA_SHOW_TEST_WINDOW=1`, leave the windows alone while it runs). Set `HCA_TOUR_SCREENSHOTS` to a folder outside the repository to save an image of every step.
   - **First launch:** A profile with `onboardingTour: 'pending'`, or one that finishes the setup wizard, opens the guided tour. Seed `onboardingCompleted: true` without that key to start on Overview.
   - **Main-process Electron tests:** Create a temporary directory with `fs.mkdtempSync(path.join(os.tmpdir(), '...'))`, point `HOME`, `USERPROFILE`, `APPDATA`, and `XDG_CONFIG_HOME` at it, call `app.setPath('userData', tempDir)`, unset `ELECTRON_RENDERER_URL`, seed `adapter-settings.json` inside `userData` with a temporary `centralRoot`, and use local bare Git repositories (`git init --bare`) for Portable Config sync tests. Electron holds files in its profile until it exits on Windows, so remove the temporary directory from a parent process: `tests/renderer/isolated-home.cjs` creates the directory, enables headless mode (`HCA_HEADLESS=1`), runs the test in a child, and cleans up afterwards. Any new test that does not use `isolated-home.cjs` must call `enableHeadless()` and `headlessEnv(...)` from `tests/renderer/headless.cjs` before loading `out/main/index.js` or spawning child Electron processes, and assert `assertNoVisibleWindows(BrowserWindow)`.
   - **Renderer-only preload tests** (`tests/renderer/library.cjs`, `tests/renderer/layout.cjs`, `tests/renderer/folder-expansion.cjs`): Use non-persistent, in-memory `BrowserWindow` `webPreferences.partition` names (without a `persist:` prefix) so no shared browser storage is written to disk, keep `show: false`, avoid `win.show()` / `win.showInactive()` unless `showTestWindow()` is true, and call `hideDockIfHeadless(app)` and `assertNoVisibleWindows(BrowserWindow)` from `tests/renderer/headless.cjs`.

4. **Interactive `npm run dev` / `npm run preview` across parallel worktrees**
   - Never run against the developer's real `HOME` / `~/.agents/` or default Electron `userData`.
   - Launch inside a fresh temporary directory with isolated `HOME`, `XDG_CONFIG_HOME`, and Electron user data:
     ```bash
     SANDBOX=$(mktemp -d)
     HOME="$SANDBOX" XDG_CONFIG_HOME="$SANDBOX/.config" npm run dev -- -- --user-data-dir="$SANDBOX/userData"
     ```
     You can also pass Electron flags via `ELECTRON_CLI_ARGS='["--user-data-dir=..."]'` (works for both `npm run dev` and `npm run preview`).
   - `electron.vite.config.ts` does not set `strictPort: true`, so Vite automatically picks the next free port starting at `5173` and passes it to Electron via `ELECTRON_RENDERER_URL`. If passing `--remoteDebuggingPort` or `--inspect`, choose a unique port per instance.
   - Remove `$SANDBOX` when finished.

### Keep Isolated-Testing Instructions Updated

Whenever a change alters how the project is built, configured, run, or tested in isolation, maintain these isolated-testing instructions in `AGENTS.md` so they stay accurate. Link out to a dedicated `TESTING.md` only if this section grows large.
