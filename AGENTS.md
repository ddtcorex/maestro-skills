# AGENTS.md

Instructions for AI agents working in this repository. `CLAUDE.md` at the repo
root is a symlink to this file, so Claude Code follows the same rules; Codex CLI
reads `AGENTS.md` directly. Edit `AGENTS.md` only, never edit `CLAUDE.md`
directly or replace the symlink with a copy.

## Workflow: design first, then a plan, then TDD

Every change to this repository MUST follow these three phases, in order:

1. **Design first.** Explore intent and the design before writing anything, and record
   the outcome in the PR description (`YYYY-MM-DD-<topic>-design.md` style).
2. **Plan before code.** Turn the approved design into a task-by-task plan with exact
   test and implementation sketches. Plans are transient working files, deleted once
   their batch ships.
3. **Execute with strict TDD.** One task at a time: failing test first, verify RED,
   implement, verify GREEN, then commit that task before starting the next.

Do not skip ahead to implementation or commit while a task's tests are red.

The `maestro-process` plugin ships trimmed skills for these phases
(`maestro-brainstorming`, `maestro-plan`, `maestro-execute`, `maestro-tdd`) plus
three loop skills (`maestro-verify-loop`, `maestro-project-verifier`, `maestro-skill-improve`). Using them is
optional: follow the phases by hand or with any process-skill library, because
the phases, not the tooling, are what this repository requires.

Design records: once shipped, this repo commits the design record under
`docs/specs/`, named `YYYY-MM-DD-maestro-skills-<name>.md`; there is no
committed `docs/plans/`. Never commit in-progress work in `docs/specs/`.
Describe durable outcomes in the PR description as well.

## Git workflow

- Never commit to `master` directly; start a feature branch per work session
  (`fix/...`, `feat/...`, `docs/...`). One TDD task = one commit while executing
  a plan; squash at merge time if the history reads better squashed.
- Conventional commit subjects (`fix:`, `feat:`, `docs:`, `chore:`), imperative mood.
- Open a pull request once the branch is green; link it to the plan that produced it.

## What this repo is

A dual-ecosystem plugin (`maestro-skills`, npm `@ddtcorex/maestro-skills`)
bundling the Magento 2, Govard and web framework domain skills written here,
split into one plugin per area (`src/areas.ts`). It carries one small process area, `maestro-process` (four process skills trimmed from a third-party MIT process library, no upstream tracking, plus three loop skills written here; see its
`THIRD-PARTY-NOTICES.md`; the 15-skill fork removed in v5 stays removed), so contributors may use it or their own process skills. A second small area, `maestro-lean`, carries always-on smallest-change rules adapted from an MIT upstream (see its `THIRD-PARTY-NOTICES.md`), delivered to Claude Code by hooks and to OpenCode by the session hook, plus a `lean-review` skill. A third area, `maestro-guard`, carries the shared tool guard engine and policy, compiled to committed ESM under `plugins/maestro-guard/dist/`, a `maestro-guard` CLI (with `verify` and receipt-backed `push-unverified`), a Claude Code `PreToolUse` hook, a Codex `PreToolUse` hook (`hooks/codex.json`, proven on a real binary by `scripts/guard-codex-e2e.mjs`), an Antigravity `PreToolUse` hook (root `hooks.json`, proven on a real binary by `scripts/guard-antigravity-e2e.mjs`), an OpenCode permission hook and the DSH guard row (which also carries the DSH-only self-kill guard), plus a `guard-setup` skill. Distributed via self-listing marketplaces for both
Claude Code and Codex CLI, and as a DeepSeek Harness Cordis plugin. Application
code lives in `src/` (the Cordis skill provider and OpenCode plugin) and in
`plugins/maestro-guard/src/` (guard engine, CLI, hooks, DSH row); `tests/` is
a vitest suite that guards the packaged skill catalog and the plugin's own
contracts, and `pnpm verify`, `pnpm test` and `pnpm build` are the local gate.
The repository *is* the plugin
(in every ecosystem at once), and its content is Markdown (`SKILL.md`) plus
a marketplace and per-area plugin manifests for each ecosystem, and one install script.

## Architecture

### Single source of truth: `plugins/<area>/skills/<name>/SKILL.md`

