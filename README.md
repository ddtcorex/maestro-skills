# Maestro Skills (`maestro-skills`)

A unified skills library for AI coding agents, packaged as a universal plugin for **DeepSeek Harness (DSH)**, **Claude Code**, **Codex CLI**, **Antigravity CLI**, **OpenCode**, and **GitHub Copilot**:

- **Domain skills**: **Govard** development-environment orchestration and its supported web frameworks (**Magento 2**, Laravel, Symfony, WordPress, generic PHP): architecture, linting, performance auditing, security scanning, code review, Hyvä/Luma frontend, backend APIs, plus `php-dev-core`, `ts-dev-core`, `go-dev-core`, `rust-dev-core` and `diagram-studio`.
Every skill follows the open [Agent Skills standard](https://agentskills.io) (a `SKILL.md` file with `name`/`description` frontmatter), which all major AI Agent tools understand.

> **Works best with [Govard](https://github.com/ddtcorex/govard).** Most command examples in the domain skills assume a Govard-managed dev environment (`govard sh -c "..."`, `govard tool magerun ...`). Without it, you'll need to adapt them to your own container/CLI setup. One-line install: `curl -fsSL https://raw.githubusercontent.com/ddtcorex/govard/master/install.sh | bash`.

---

## 📂 Directory Structure

Every skill lives under `plugins/<area>/skills/<name>/SKILL.md`, one plugin per area, so you enable only the areas a project needs:

| Area plugin | Skills |
|---|---|
| `maestro-govard` | govard-toolbox, govard-magento, govard-laravel, govard-symfony, govard-wordpress, review-in-worktree |
| `maestro-magento2` | magento2-dev-core, magento2-backend-dev, magento2-frontend-dev, magento2-hyva-dev, magento2-linter, magento2-code-review, magento2-performance-audit, magento2-security-scan |
| `maestro-dev-standards` | php-dev-core, ts-dev-core, go-dev-core, rust-dev-core |
| `maestro-design` | maestro-design, maestro-design-system, maestro-product-ui, maestro-design-review, maestro-design-artifacts, diagram-studio |
| `maestro-process` | maestro-brainstorming, maestro-plan, maestro-execute, maestro-tdd, maestro-verify-loop, maestro-project-verifier, maestro-skill-improve |
| `maestro-craft` | prior-art-search, source-to-skill, principles-from-own-writing, decision-models |
| `maestro-lean` | lean-review |
| `maestro-guard` | guard-setup |

How the process skills work together, what starts each one and where you are asked: [plugins/maestro-process/README.md](plugins/maestro-process/README.md).

`maestro-process`, `maestro-lean` and `maestro-guard` are the areas with hooks. `maestro-process` runs `hooks/session-start` on `SessionStart` (`startup`, `clear`, `compact`), which injects `hooks/bootstrap.md` (about 1400 characters) that names the seven skills and when each applies. `maestro-lean` runs `hooks/session-start` on `SessionStart` (`startup`, `resume`, `clear`, `compact`) and `hooks/subagent-start` in every subagent: the session gets `rules.md` (about 2900 characters) and then a codebase map built from `git ls-files` (at most 2000 characters, dropped when `node` is missing or the directory is not a git work tree), and the subagent gets the rules only. On OpenCode the same rules and map arrive from the plugin's session `context` hook as one system part per request, and only when the `maestro-lean` area is loaded. Claude Code and OpenCode add that text to the session context; DSH does not run plugin hooks, so on DSH the rules arrive only when the host links `rules.md` into the user-global instruction chain at `~/.agents/AGENTS.md`. `maestro-lean` and `maestro-process` each also ship `rules/AGENTS.md` for Antigravity, a byte-for-byte copy of `rules.md` and `hooks/bootstrap.md` that a test keeps in step.

`maestro-guard` carries the shared tool guard policy and engine, compiled to committed ESM under `plugins/maestro-guard/dist/`. It runs a Claude Code `PreToolUse` hook for every guarded tool, an OpenCode `permission.hook('evaluate')` for shell calls, a Codex `PreToolUse` hook for shell commands and `apply_patch` (trust it in `/hooks`; see guard-setup for its limits), an Antigravity `PreToolUse` hook in a root `hooks.json` for `run_command`, `read_file`, `write_file` and `edit_file` (`ask` becomes `force_ask`; see guard-setup for its limits), and serves the DSH row, its tools and a `maestro-guard` CLI (`show`, `check`, `verify`, `blacklist`) from the npm package. A project's `.maestro/guard.json` `verify` steps gate pushes through the `push-unverified` rule and feed the verification loop when `loop.json` has no `checks`. The DSH row also registers the DSH-only self-kill guard, which denies shell commands that would kill or restart the running `dsh web` process and points to `dsh_web_restart`.


```
maestro-skills/
├── README.md                        # Global documentation and guide
├── package.json                     # NPM package & DSH Cordis Plugin manifest (@ddtcorex/maestro-skills)
├── tsconfig.json                    # TypeScript compiler configuration
├── src/                             # DSH Cordis Plugin source code
│   ├── index.ts                     # Cordis plugin entrypoint: serves the packaged skills (the agent preset is a declaration row, see Installation)
│   └── dsh-types.d.ts               # DSH type definitions
├── .dsh-plugin/                     # DeepSeek Harness Agent Preset definition
│   ├── preset.yml                   # Web GUI preset display metadata ("Maestro Skills")
│   └── agent.cordis.yml             # DSH Agent preset composition
├── .claude-plugin/marketplace.json  # Claude Code marketplace: one entry per area plugin
├── .agents/plugins/marketplace.json # Codex marketplace: one entry per area plugin
├── src/areas.ts                     # The area to skills map that tests and the provider read
└── plugins/<area>/                  # one plugin per area (see the table above)
    ├── .claude-plugin/plugin.json
    ├── .codex-plugin/plugin.json
    ├── .antigravity-plugin/plugin.json
    └── skills/<name>/SKILL.md
```

`plugins/maestro-guard/` also holds application code: `src/` (engine, CLI, verify, push check, Claude hook, Codex hook, Antigravity hook, DSH row), `bin/maestro-guard` (node launcher for the CLI), `dist/` (committed `.mjs` and `.d.mts`, rebuilt by `node scripts/build-guard.mjs`), `hooks/hooks.json` (Claude Code), `hooks/codex.json` (Codex), `hooks.json` (Antigravity), and `HISTORY.md`.

---

## 🤖 Skill Compatibility Matrix

Every skill works identically on every listed tool.

| Group | Skills | Claude Code | Codex CLI | Antigravity CLI | OpenCode | GitHub Copilot | DeepSeek Harness |
|---|---|---|---|---|---|---|---|
| Core & Standards | [magento2-dev-core](plugins/maestro-magento2/skills/magento2-dev-core/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Linting & Auditing | [magento2-linter](plugins/maestro-magento2/skills/magento2-linter/SKILL.md), [magento2-performance-audit](plugins/maestro-magento2/skills/magento2-performance-audit/SKILL.md), [magento2-security-scan](plugins/maestro-magento2/skills/magento2-security-scan/SKILL.md), [magento2-code-review](plugins/maestro-magento2/skills/magento2-code-review/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Frameworks | [magento2-hyva-dev](plugins/maestro-magento2/skills/magento2-hyva-dev/SKILL.md), [magento2-frontend-dev](plugins/maestro-magento2/skills/magento2-frontend-dev/SKILL.md), [magento2-backend-dev](plugins/maestro-magento2/skills/magento2-backend-dev/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Design | [maestro-design](plugins/maestro-design/skills/maestro-design/SKILL.md), [maestro-design-system](plugins/maestro-design/skills/maestro-design-system/SKILL.md), [maestro-product-ui](plugins/maestro-design/skills/maestro-product-ui/SKILL.md), [maestro-design-review](plugins/maestro-design/skills/maestro-design-review/SKILL.md), [maestro-design-artifacts](plugins/maestro-design/skills/maestro-design-artifacts/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Toolchains (Govard) | [govard-toolbox](plugins/maestro-govard/skills/govard-toolbox/SKILL.md), [govard-magento](plugins/maestro-govard/skills/govard-magento/SKILL.md), [govard-laravel](plugins/maestro-govard/skills/govard-laravel/SKILL.md), [govard-symfony](plugins/maestro-govard/skills/govard-symfony/SKILL.md), [govard-wordpress](plugins/maestro-govard/skills/govard-wordpress/SKILL.md), [review-in-worktree](plugins/maestro-govard/skills/review-in-worktree/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| PHP Foundation | [php-dev-core](plugins/maestro-dev-standards/skills/php-dev-core/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| TypeScript Foundation | [ts-dev-core](plugins/maestro-dev-standards/skills/ts-dev-core/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Go Foundation | [go-dev-core](plugins/maestro-dev-standards/skills/go-dev-core/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Rust Foundation | [rust-dev-core](plugins/maestro-dev-standards/skills/rust-dev-core/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Diagrams | [diagram-studio](plugins/maestro-design/skills/diagram-studio/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Guard | [guard-setup](plugins/maestro-guard/skills/guard-setup/SKILL.md) | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

---

## 💾 Installation

### 1. DeepSeek Harness (DSH) as a plugin (recommended)

One command is a complete install. The plugin serves every area by default; set `areas` in its config row (for example `areas: [maestro-magento2, maestro-govard]`) to serve only some:

```bash
dsh plugin --profile web add github:ddtcorex/maestro-skills
```

Then restart `dsh web`. No install.sh needed. The package also serves the DSH tool guard row through its `./dsh` export; installing it as a profile dependency with `pnpm add` (not `dsh plugin add`) and adding the `dsh-maestro-guard` row to the profile patch turns the guard on without mounting the skills provider as a bundle.

**The agent preset is a separate, explicit step.** Skills and presets are two different
mechanisms: the plugin registers a skill provider, but a preset is an
`@deepseek-ai/dsh-agent-preset` **declaration row** that some bundle has to carry. To get
**"Maestro Skills"** in the Web GUI agent picker, copy the two files from this package's
`.dsh-plugin/` into a `dsh-agent-preset` row in the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: preset-maestro-skills
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: maestro-skills
        name: "Maestro Skills"
        description: "AI Agent preset bundling the maestro-skills library"
        plugins:          # the entry list from .dsh-plugin/agent.cordis.yml
          - id: …
```

> This plugin used to copy that directory into `~/.dsh/.agent-presets/maestro-skills/` on
> every boot and log that the preset was installed. DSH stopped reading that directory when
> presets became declaration rows (2026-09-22): the write changed nothing and the log
> misled. The template still ships in `.dsh-plugin/` because declaration rows are copied
> from it by hand.

**Codex + Claude delegation preset (optional bundles, optional preset):** when the web
profile also installs the two optional subagent bundles (`@deepseek-ai/dsh-subagent-codex`
and `@deepseek-ai/dsh-subagent-claude-code`), add a second declaration row for
**"Maestro Skills + Subagents (Codex + Claude)"**, the same composition with
`subagent_codex` and `subagent_claude_code` tool rows enabled, so the model can delegate to
those products through their official app-server/SDK result contract instead of whichever
CLI happens to be on `PATH`. `src/subagent-variant.ts` is the executable definition of that
derivation. Both providers authenticate via their native subscription login, so
quota-limited accounts may see provider-side quota errors until the limit resets.

The package builds itself on install via its `prepare` script. pnpm ≥ 10 blocks git-dependency build scripts until you allow them. If the first add reports an ignored build, copy the key pnpm prints into the profile's `pnpm-workspace.yaml` and re-run:
```yaml
allowBuilds:
  '@ddtcorex/maestro-skills': true
```

To reference the plugin from a hand-written patch layer instead, the row must name the real package:
```yaml
- insert:
    - id: maestro-skills
      name: '@ddtcorex/maestro-skills'
```

> Do not link skills into `~/.dsh/skills/` (the old `install.sh --target dsh`
> path, removed): the preset-layer `skill-filesystem` provider would shadow
> the plugin with a stale cache. The plugin is the single source of truth
> on DSH.

---

### 2. Claude Code as a plugin
```bash
/plugin marketplace add ddtcorex/maestro-skills
/plugin install maestro-magento2@ddtcorex   # one line per area you want
```
Updates: `/plugin marketplace update ddtcorex`.

---

### 3. Codex CLI as a plugin
```bash
codex plugin marketplace add ddtcorex/maestro-skills
codex plugin add maestro-magento2@ddtcorex   # one line per area you want
```
Updates: `codex plugin marketplace upgrade ddtcorex`.

---

### 4. Antigravity CLI as a plugin

```bash
agy plugin install https://github.com/ddtcorex/maestro-skills/tree/master/plugins/maestro-magento2
# one line per area you want, swapping the last path segment for the area's
# name: maestro-govard, maestro-magento2, maestro-dev-standards,
# maestro-design, maestro-process, maestro-craft, maestro-guard (see the table above)
```

> No self-hosted marketplace here: agy's `marketplace.json` format requires
> each entry's `source.url` to be `https` with a pinned `sha256` and
> `version` (a release-zip registry), not a local relative path like the
> Claude Code and Codex CLI marketplaces above, so each area installs
> individually instead of `agy plugin marketplace add` + `agy plugin install
> <area>@ddtcorex`. A global `~/.gemini/config/plugins.json` can also load
> any plugin folder by absolute path (`{"entries":[{"path":"<install
> path>"}]}`), so every area loads from one file without installing each.
> Update by uninstalling and reinstalling:
> `agy plugin uninstall maestro-magento2 && agy plugin install
> https://github.com/ddtcorex/maestro-skills/tree/master/plugins/maestro-magento2`.

---

### 5. OpenCode plugin and GitHub Copilot loose skills

OpenCode V2 loads plugins from `opencode.jsonc`. Install the catalog as one plugin and narrow it to the areas you need:

```bash
opencode plugin add @ddtcorex/maestro-skills@<exact-version>
```

```json
{
  "plugins": [
    {
      "package": "@ddtcorex/maestro-skills",
      "options": { "areas": ["maestro-process", "maestro-magento2"] }
    }
  ]
}
```

The plugin registers the same `SKILL.md` files the DSH provider serves. Its `./server` export is the OpenCode loader entry and `./opencode` is the same implementation named for direct use. It never copies skill text into a second tree. The same plugin registers the OpenCode permission evaluate hook for shell calls, backed by the shared guard policy. Omit `areas` to load every area. GitHub Copilot still uses loose skill files:

```bash
curl -fsSL https://raw.githubusercontent.com/ddtcorex/maestro-skills/master/install.sh | bash
# or only some areas:
curl -fsSL https://raw.githubusercontent.com/ddtcorex/maestro-skills/master/install.sh | bash -s -- --area maestro-magento2,maestro-govard
```

| Tool | Scans (project scope) | Scans (personal scope) |
|------|------------------------|--------------------------|
| OpenCode | `.opencode/skills/` | `~/.config/opencode/skills/` |
| GitHub Copilot | `.github/skills/` | `~/.copilot/skills/` |

> The installer is the fallback for GitHub Copilot and for OpenCode users who
> prefer loose files over a plugin. On Claude Code, Codex CLI, Antigravity CLI
> and DSH, install the plugin (sections 1-4 above) instead: a loose copy
> shadows the plugin with a stale cache. On OpenCode, prefer the plugin above
> for the same reason.
> Upgrading from v4 (flat `skills/` layout): use the curl one-liner, or run
> `install.sh` twice; the first run of a cached v4 script links nothing.
> Upgrading from an install that used the removed `claude`, `codex` or `dsh`
> targets: run `install.sh --uninstall` once (it removes every path the
> installer recorded, old targets included), then rerun the installer for
> OpenCode or Copilot only.

---

## ⚡ Extension Guide: Adding New Domain Skills

You can easily expand this hub with any new framework or toolchain supported by Govard (e.g., Laravel, Symfony, React, Vue, Docker, etc.).

### Step 1: Create the Skill Folder
Create `plugins/<area>/skills/[framework/tool]-[purpose]/` using kebab-case (e.g., `plugins/maestro-dev-standards/skills/laravel-dev-core/`), and add the name to that area in `src/areas.ts`. A new area also needs its two plugin manifests and an entry in both marketplaces.

### Step 2: Create a `SKILL.md` File
Every skill folder **must** contain a `SKILL.md` file at its root with valid YAML frontmatter:

```markdown
---
name: your-skill-name
description: |
  Describe exactly when the AI Agent should trigger this skill.
compatibility: claude, codex, opencode, copilot, dsh
depends: [any-dependencies-if-applicable]
---

# Your Skill Title

## Capabilities
Describe what this skill enables the agent to do.

## Best Practice Patterns
Provide code templates, standards, and typical commands.

## Verification
Step-by-step commands to verify output works properly.
```

---

*Govard domain expertise in one bundle.* 🚀

## Contributing

Changes follow the three phases mandated in [AGENTS.md](AGENTS.md): design
first, then a task-by-task plan, then strict TDD. Feature branches only; never
commit to `master` directly. The `maestro-process` plugin carries trimmed skills
for the first, second and third phase (`maestro-brainstorming`, `maestro-plan`,
`maestro-execute`, `maestro-tdd`) plus three loop skills (`maestro-verify-loop`,
`maestro-project-verifier`, `maestro-skill-improve`); using them is optional.

## Credits & Attribution

- **Skills**: © DDTCoreX, MIT License (see `LICENSE`).
