# harness-config-adapter — Project Vision & Ambitions

> A living document for capturing, organizing, and refining the goals, ideas, and design direction for `harness-config-adapter`.

---

## Problem & Motivation

Modern AI coding harnesses each store their customizations—**skills, MCP configurations, plugins, and other resources**—in their own distinct, harness-specific locations.

- Keeping multiple harnesses in sync currently requires copying and pasting files across different directories.
- When an open-source skill or tool receives upstream updates, users have to manually re-copy or update it in every harness they use.
- There is no simple, unified way to manage all harness extensions from a single source of truth.

## Core Vision & Goals

- **Single Source of Truth (with Smart Default):** Manage skills, MCPs, plugins, and related resources from one centralized global directory—defaulting to `~/.agents/*` (which many harnesses already read natively) with zero setup required, while optionally allowing users to configure a custom central directory if they prefer.
- **Configure Once, Use Everywhere:** Add, edit, or update an asset in the central location and automatically make it available to every configured harness on the machine via system links (symlinks) or equivalent adapters.
- **Effortless Upstream Updates:** Clone open-source skills/repos into the central location once; when upstream changes land, a single `fetch`/`pull` updates every linked harness automatically.
- **Focused, Sleek & Thoughtful UX:** Functionality and reliability are the foundation, paired with a clean, modern, professional, and intuitive desktop UI—never clunky, disorganized, or awkward to use.
- **Frictionless Onboarding:** Make getting started effortless for everyone—whether starting from scratch with zero configs or arriving with pre-existing configurations across multiple harnesses—backed by clear, simple onboarding steps in the documentation (README and/or a dedicated guide) and a straightforward first-run experience.
- **Cross-Platform:** Work across macOS, Windows, and Linux.

## Scope & Supported Harnesses

### Configuration Scope
- **Global (User-Level) Only (v1):** Manages user-level configurations from a single central location—defaulting to `~/.agents/*`, with an optional setting to choose a custom central directory—across all configured harnesses on the machine.
- _Future idea:_ Per-project / workspace-level configuration syncing may be revisited in a later iteration, but is out of scope for now.

### Target Harnesses

Built-in adapter registry targeting the most popular AI coding harnesses across CLIs, agentic IDEs, editor extensions, and desktop clients (plus support for user-defined custom harnesses):

#### CLI & Terminal Agents
| Harness | Global Skills Path(s) | Global MCP Config & Format |
| :--- | :--- | :--- |
| **Claude Code** (Anthropic) | `~/.claude/skills/` | `~/.claude.json` (`mcpServers`, JSON) |
| **Codex CLI** (OpenAI) | `~/.codex/skills/`, `~/.agents/skills/` | `~/.codex/config.toml` (`[mcp_servers]`, TOML) |
| **Google Antigravity** | `~/.gemini/antigravity/`, `~/.agents/skills/` | Antigravity MCP JSON config |
| **Gemini CLI** (Google) | `~/.gemini/skills/`, `~/.agents/skills/` | `~/.gemini/settings.json` (`mcpServers`, JSON) |
| **OpenCode** | `~/.config/opencode/skills/`, `~/.agents/skills/` | `~/.config/opencode/opencode.json` (`mcp`, JSON) |
| **Pi** | `~/.pi/agent/skills/`, `~/.agents/skills/` | Pi config / extensions |
| **Goose** (Block) | `~/.config/goose/`, `~/.agents/skills/` | `~/.config/goose/config.yaml` (`extensions`, YAML) |
| **Amp** (Sourcegraph) | `~/.agents/skills/` | Amp config / CLI |
| **Augment Code (Auggie)** | `~/.augment/` | `~/.augment/settings.json` (JSON) |
| **Amazon Q Developer / CLI** | `~/.aws/amazonq/` | `~/.aws/amazonq/mcp.json` (`mcpServers`, JSON) |
| **Factory Droid** | `~/.factory/skills/` | `~/.factory/` |