Every skill lives under `plugins/<area>/skills/<name>/SKILL.md` and **nowhere
else**. Each `plugins/<area>/` is a complete plugin root, which satisfies the
Claude Code loader rule (it only auto-discovers `skills/<subdir>/SKILL.md` at
the plugin root). `src/areas.ts` maps every area to its skills; the manifest
tests, the Cordis provider and the catalog tests read it, and
`tests/plugin-manifests.spec.ts` fails when a skill directory on disk and the
map disagree. Do not reintroduce a second copy of skill content anywhere (no
symlinks, no build-generated duplicates). Areas exist because Claude Code
cannot disable one skill inside a plugin: a project enables only the areas it
needs.

### Guard application code and committed build

`plugins/maestro-guard/src/` is TypeScript compiled by `scripts/build-guard.mjs`
(tsc with `plugins/maestro-guard/tsconfig.json`) into ESM `.mjs` plus `.d.mts`
under `plugins/maestro-guard/dist/`, committed beside the source. The output is
never under `lib/`, which this repo gitignores. The Claude plugin install copies
only the plugin directory, so the root `package.json` `"type": "module"` is not
there and a `.js` file would load as CommonJS; the build emits `.mjs` and
rewrites relative specifiers. `node scripts/build-guard.mjs --check` (also
`pnpm check:guard-dist`) fails when the committed dist differs from a fresh
compile, and `tests/guard-dist.spec.ts` runs it. `pnpm build` runs `tsc` and
the guard build; `pnpm verify` typechecks both `tsconfig.json` and the plugin
`tsconfig.json`. The npm package exports `./guard` (engine) and `./dsh` (DSH
row entry), carries the `maestro-guard` bin, and pins `engines.dsh` and the
`@deepseek-ai/*` peer ranges in `tests/dsh-peer-range.spec.ts`.

### One marketplace, one plugin per area, two ecosystems

- **Claude Code**: `.claude-plugin/marketplace.json` lists every area with
  `"source": "./plugins/<area>"`; each area has
  `plugins/<area>/.claude-plugin/plugin.json`. An install copies only that
  plugin directory, so a skill script must never read a file outside its own
  plugin (the perf audit reads its version from the area `plugin.json`).
- **Codex CLI**: `.agents/plugins/marketplace.json` lists the same areas with
  `{"source": "local", "path": "./plugins/<area>"}`; each area has
  `plugins/<area>/.codex-plugin/plugin.json` with `"skills": "./skills/"` (the
  Codex compatibility location; the docs prefer a root `plugin.json`, kept off
  until it can be verified against a real `codex` binary).

The marketplace `name` is `ddtcorex`, so installs read `<area>@ddtcorex`.
The **version must match everywhere**: `package.json`, the Claude
marketplace (`metadata.version` and every entry), and every area's Claude and
Codex `plugin.json`. `tests/plugin-manifests.spec.ts` enforces it.

### One SKILL.md format, four incompatible project-level paths, two plugin loaders

Every skill follows the [Agent Skills standard](https://agentskills.io) (a
`SKILL.md` file with `name`/`description` YAML frontmatter), a format Claude
Code, OpenCode, Codex CLI, and GitHub Copilot all read identically. What
differs is which directory name each tool scans in a *consuming project* for
loose (non-plugin) skills, and none of them can be pointed at an arbitrary
path:

| Tool | Project-level path |
|---|---|
| Claude Code | `.claude/skills/` |
| OpenCode | `.opencode/skills/` (also checks `.claude/skills/`, `.agents/skills/`) |
| Codex CLI | `.agents/skills/` only |
| Antigravity CLI (`agy`) | `.agents/skills/` (same directory Codex CLI scans) |
| GitHub Copilot | `.github/skills/` (also checks `.claude/skills/`, `.agents/skills/`, or `chat.agentSkillsLocations`) |

A project serving loose skills to both Codex CLI and Antigravity CLI needs no
extra linking: they read the identical `.agents/skills/` path.

This repo's `plugins/<area>/skills/` folders match **none** of those project-level
paths: it works for three tools, but for different reasons:

- **Claude Code**'s *plugin* loader (a separate mechanism from project-level
  skill scanning) specifically looks for `skills/` at plugin root.
- **Codex CLI**, since its plugin marketplace launch, has an equivalent
  separate plugin loader, a `.codex-plugin/plugin.json` with its own
  `skills` pointer, that is likewise independent of the `.agents/skills/`
  project-level scan in the table above.
