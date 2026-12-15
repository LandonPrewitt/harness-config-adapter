<img src="assets/icon.svg" width="64" height="64" alt="">

# Harness Config Adapter

A sleek, cross-platform desktop app (macOS, Windows, Linux) for managing your global AI coding **skills** and **MCP server configurations** from one central directory (`~/.agents/` by default) and syncing them across all of your harnesses—Claude Code, OpenAI Codex CLI, Google Antigravity, Gemini CLI, OpenCode, Cursor, Windsurf, VS Code / GitHub Copilot, Zed, Cline, Roo Code, Goose, and more.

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

---

## Project Docs

- [VISION.md](VISION.md) — Project vision, supported harnesses catalog, and architectural decisions.
- [COLLAB.md](COLLAB.md) — Multi-agent design & implementation handoff hub.