#### Agentic IDEs & Editors
| Harness | Global Skills Path(s) | Global MCP Config & Format |
| :--- | :--- | :--- |
| **Cursor** | `~/.cursor/skills/`, `~/.agents/skills/` | `~/.cursor/mcp.json` (`mcpServers`, JSON) |
| **Windsurf** | `~/.codeium/windsurf/skills/` | `~/.codeium/windsurf/mcp_config.json` (`mcpServers`, JSON) |
| **VS Code / GitHub Copilot** | `~/.copilot/skills/`, `~/.agents/skills/` | OS-specific `Code/User/mcp.json` (`servers`, JSON) |
| **Zed** | `~/.agents/skills/` | `~/.config/zed/settings.json` (`context_servers`, JSON) |
| **Kiro** (AWS) | `~/.kiro/` | `~/.kiro/settings/mcp.json` (JSON) |
| **Trae** | `~/.trae/skills/` | Trae MCP JSON config |

#### Editor Extensions & Desktop Clients
| Harness | Global Skills Path(s) | Global MCP Config & Format |
| :--- | :--- | :--- |
| **Cline** | `~/.cline/skills/` | OS-specific `cline_mcp_settings.json` (`mcpServers`, JSON) |
| **Roo Code** | `~/.roo/skills/` | OS-specific `rooveterinaryinc.roo-cline/.../mcp_settings.json` (`mcpServers`, JSON) |
| **Kilo Code / Kilo CLI** | `~/.config/kilo/` | `~/.config/kilo/kilo.jsonc` (JSONC) |
| **Continue** | `~/.continue/` | `~/.continue/mcpServers/` (JSON/YAML) |
| **Claude Desktop** | _(Extensions / MCP-focused)_ | OS-specific `Claude/claude_desktop_config.json` (`mcpServers`, JSON) |

_(Note: Exact OS-specific paths—e.g., `%APPDATA%` on Windows, `~/Library/Application Support` on macOS, `~/.config` on Linux—will be resolved per platform by each harness adapter, and users can also define custom harnesses for any tool not listed above.)_

### Managed Asset Types
- **Primary focus:**
  - Skills
  - MCP configurations
  - Global Instruction Files (modular, compartmentalized instruction files compiled/synced across all harnesses)
  - Agents (centralized custom/subagent `.md` definitions)
- **Also in scope:**
  - Plugins
  - Other harness resources and connections

## Key Capabilities & Features

- **Centralized Asset Management (Configurable Root):** View, create, and organize skills, MCPs, and plugins in one central local directory (`~/.agents/*` by default, with an optional setting to pick a different directory if desired).
- **Author Locally:** Create/write new skills directly within the central directory.
- **Import from Open-Source Repositories:**
  - Shallow-clone (`--depth 1`) open-source repositories into a managed internal folder (e.g., `~/.agents/.sources/<repo>`).
  - Browse the cloned repository in the app and selectively toggle/enable either the whole repo or specific skills/files to be linked into `~/.agents/skills/` and propagated to configured harnesses.
- **Git Sync for Cloned Assets:** Fetch and pull updates on cloned repositories in `.sources/` from the app so all enabled/linked skills stay current across every harness automatically.
- **One-Click Symlink Propagation:** Click a button to automatically create symlinks from the central directory to the appropriate target locations for all harnesses configured on the user's machine.
- **Unified MCP & Plugin Propagation:** Define MCPs once in a canonical central registry (e.g., `~/.agents/mcps.json`) and use per-harness adapters to translate and safely merge them into each harness's native config format (JSON, TOML, etc.) without disturbing unrelated settings. Apply the same centralized workflow to plugins where applicable.
- **Harness Auto-Detection, Visibility & Lifecycle Management:**
  - **First-Run Auto-Detection (and Re-Scan Anytime):** Automatically detect which harnesses already exist on the user's machine during onboarding/setup (and allow re-scanning at any time).
  - **Clear Active Sync Status:** Prominently show in the UI (e.g., dashboard/sidebar and Settings) which harnesses are detected, which are actively being synced, and their sync status.
  - **Add New Harnesses Anytime:** Easily enable a newly installed harness later—or add a custom harness—and immediately sync all existing central skills, MCPs, and plugins to it.
  - **Per-Harness Sync Toggles:** Enable or disable syncing for any individual harness at any time.