- **Antigravity CLI** (`agy`) has its own plugin loader too: a
  `.antigravity-plugin/plugin.json` (falls back to a root `plugin.json`;
  `.antigravity-plugin/` wins when both exist, confirmed live) that defaults
  to `skills/` at plugin root, same as Codex. `agy plugin validate <dir>
  --strict` doubles as a CI-checkable manifest check Codex has no dedicated
  subcommand for. Unlike Claude Code's and Codex CLI's self-hosted
  `marketplace.json`, agy's marketplace format has no local-path source:
  verified live that it requires each entry's `source.url` to be `https`
  with a pinned `sha256` and `version` (a release-zip registry, not a git
  tree to self-list from), so this repo has no `.antigravity-plugin`
  marketplace file. Each area installs individually, by local path or a
  `github.com/.../tree/<branch>/<path>` URL (`agy plugin install` accepts
  both, confirmed live), and a global `~/.gemini/config/plugins.json` can
  load any plugin folder by absolute path (`{"entries":[{"path":"<install
  path>"}]}`), so every area can load from one file without installing each.
  An area plugin carries its Antigravity rules in `rules/AGENTS.md` and its
  hooks in a root `hooks.json` (`agy plugin validate` reports `rules 1` and
  `hooks 1`).

OpenCode V2 has a plugin loader. `src/opencode.ts` exports one plugin through
`package.json#exports["./server"]`, with `./opencode` naming the same
implementation for direct use; `setup(ctx)` reads the `areas` option and
registers each `SKILL.md` from `plugins/<area>/skills/` through
`ctx.skill.transform`, and registers the OpenCode permission `evaluate` hook
for shell calls, backed by the shared guard policy from
`plugins/maestro-guard/dist/index.mjs`. The plugin has no version field and no
second skill tree, so version consistency stays owned by the package manifest
and catalog tests. GitHub Copilot still has no plugin loader here. `install.sh` bridges
that gap and remains an OpenCode fallback: it never tries to make one folder
satisfy both tools, it links per tool into whichever directory each one scans.
Claude Code, Codex CLI, Antigravity CLI and DSH are not installer targets:
each has its own plugin loader, and a loose copy linked beside a plugin
install shadows it with a stale cache. On DSH the Cordis plugin is the single
source of truth there, so `dsh plugin add` alone is a complete *skill* install.
The agent preset is a separate step; see the next section.

### The agent preset is a declaration row, not a directory (2026-09-22)

A DSH agent preset is an `@deepseek-ai/dsh-agent-preset` **declaration row**
carried by some bundle: row id `preset-<id>`, `config` with `id`, `plugins`,
and optional `name` / `description` / `order`. Nothing reads
`$DSH_HOME/.agent-presets/<id>/` any more; upstream states it outright:
"Before declaration rows, a user preset was a directory … Nothing reads that
directory any more."

This plugin used to materialize the base preset and the subagents variant into
that dead directory on every boot and log `DSH agent preset installed at …`.
The write changed nothing and the log misled, so the path, the
`installPreset` / `installSubagentPreset` / `presetUpgrade` config fields and
`src/preset-materialize.ts` were removed on 2026-09-29. The shipped profile
carries the real rows, `preset-maestro-skills` and
`preset-maestro-skills-subagents` in `~/.dsh/profiles/web/cordis.patch.yml`.

`.dsh-plugin/` still ships (`package.json#files`) and is the **source the
declaration rows are hand-copied from**; `tests/preset-persona-row.spec.ts`
guards the base template. `tests/no-preset-materialization.spec.ts` fails the
build if the write path or its success log ever comes back.

### Optional subagents-enabled preset variant

`src/subagent-variant.ts` is the executable definition of the
`maestro-skills-subagents` derivation: the identical `.dsh-plugin/` template
with `disabled: true` stripped from the `tool-subagent-codex` and
`tool-subagent-claude-code` rows and a `preset.yml` advertising "Maestro
Skills + Subagents (Codex + Claude)". The shipped base template keeps both rows
`disabled` (upstream default). The functions are **not called at runtime**,
regenerating the declaration row from the template is a manual edit, and these
are the tested steps for it.

Machines that installed the optional `@deepseek-ai/dsh-subagent-codex` /
`@deepseek-ai/dsh-subagent-claude-code` bundles get both delegation tools by
picking that preset; sessions must be started after the preset appears
(presets bind at session start). Design record:
`docs/specs/2026-09-02-dsh-maestro-preset-materialize-design.md`.

### Skill dependency chain

