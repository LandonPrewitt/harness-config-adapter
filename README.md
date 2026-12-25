<img src="assets/icon.svg" width="64" height="64" alt="">

# Harness Config Adapter

A sleek, cross-platform desktop app (macOS, Windows, Linux) for managing your global AI coding **skills**, **instructions**, **agents** (including an **Agent Builder**), **MCP server configurations**, and **plugins** from one central directory (`~/.agents/` by default) and syncing them across all of your harnesses—Claude Code, OpenAI Codex CLI, Google Antigravity, Gemini CLI, OpenCode, Cursor, Windsurf, VS Code / GitHub Copilot, Zed, Cline, Roo Code, Goose, and more.

---

## Install on Windows (Build Your Own `.exe`)

Prerequisites: [Node.js 20+](https://nodejs.org/) and [Git](https://git-scm.com/).

1. Clone the repo and package a Windows `.exe`:
   ```bash
   git clone https://github.com/LandonPrewitt/harness-config-adapter.git && cd harness-config-adapter && npm install && npm run package:win
   ```
   *(PowerShell 5.1 alternative:)*
   ```powershell
   git clone https://github.com/LandonPrewitt/harness-config-adapter.git; cd harness-config-adapter; npm.cmd install; npm.cmd run package:win
   ```
2. Open the generated `release/` folder:
   - **Installer:** Run `Harness Config Adapter Setup <version>.exe` to install with Desktop and Start Menu shortcuts.
   - **Portable:** Copy `Harness Config Adapter <version>.exe` anywhere you like and create a shortcut to it (right-click → **Create shortcut** or **Pin to Start / Taskbar**).

## Install on macOS (Build Your Own `.dmg`)

Prerequisites: [Node.js 20+](https://nodejs.org/) and [Git](https://git-scm.com/).

1. Clone the repo and package a macOS `.dmg`:
   ```bash
   git clone https://github.com/LandonPrewitt/harness-config-adapter.git && cd harness-config-adapter && npm install && npm run package:mac
   ```
2. Open the generated `release/` folder, mount `Harness Config Adapter-<version>.dmg`, and drag **Harness Config Adapter** into **Applications**.

---

## Quick Onboarding

### Starting from Scratch (No Existing Configs)
1. **Launch the app** — the quick 3-step setup wizard opens automatically.
2. **Confirm your central folder** — keep the recommended `~/.agents` default (or choose any custom directory, like a dotfiles folder).
3. **Pick your harnesses** — the app auto-detects installed harnesses on your machine; toggle on the ones you want to sync (you can add or toggle harnesses anytime).
4. **Add skills or MCPs** — create a local skill, shallow-clone an open-source skill repository and toggle individual skills on, or add an MCP server.
5. **Click `Preview & Sync`** — review grouped changes by configuration and target harness, expand any row for exact target paths, and apply with one click.

### Guided Tour

The first time setup finishes, an eight-step tour opens once. It points at the real controls for adding a skill, opening MCP servers, giving an agent its toolkit in Agent Builder, and previewing a sync, and moves on when you use them or choose **Next**. Moving through the tour never saves, creates, or syncs anything; a skill is only added if you choose **Create** yourself. The tour also never leaves an unsaved agent in Agent Builder on its own; it points at the next page and reminds you to save first.

Press Escape or choose **Minimize tour** to work on your own, then **Resume tour** to continue. Press F6 to move between the tour and the highlighted control.

Choose **Take the tour** on Overview, or in **Settings → Guided Tour**, to start it again. Profiles that finished setup before the tour existed do not get it automatically.

### Already Have Existing Harness Configs?
Your existing files are **never silently overwritten**:
1. Run the setup wizard and enable your detected harnesses.
2. Click **`Preview & Sync`**. Any skill or MCP entry that already exists locally in a harness is safely skipped and flagged as a conflict right inside **Preview & Sync** (you can filter directly to conflicts and resolve each item inline).
3. For each conflict, choose:
   - **Adopt into Central Folder** — moves your existing local skill into `~/.agents/` and links the harness back to it (easiest way to migrate!).
   - **Back up & Replace** — saves a timestamped copy in `~/.agents/.backups/` before linking to your central version.
   - **Keep Local** — leaves that harness's local copy untouched.

---

## Find central items

Overview opens as soon as settings and the harness scan are ready. Git repository status can finish loading in the background. Skill file lists and repository contents render when expanded.

Search Skills, Instructions, Agents, MCP Servers, or Plugins by name or ID within the current status filter. Search includes items beyond the first 24 in each folder and opens matching folders temporarily. Press Escape in the search box or choose **Clear** to restore your folders. Choose **Show more** to load another 24 items.

## Sync configuration across machines

Open **Portable Config** in the sidebar on each machine and connect the same configuration repository and branch. Use **Connect** to import into a new central directory, or choose a folder that already contains a clone.

The app checks for updates on startup, when you open **Portable Config**, and when you open **Preview & Sync**. A dot indicator on **Portable Config** in the sidebar shows whether your connected repository is in sync (green), out of sync (yellow), or failed a check (red) with a tooltip explaining the status, and a subtle indicator appears on **Preview & Sync** when Portable Config needs updating. Inside **Preview & Sync**, you can inspect Portable Config status, include an upload alongside harness changes (or upload on its own), pull updates inline to refresh the preview, or jump straight to **Portable Config** when changes need manual review or conflict resolution.

On the **Portable Config** page, the main button changes with the result:

- **Upload changes** saves the folder layout and source list, commits portable files, and pushes the current branch, including existing local commits when enable states are synced.
- **Get updates** applies incoming changes and restores missing sources, then proactively runs a background harness sync check. While it runs, **Preview & Sync** shows a running state; once finished, a pending-changes badge appears if local harnesses need updates, and clicking **Preview & Sync** (or **Preview harness changes**) opens directly to those cached results without running the check again.
- **Review changes** shows edits from both machines. Choose **Combine changes** to merge compatible edits and upload the result. For conflicts, keep one version or edit supported text files manually.
- **Check for updates** checks again when the configuration is already synced.

If either side changes while you review, check again before applying the new plan. Sync keeps a local Git backup under `refs/portable-backups/` before applying incoming changes. Complex rename conflicts may require Git.

**Sync enable states** is on by default and can be turned off in Portable Config options on each device. With it off, checks ignore enable-state differences. Downloads keep your local enable states, and uploads keep the repository's existing enable states. Unpublished local commits stay in a local Git backup; the upload contains the combined configuration changes without those commits' enable-state history.

## How It Works

- **Central Source of Truth (`~/.agents/` or custom path):**
  - `skills/` — locally authored skills and links to enabled skills from cloned repos.
  - `instructions/` — modular global instruction files synced across supported harnesses.
  - `agents/` — global agent definitions (including Agent Builder configs) synced across supported harnesses.
  - `plugins/` — locally authored plugins and links to enabled plugins from cloned plugin repos.
  - `.sources/` — shallow-cloned (`--depth 1`) open-source git repositories; click **Fetch & Pull** to update every linked harness automatically.
  - `.plugin-sources/` — shallow-cloned (`--depth 1`) plugin git repositories.
  - `.disabled/` — disabled skills, instructions, agents, and plugins kept out of active harness syncs (plus repo unlink state).
  - `asset-groups.json` stores folder names, nesting and asset assignments. Uploading includes existing local folders automatically. Cloning or pulling restores the folders. Older repositories without this file use local settings.
  - `mcps.json` — canonical MCP server registry translated safely into each harness's native config format (JSON, JSONC, TOML, YAML).
  - `.backups/` — automatic timestamped backups whenever you choose *Back up & Replace*.
- **Smart Cross-Platform Linking:**
  - **macOS & Linux:** standard OS symlinks.
  - **Windows:** directory junctions for folder-based skills (works out of the box with **no Admin and no Developer Mode**); true file symlinks with graceful fallback for loose standalone files.

---

## Development Setup

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Electron UI checks (each builds first and runs headless in the background by default; set `HCA_SHOW_TEST_WINDOW=1` to display windows): `npm run test:layout`, `npm run test:startup`, `npm run test:tour`, `npm run test:view-density`, `npm run test:compatibility`, `npm run test:agent-builder`. After building, run `npx electron tests/renderer/library.cjs` to check search and time opening 1,001 skills. See [`AGENTS.md`](AGENTS.md) for isolated parallel-worktree testing instructions.

> **Note (npm install scripts):** If your npm configuration blocks postinstall scripts for `electron`, run `npm install-scripts approve electron` before launching `npm run dev`.

### Building & Publishing

- **Build locally for Windows (creates installer & portable `.exe` in `release/`):**
  ```bash
  npm run package:win
  ```
- **Build locally for macOS (creates `.dmg` & `.zip` in `release/`):**
  ```bash
  npm run package:mac
  ```
- **Publish an auto-updating GitHub Release (via GitHub Actions):**
  1. Bump `"version"` in `package.json` (e.g. `0.2.0`) and commit.
  2. Tag and push:
     ```bash
     git tag v0.2.0
     git push origin v0.2.0
     ```
  3. The `.github/workflows/release.yml` workflow builds, tests, packages both Windows (`.exe` + `latest.yml`) and macOS (`.dmg` + `.zip` + `latest-mac.yml`) artifacts, and publishes the release automatically.
  4. Signed and notarized macOS auto-updates require configuring Apple Developer secrets (`CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`) in GitHub Actions.