- **Universal Enable / Disable Toggles:** Toggle any managed configuration (skills, MCPs, instruction files, plugins) on or off across every harness—using a central `.disabled/<type>/` store for file/folder assets (so `.agents`-native harnesses stop loading them immediately and managed harness symlinks are cleanly removed on sync) and the `enabled` flag for MCPs.
- **Modular Global Instruction Files:** Maintain compartmentalized instruction files (e.g., `~/.agents/instructions/*.md`) in isolation, toggle individual files on/off, and automatically compile/sync all enabled instructions into each enabled harness's global instruction file (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, etc.) via a safe managed block without overwriting unrelated personal notes.
- **Safe Conflict Handling & Optional Migration:** During sync, link everything without conflicts immediately, never silently overwrite existing non-managed files/configs, and flag conflicts with one-click options to **Back up & Replace** (into `~/.agents/.backups/`), **Adopt into `~/.agents`** (migrate an existing skill/config into the central store and link it back), or **Ignore / Keep Local**.
- **Simple Onboarding (Docs & First-Run):** Provide dead-simple onboarding instructions (in the README and/or a dedicated getting-started doc) plus a smooth first-run flow that works equally well for brand-new users (no existing configs) and power users with pre-existing harness setups they want to detect and optionally adopt.

## Architecture & Design Ideas

- **Desktop App (Electron):** Initial baseline choice for cross-platform compatibility (macOS, Windows, Linux) with a clean, modern, sleek UI.
- **UI & UX Principles:** Keep the interface intentional, well-organized, and professional—clear hierarchy, effortless common actions (clone, toggle, sync, resolve conflicts), and crisp visual feedback so it feels like a polished everyday developer tool rather than a clunky utility.
- **Central Canonical Directory (Configurable):** Defaults to `~/.agents/*` out of the box (taking advantage of the emerging `.agents` convention with no required setup), while allowing users to point the app at a custom central directory (e.g., a dotfiles folder) if they prefer—automatically linking all harnesses (including `.agents`-native ones if moved) from that chosen root.
- **Managed `.sources/` Store for Git Repos:** Clone open-source repos (shallow `--depth 1`) into `~/.agents/.sources/<repo>`, then selectively link enabled skills/files into `~/.agents/skills/` and out to harness locations. Keeps standard `git fetch`/`git pull` reliable across any git host (including private SSH repos) and lets users toggle individual skills on/off without re-cloning.
- **Symlink-First Distribution (Skills / Folder Assets):** Prefer OS links from harness-specific paths to the central store so edits and `git pull` updates propagate instantaneously without file duplication:
  - **macOS / Linux:** Standard symlinks for both folders and files.
  - **Windows:** Directory junctions for folders (works out of the box with no Admin or Developer Mode); for standalone files, attempt a true file symlink first and fall back gracefully (hard link or synced copy + a non-blocking tip to enable Windows Developer Mode) if blocked by permissions.
- **Canonical Registry + Per-Harness Adapters (MCPs):** Store MCP server definitions in a single canonical file inside `~/.agents/` and implement lightweight per-harness adapters that translate schemas (e.g., Claude JSON, Codex TOML, OpenCode JSON, Antigravity JSON) and safely merge managed entries into each harness's config file without clobbering unrelated settings.
- **Non-Destructive Conflict Resolution:** Skip conflicting existing files/configs during sync and surface them in the UI with explicit user choices (back up & replace, adopt/migrate into `~/.agents`, or keep local).