Some skills declare a non-enforced `depends:` frontmatter field documenting a
conceptual prerequisite (Claude Code's schema ignores it; it's a
cross-tool-sharing convention along with `compatibility` and `metadata`):

- `magento2-dev-core` is the foundation; `magento2-linter`,
  `magento2-performance-audit`, `magento2-security-scan`,
  `magento2-hyva-dev`, `magento2-frontend-dev`, `magento2-backend-dev`, and
  `magento2-code-review` all declare `depends: [magento2-dev-core]`.
- `govard-toolbox` is the foundation; `govard-magento` declares
  `depends: [govard-toolbox]`, and `govard-laravel`, `govard-symfony` and
  `govard-wordpress` declare `depends: [govard-toolbox, php-dev-core]`.
  `php-dev-core` itself declares `depends: [govard-toolbox]`.
- `maestro-design`, `maestro-design-system`, `maestro-product-ui`,
  `maestro-design-review`, `maestro-design-artifacts`, `diagram-studio` and
  `review-in-worktree` declare no `depends:` field.

When editing a dependency's SKILL.md (`magento2-dev-core`, `govard-toolbox`),
check whether the change invalidates guidance in the skills that depend on it.

### Skill names

Skill **name collisions** shadow across providers: never name a skill after a
widely installed process skill (`brainstorming`, `writing-plans` and the like).

### Adding a lesson to a skill reference file

**Version/threshold tables in prose are drift candidates.** Any table mapping versions,
thresholds, or environment facts (e.g. "Hyvä 1.4.x ships Tailwind v4") must either be replaced by
a deterministic tool call that returns the live value, or carry an explicit *verified-on date +
source* next to it. Unstamped tables rot silently and gate wrong decisions downstream.

**MUST:** read the skill-authoring rules above (format, `compatibility` and `depends:`
conventions, name collisions, and the catalog tests that guard them) before writing
content, not just as a style check afterward; they govern testing and structure, not
only length. If a `writing-skills` process skill is installed in your agent, load that
as well, but it is not shipped here and this section stands on its own.

**MUST:** budget ~170-220 words of prose per lesson (a `>` callout or `##` section
documenting one real finding), excluding code blocks; this hub's own established
house style. Measure the section in isolation before calling it done:
```bash
sed -n '/## Lesson Heading/,/## Next Heading/p' path/to/file.md | sed '/```/,/```/d' | wc -w
```
This has been missed and fixed after the fact **twice** (0.4.13→0.4.14,
0.4.14→0.4.15, see CHANGELOG.md). Both times the overage came from narrating the
investigation ("first I thought X was the cause, then I discovered Y"); state the
corrected mechanism directly, don't walk the reader through how you got there.

### `install.sh` design

One-line installer/updater (`curl -fsSL .../install.sh | bash`). Key points if
modifying it:

- **Clone-once-to-cache, link-out-per-tool**: clones this repo into
  `~/.maestro-skills` (override: `MAESTRO_SKILLS_HOME`; the legacy
  `AGENT_DEV_SKILLS_HOME` still works when the new var is unset); re-running
  the same command is the update path (`git pull --ff-only` + re-link); there
  is no separate `update.sh`. GitHub Copilot is the installer target; OpenCode
  keeps the loose links as a fallback but has its own plugin loader through
  `./server`. Claude Code, Codex CLI, Antigravity CLI and DSH each have a
  plugin loader, and a loose copy linked beside a plugin install shadows it
  with a stale cache (on DSH the preset-layer `skill-filesystem` wins
  duplicate names outright).
- **TTY handling follows the rustup-init.sh pattern**: `[ -t 0 ]` for a real
  interactive stdin, else fall back to `< /dev/tty` if `[ -t 1 ]` (stdout is
  still a real terminal even though stdin was consumed by the `curl | bash`
  pipe), else silently use defaults (CI-safe). Don't replace this with a
  plain `read`: it will hang or misbehave under `curl | bash`.
- **Manifest-based safety**: every path it creates is recorded in
  `$CACHE_DIR/.manifest`. A pre-existing path not in that manifest is treated
  as user-owned and skipped unless `--force`; this is what stops the
  installer from clobbering a user's own hand-written skill of the same name.
  Don't remove this check to "simplify" the linking loop.
- Env vars mirror the flags and are prefixed `MAESTRO_SKILLS_*` (`_HOME`,
  `_SCOPE`, `_TARGET`, `_SKILLS`, `_MODE`); keep this prefix if adding new
  configurable behavior. The old `AGENT_DEV_SKILLS_*` names remain as fallbacks
  for existing setups.

