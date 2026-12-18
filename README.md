<img src="assets/icon.svg" width="64" height="64" alt="">

# Harness Config Adapter

A sleek, cross-platform desktop app (macOS, Windows, Linux) for managing your global AI coding **skills** and **MCP server configurations** from one central directory (`~/.agents/` by default) and syncing them across all of your harnesses—Claude Code, OpenAI Codex CLI, Google Antigravity, Gemini CLI, OpenCode, Cursor, Windsurf, VS Code / GitHub Copilot, Zed, Cline, Roo Code, Goose, and more.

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
5. **Click `Preview & Sync`** — review the exact links/changes and apply with one click.

### Already Have Existing Harness Configs?
Your existing files are **never silently overwritten**:
1. Run the setup wizard and enable your detected harnesses.
2. Click **`Preview & Sync`**. Any skill or MCP entry that already exists locally in a harness is safely skipped and flagged under **Conflicts**.
3. For each conflict, choose:
   - **Adopt into Central Folder** — moves your existing local skill into `~/.agents/` and links the harness back to it (easiest way to migrate!).
   - **Back up & Replace** — saves a timestamped copy in `~/.agents/.backups/` before linking to your central version.
   - **Keep Local** — leaves that harness's local copy untouched.

---

## How It Works

- **Central Source of Truth (`~/.agents/` or custom path):**
  - `skills/` — locally authored skills and links to enabled skills from cloned repos.
  - `.sources/` — shallow-cloned (`--depth 1`) open-source git repositories; click **Fetch & Pull** to update every linked harness automatically.
  - `asset-groups.json` stores folder names, nesting and asset assignments. For existing folders, sync the sources manifest once, then commit and push this file with your config. Cloning or pulling restores the folders. Older repositories without this file use local settings.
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

---

## Project Docs

- [VISION.md](VISION.md) — Project vision, supported harnesses catalog, and architectural decisions.
- [COLLAB.md](COLLAB.md) — Multi-agent design & implementation handoff hub.