## Non-Goals & Constraints

- **No per-project syncing (for now):** Focus strictly on global user-level configurations; per-project workspace syncing is deferred to future ideation.
- **No unnecessary bloat or gimmickry:** Keep the app focused and lightweight—invest in a clean, sleek, well-organized interface without over-complicating the feature set.
- **No copy-paste syncing:** Avoid duplicating files across harnesses when symlinks (or structured syncing) can keep a single source of truth.

## Open Questions

- _(None currently — add new questions as the design evolves.)_

## Decisions Log

| Date | Decision | Rationale |
| :--- | :--- | :--- |
| 2026-12-14 | Target a cross-platform desktop GUI app, starting with Electron as the baseline | Works across macOS, Windows, and Linux; enables a clean, sleek, professional UI backed by solid core functionality |
| 2026-12-14 | Use a centralized directory (likely `<source>/.agents/*`) with symlink-based propagation | Aligns with the common `.agents` convention and allows edits / `git pull` updates to propagate automatically to all harnesses |
| 2026-12-14 | Focus strictly on **global (user-level)** configurations for v1 (`~/.agents/*`) | Keeps the app simple and avoids project git-repo complexity; per-project support can be explored as a future iteration |
| 2026-12-14 | Manage MCPs via a **canonical central file + per-harness adapters** | Harnesses use different MCP schemas/formats (JSON, TOML) and embed MCPs inside shared settings files; adapters translate and safely merge without overwriting unrelated settings |
| 2026-12-14 | Shallow-clone git repos into `~/.agents/.sources/` and selectively toggle/link individual skills | Keeps `git fetch`/`git pull` simple and host-agnostic (including private SSH repos) while letting users enable/disable specific skills from monorepos without re-cloning |
| 2026-12-14 | Use **smart automatic OS linking** (symlinks on macOS/Linux; directory junctions for folders + symlink-with-fallback for standalone files on Windows) | Works out of the box on Windows for folder-based skills with no Admin or Developer Mode, while still using true symlinks whenever available |
| 2026-12-14 | **Non-blocking conflict handling** (skip & flag with one-click Back up & Replace, Adopt into `~/.agents`, or Keep Local) | Never silently overwrites existing user configs and gives an optional, frictionless way to migrate existing harness assets into the central store |
| 2026-12-14 | Prioritize **simple, approachable onboarding** in docs and first-run UX | Ensures anyone—whether starting with zero configs or pre-existing harness setups—can adopt the tool quickly without confusion |
| 2026-12-14 | Default central store to `~/.agents/*`, with an **optional user-configurable custom path** | Works zero-config for most users while giving flexibility (e.g., for custom dotfiles folders or alternate drives) to those who want it |
| 2026-12-14 | Broad **built-in harness registry (~20+ popular CLIs, IDEs, extensions)** + auto-detection, active sync visibility, add-anytime, and per-harness toggles | Covers most real-world developer workflows out of the box and adapts seamlessly as users try, add, or pause harnesses over time |
| 2026-12-14 | Support **universal enable/disable toggles** (`.disabled/<type>/` for file/folder assets, `enabled` flag for MCPs) | Works universally across all harnesses (including `.agents`-native ones) without relying on non-standard frontmatter properties |
| 2026-12-14 | Support **modular global instruction files** (`~/.agents/instructions/*.md`) compiled into managed blocks per harness | Lets users organize and toggle isolated instruction files while working across harnesses that only read a single global file (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, etc.) |
| 2026-12-14 | **Auto-sync immediately on toggle** (debounced, serialized latest-wins queue + live `Syncing...` / `Synced` status indicator) | Matches user expectations of a toggle switch while staying non-destructive (conflicts still skipped & flagged); manual `Preview & Sync` and an opt-out setting remain available |

## Raw Notes & Brainstorm Inbox

- _(All notes so far have been organized into the sections above.)_