## Commands

The DSH plugin half is gated by `pnpm verify` (typecheck) and `pnpm test`
(vitest: packaged skill catalog, manifests, and the plugin's own contracts).
Everything else validates structurally (does the plugin manifest resolve
correctly?) and, for `install.sh`, behaviorally (does it actually link/unlink
files correctly?).

```bash
# Build the guard engine (committed dist) and check it for drift
node scripts/build-guard.mjs
pnpm check:guard-dist

# The guard on a real Codex binary (temporary HOME, mock model; skips without codex)
node scripts/guard-codex-e2e.mjs

# The guard on a real agy binary (temporary HOME; agy uses the signed-in
# account, so this is a manual release check with one short prompt per case)
node scripts/guard-antigravity-e2e.mjs

# Validate plugin + marketplace manifest (must be run from repo root)
claude plugin validate . --strict

# Inspect what the plugin loader actually resolves (skills found, token cost)
claude --plugin-dir plugins/maestro-magento2 plugin details maestro-magento2

# Full local install/uninstall round-trip against the working tree (not a
# published release) -- always clean up after testing, this registers real
# state in the local Claude Code config:
claude plugin marketplace add .
claude plugin install maestro-magento2@ddtcorex
# ... test ...
claude plugin uninstall maestro-magento2@ddtcorex
claude plugin marketplace remove ddtcorex

# Codex CLI has no `plugin validate` subcommand -- the only real check is a
# live round-trip. Use $CODEX_HOME to keep it out of your real Codex config:
export CODEX_HOME=$(mktemp -d)
codex plugin marketplace add .
codex plugin list --available --json   # confirm every <area>@ddtcorex is listed
codex plugin add maestro-magento2@ddtcorex
codex plugin list --json               # confirm it installed and every skill resolved
unset CODEX_HOME                       # the temp dir is disposable -- nothing else to clean up

# Antigravity CLI: validate every area's manifest the way its loader reads it.
# maestro-process only validates clean without --strict: a hooks/hooks.json
# nested under hooks/ (Claude-only) is a warning agy promotes to a failure
# under --strict, not an error on its own.
agy plugin validate plugins/maestro-magento2 --strict --json
agy plugin validate plugins/maestro-process --json
agy plugin validate plugins/maestro-guard --json   # reports hooks 1 from the root hooks.json

# Local install/uninstall round-trip. HOME=$(mktemp -d) fully isolates agy's
# config (confirmed live: it writes only under $HOME/.gemini/config/, never
# touches the real local agy install) -- keep install and list under the
# same overridden HOME, the temp dir is disposable and needs no uninstall:
AGY_TMP_HOME=$(mktemp -d)
HOME="$AGY_TMP_HOME" agy plugin install ./plugins/maestro-magento2
HOME="$AGY_TMP_HOME" agy plugin list --json   # confirm it installed and every skill resolved
rm -rf "$AGY_TMP_HOME"

# install.sh: syntax check and dry test in an isolated scratch dir (never
# test --scope personal against your real $HOME -- override HOME and
# MAESTRO_SKILLS_HOME to a scratch path first). Note: install.sh's REPO_URL
# points at GitHub, so testing local/uncommitted changes to skills/ requires
# either a temporary local git remote (init+commit a scratch copy and point
# REPO_URL at it) or pushing first -- git clone never sees uncommitted work.
bash -n install.sh
bash install.sh --help
```

## Release checklist

Pushing a `vX.Y.Z` tag triggers `.github/workflows/release.yml`, which
validates the manifests, extracts the matching `## [X.Y.Z]` section from
`CHANGELOG.md`, and publishes a GitHub Release automatically; there is no
manual release step in the GitHub UI.

1. Add a new `## [X.Y.Z] - YYYY-MM-DD` section at the top of `CHANGELOG.md`
   (Keep a Changelog format: `### Added` / `### Changed` / `### Fixed` etc.).
2. Bump `"version"` to the same value in `package.json`,
    `.claude-plugin/marketplace.json` (`metadata.version` and every entry) and
    every `plugins/<area>/.claude-plugin/plugin.json`,
    `plugins/<area>/.codex-plugin/plugin.json` and
    `plugins/<area>/.antigravity-plugin/plugin.json`. `pnpm test` fails on any
    mismatch. `package.json#exports["./server"]` and `./opencode` point at the
    built `lib/opencode.js`; the OpenCode plugin carries no separate version.
3. If a skill changed, run `claude plugin validate . --strict` and
   `claude --plugin-dir plugins/<area> plugin details <area>` locally first; for a
   change that affects Codex specifically, also run the
   `codex plugin marketplace add .` / `codex plugin add` round-trip from the
   Commands section above. If `src/` or `plugins/maestro-guard/src/` changed,
   run `pnpm build` (`tsc` plus `node scripts/build-guard.mjs`) and
   `pnpm check:guard-dist`; this is the only local DSH-side check available;
   there is no local equivalent of the Claude/Codex marketplace-add round-trip
   (`npx cordis` fails locally: the installed `@deepseek-ai/cordis` package
   depends on `@deepseek-ai/cordis-plugin-loader`, which is not a project
    dependency here). The real DSH validation gate is external and CI-only,
    the `awesome-dsh-plugin` submission check that reads `dsh.bundle.patch`
    (see the `[1.0.4]` CHANGELOG entry for the manifest shape it expects).
    For an OpenCode change, also run `npm run build` and load the local
    checkout through a temporary `OPENCODE_CONFIG_DIR` plugin entry; never
    edit the real global config during a test.
4. Merge the release-prep PR first (master is never a push target), then tag and push only the tag:
   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z - <one-line summary>"
   git push origin vX.Y.Z
   ```
5. Confirm the workflow succeeded and the release published:
   ```bash
   gh run list --repo ddtcorex/maestro-skills --limit 1
   gh release view vX.Y.Z --repo ddtcorex/maestro-skills
   ```
6. If the workflow fails on the changelog-extraction step, it's almost always
   because the `## [X.Y.Z]` header in `CHANGELOG.md` doesn't exactly match the
   pushed tag's version (the workflow strips a leading `v` from the tag and
   looks for `[X.Y.Z]` literally). The release workflow's manifest-validation
   step also runs `jq empty` on every area `plugin.json` and
   `.agents/plugins/marketplace.json` now, a JSON syntax error in either
   fails the release the same way a bad `.claude-plugin/*.json` always did.

## Lessons from past incidents

- **Hand-rolled frontmatter parsing must be tested against real skill files.**
  The original parser silently returned an empty description for every
  `description: |` block scalar, which crippled skill selection in plugin
  mode for all domain skills. `src/frontmatter.ts` folds block scalars and
  `tests/skills-catalog.spec.ts` guards the whole catalog against the
  filesystem; extend that spec (not ad-hoc greps) when adding catalog rules.
- **Command samples must match how Govard actually dispatches.** `govard tool`
  is a host-side Cobra command; no Govard binary ships inside project
  containers, so `govard sh -c "govard tool …"` nests a missing binary and
  always fails. The catalog spec rejects that nesting pattern; keep it that
  way when writing new command examples.
- **Do not claim Govard-native coverage the audit subsystem lacks.**
  `govard audit` implements the `lint` check (PHPCS + PHPStan + the pub/media
  PHP guard), the `profiler` check (since v1.64.0), and the container-free
  `integrity` check; any other `--checks` value is rejected. QA-trio skills
  must state that boundary instead of implying native security/performance
  gates exist.
- **Skill lists are duplicated across README and AGENTS.md.** README prose
  carries no skill counts on purpose (`src/areas.ts` is the truth). When adding or
  removing a skill, update the README tree and compatibility matrix and the
  `depends:` chain above in the same change; the catalog spec fails when a
  shipped domain skill is missing from README or a dependent skill is missing
  from AGENTS.md. `package.json` and `.dsh-plugin/` descriptions still carry
  counts and must be kept in step by hand.

- **Always request approval before merge or release:** never merge a PR/MR or publish a release (`git tag`/`pnpm publish`/`gh release`) without an explicit human approval; request review (`gh pr ready` / `gh pr request-review` / ask in chat) and wait for `APPROVED`.

- **Auto merge exception:** a merge may proceed without a per merge approval only when the verification loop CLI's `decide` returned `merge` for the current HEAD, with effective mode full, an owner grant for the diff's change class in this repo, every floor passed and real CI green. Tags, publishes and releases stay human approved. A merge that deploys to production needs the same verdict plus an owner `deployRemotes` entry for that remote and a runbook promise naming a feature under the repo's verification runbook. Every auto merge is recorded in the loop's review queue.
