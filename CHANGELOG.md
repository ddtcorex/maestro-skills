# Changelog

## [7.9.0] - 2027-01-01

### Added

- `maestro-guard` asks before a deploy (rule `deploy`) and before a command that destroys data (rule `destroy-data`): Docker volumes, `DROP` and `TRUNCATE`, a recursive `rm` over ssh, and `kubectl`, `helm` and `terraform` removals. An unattended run is refused on these commands.

- `govard-toolbox` names the Govard command to use instead of `docker exec`, `docker ps` and `docker logs`, and has a new reference on hooks, custom commands and overrides.
- `govard-toolbox` explains how to read the email Mailpit caught: search, text, links, attachments, waiting for a message and safe clean up.

### Changed

- `govard-toolbox` uses `govard db query` for stdin and root, reads the `project.containers` check of `govard diag --json`, and lists the feature keys of `config set`; it names the fallback for Govard 1.85.0 and older.
- The Govard skills match Govard 1.85: the Xdebug gate covers the profiler audit only, Laravel media is `storage/app/public`, `media_path` and `frontend.mode` are documented, and fixed sandbox limits are gone.

### Fixed

- `maestro-guard` missed a protected push, a merge, a release, a publish or a secret read hidden in `$(…)`, `<(…)`, backticks, a subshell or a compound command, such as `echo "$(git push origin master)"` or `{ eval '…'; }`. It now judges the commands inside them. A wrapped command that used to pass, such as `(bash -c 'git push origin feat/x')`, now asks.
- `govard-toolbox` said `diag --json` tells whether an environment is healthy. It does not look at containers; `govard env ps -a` does.

## [7.8.0] - 2026-12-29

### Added

- The owner's guard file can set `verify` steps per repository, named by its remote, for a repository that must not carry `.maestro/guard.json`. They are added to the project's own steps.
- `guard-setup` explains step by step how to set up verification for a repository and what each deny message means.

### Changed

- An owner's guard file that is not valid JSON, or has an invalid `verify`, now denies the push instead of leaving the check out.

## [7.7.1] - 2026-12-29

### Fixed

- `maestro-guard` let an unverified push through after `pushd <repo>`, `cd -P <repo>` or a `cd` into a directory it cannot read. `pushd` and `cd` options are now followed; an unreadable directory is denied when the session's repository, or one the command names, sets `verify`.
- `maestro-guard` on DSH applied the settings of the session directory to a command that works on another repository. It now loads the settings of the repository the command works on, like the other surfaces.
- `maestro-guard` read the value of `git push -o <option>` as the remote: a verified push was denied, and `git push -o <option> origin` on a protected branch did not ask.
- `maestro-guard` applied a project's `locked` path to the same name in any other folder.
- `maestro-verify-loop` accepted a runbook promise whose feature file git does not track, so `decide` could return `merge` on a file no other clone has.

## [7.7.0] - 2026-12-29

### Added

- `maestro-execute` ends a plan run with a reviewer and then a verifier, each started from a brief file with the caller's own subagent tool.
- `maestro-process` has a README: the path from a request to a pull request, what starts each skill, and how the reviewer and verifier work.

## [7.6.0] - 2026-12-29

### Added

- `maestro-design` can hand design work to a separate agent: a brief form for the caller and a working-rules file for the designer.

## [7.5.0] - 2026-12-26

### Changed

- `engines.dsh`, the `@deepseek-ai/cordis` peer and the `@deepseek-ai/dsh-tools` peer now target the 0.4.0-rc.1 line (`>=0.4.0-0 <0.5.0-0`, `~4.3.0`), so the `dsh-maestro-guard` row is not silently disabled by the row-level compatibility gate on DSH 0.4.x.

## [7.4.0] - 2026-12-25

### Added

- `rust-dev-core` covers child processes (full pipes, killing a process group), replacing files without losing their mode or symlink, secrets in `Debug`, text slicing, integer overflow, git dependency pins, `--locked`, and the test commands that skip doctests.

### Fixed

- `rust-dev-core` told a crate to override one workspace lint in its own manifest, which Cargo rejects. It now shows the attribute that works, `[lints] workspace = true` in every member, group `priority`, and when `--all-features` does not fit.

## [7.3.0] - 2026-12-25

### Changed

- `maestro-plan` writes a `Skills:` line in the plan header with the language or framework skills the tasks need, and `maestro-execute` loads them before the first task. The language standards skills did not load from their descriptions alone.

## [7.2.1] - 2026-12-24

### Fixed

- `read-secret` covers `. FILE` and the files that `grep`, `egrep`, `fgrep`, `rg`, `sed` and `awk` are given. A secret path in the pattern or program is still text and does not ask.
- Copying a file out of a `locked` path (`cp -p ~/.claude/plugins/x.json /tmp/backup/`) is a read and is no longer denied. A `cp` whose destination is locked or unreadable, or that links instead of copying, is still denied.
- `locked` denies a write behind shell syntax: after `if`, `then`, `else`, `do`, `!`, `{`, `(`, a `case` pattern, a function header or a `V=1` assignment. The first word used to be read as the command, so `if true; then rm -f ~/.claude/plugins/x; fi` was allowed.
- `locked` denies `cp`, `mv`, `ln`, `install`, `rsync` and `scp` when a source keeps a locked name in the destination directory (`cp /tmp/settings.json ~/.claude/`). Copying another file there is still allowed.
- `locked` denies a write inside `$(...)`, backticks, `<(...)` or an unquoted heredoc. Text in single quotes or a quoted heredoc is still text.
- `locked` denies removing or moving a directory above a locked path (`rm -rf ~/.claude`, `mv ~/.claude /tmp/old`, `rm -rf ~/.claude/*`).
- `locked` reads a relative path from the directory the command runs in (`cd ~/.claude && rm -f settings.json`), and forgets a `cd` where its group, pipe or `bash -c` ends. `cp` out of a locked path to a relative destination is now a read when that directory is known.
- `locked` denies a `curl` or `wget` download that lands on a locked name: `wget -P DIR`, `curl -O --output-dir DIR`, a download into the current directory, and clustered flags such as `wget -qO FILE` and `curl -sSLo FILE`.

## [7.2.0] - 2026-12-23

### Added

- `maestro-guard` ships an Antigravity `PreToolUse` hook in a root `hooks.json` for `run_command`, `read_file`, `write_file` and `edit_file`. `ask` becomes `force_ask`, and a call with no objection answers `{}`, never `allow`. `agy --dangerously-skip-permissions` approves `force_ask` by itself, so only denying rules hold in that mode. The `antigravity` surface treats `~/.config/antigravity` as a secret and locks `~/.gemini/config/{plugins.json,hooks.json,config.json,plugins}` plus a project's `.agents/hooks.json`, `.agents/plugins.json` and `.agents/plugins`. A payload it cannot read or a check past its deadline answers `deny`.
- `maestro-lean` and `maestro-process` ship `rules/AGENTS.md` for Antigravity, byte-for-byte copies of `rules.md` and `hooks/bootstrap.md`; tests fail when a copy drifts.
- `scripts/guard-antigravity-e2e.mjs` proves the Antigravity hook on a real `agy` binary as a manual release check, using a throwaway `HOME` and one short prompt per case.

## [7.1.0] - 2026-12-23

### Added

- `maestro-guard` ships a Codex `PreToolUse` hook for shell commands and `apply_patch`, installed with `codex plugin add maestro-guard@ddtcorex` and active once trusted in `/hooks`. Codex cannot ask, so an `ask` rule blocks. The `codex` surface treats `auth.json` as a secret and locks `config.toml`, `hooks.json` and the plugin directory. It also locks a project's `.codex/config.toml` and `.codex/hooks.json`, which can turn hooks off. A call's `workdir` or a `cd` does not move the directory a patch is allowed to write in.

## [7.0.1] - 2026-12-22

### Fixed

- The guard reads a variable that the same command sets to a literal value, so `R=/path; git -C "$R" push origin fix/x` is judged like `git -C /path push origin fix/x`: a feature branch is no longer asked about, and the repository's `verify` gate, `locked` files and protected branches apply. A value that is computed, set conditionally, set twice or changed by a sourced file is still unknown and still asks.
- A push without a refspec is judged by the branch of its own repository when one command works on several.

## [7.0.0] - 2026-12-22

### Added

- `maestro-guard verify` runs a project's `verify` steps on a clean tree, stops at the first failure, prints a line when a step starts and one with its time when it ends, writes a receipt keyed by `HEAD^{tree}` under the repository's git common dir, and keeps the newest 50 receipts. `maestro-guard verify --status` reports whether `HEAD` has a pass and exits 1 when it has none. A small `bin/maestro-guard` node launcher puts the command on `PATH` for the steps.
- The `push-unverified` rule, for repositories that declare `verify`: a push of a commit whose tree has no passing receipt is denied, unless the owner lowers the rule. Pushing with `--all`, `--mirror`, `--tags` or a variable, or changing git state in the same command before the push, is denied with a message that says to use an explicit refspec or a separate command. Changing or removing `verify` compared with the remote base asks the owner. Every worktree of a repository shares the receipts, and writing into the receipt directory is a `locked` deny.
- `maestro-process`'s verification loop reads `.maestro/guard.json` `verify` when `.maestro/loop.json` has no `checks` key; an explicit `checks` still wins.

### Changed

- All rules matched by a command are evaluated and the strictest level wins, fixing a command that a mild rule hid a strict one in. `locked` (the old `guard.tamper`) is always `deny` and is no longer a rule.
- The settings file is reduced to seven flat keys: `branches`, `secrets`, `locked`, `rules`, `verify`, `journalDays`, `blacklist`. A project's `.maestro/guard.json` is read from the repository the command works on (`git -C` or `cd`; the path's repository for file tools), and its `secrets` and `locked` paths resolve against that repository root. Path matching is on whole path segments.
- The journal keeps `journalDays` days (default 30; `0` turns it off). Every surface rotates a live journal last written on an earlier UTC day and deletes archives older than `journalDays`. Allow counters stay in the DSH process only.
- `maestro-guard blacklist` takes words only from the owner's `blacklist` list. With no words it exits 1 and says where to add them; without `--config` it scans the tracked files of the current repository.
- Invalid settings are reported in `maestro-guard show` and the first problem is appended to every ask or deny reason. A rename from 6.4.0 is reported with the new name.

### Breaking changes

- Settings keys renamed or removed: `protectedBranches` → `branches`; `protectedPaths` → `secrets`; `guardPaths` → `locked`; `journal` → `journalDays`; `workingDirContainment` and `cwdContainment` removed (use `rules.write-outside`); `blacklist` is now a plain list of words instead of `{ patterns, placeholders }`. `verify` is project-only; `journalDays` and `blacklist` are owner-only.
- Rule ids renamed: `git.push.protected` → `push-protected`; `git.push.force` → `push-force`; `git.merge.protected` → `merge`; `git.tag.release` and `gh.release.create` → `release`; `pkg.publish` → `publish`; `gh.protection.delete` → `unprotect-branch`; `secret.access` → `read-secret`; `fs.write.outside` → `write-outside`; `net.exec.remote` → `run-remote`; `guard.tamper` → `locked` (always deny, not a rule). The tier `journal` is renamed `log`.
- Removed: the `maestro-guard migrate` command and `--patterns-file`; the `maestro_full_scan` DSH tool.

## [6.4.0] - 2026-12-21

### Added

- `maestro-guard`, a new area plugin holding the shared tool guard policy and engine (parser, classifier, tier decisions, config resolver, journal) compiled to committed ESM under `plugins/maestro-guard/dist/`.
- The `maestro-guard` CLI with `show`, `check`, `migrate` and `blacklist`, and the `guard-setup` skill for user and project policy files.
- A Claude Code `PreToolUse` hook for every guarded tool name, an OpenCode `permission.hook('evaluate')` for shell calls, and the DSH guard row, tools and channel served from the package's `./dsh` export.
- The public-word blacklist scanner with its patterns in the user guard config `blacklist` and a markdown patterns-file fallback.

### Changed

- The engine moves out of `dsh-maestro-core` into the `maestro-guard` plugin, with one shared policy (`~/.config/maestro/guard.json` and project `.maestro/guard.json`, tighten-only) and one shared journal (`$XDG_STATE_HOME/maestro/guard/journal.jsonl`) carrying the surface that made each decision.
- Short-lived hook processes append synchronously with no counters and no rotation; the DSH host keeps counters and rotation, serialized through a lock file.
- The DSH self-kill guard moves in from `dsh-maestro-core`: the DSH row also denies shell commands that would kill or restart the running `dsh web` process (the model uses `dsh_web_restart`), sharing the guard parser, the kill switch and its tests. `dsh-maestro-core` keeps no copy of the shell parser.

## [6.3.0] - 2026-12-17

### Changed

- The `maestro-process` bootstrap routes a design question to `maestro-brainstorming`, not only a feature request or a behaviour change.
- `maestro-plan` names a task's files by path and function, never by line number: an earlier task's edit moves the lines.
- `maestro-execute` runs the plan's closing checks and walks its Review focus before the final review, has the reviewer read full commit messages where the rulings live, records the exit status and log path of long test runs, and copies rulings and deferred minors into the pull request body.

## [6.2.0] - 2026-12-16

### Added

- `maestro-design` grows from two skills to six. New: `maestro-design-system` (tokens and design records), `maestro-product-ui` (dashboards, forms, tables, settings), `maestro-design-review` (graded findings without code changes) and `maestro-design-artifacts` (slides, social images, email, print).
- References for plain HTML, React with Tailwind, and Magento with a Hyva theme. Adapted sources are credited in `plugins/maestro-design/THIRD-PARTY-NOTICES.md`, with the Apache 2.0 text beside it.

### Changed

- The `maestro-design` skill works in one of two modes. Extend follows the design a project already has; new proposes two or three directions and waits for a choice. The fixed style and industry tables are gone.
- A contract test keeps design skill headers valid for strict YAML parsers.
- The tests no longer forbid em and en dashes. Punctuation follows the text around it.

## [6.1.0] - 2026-12-12

### Changed

- maestro-lean rules: comment only the why the code cannot show; never narrate the change ("fixed X", "was Y"), and update or delete a comment the change makes false in the same diff. Same branch is not a new test: a case that differs from a neighbour only by its input is added only when the code takes a different path for it.
- maestro-tdd ties edge-case tests to the branches the code takes instead of a fixed checklist; lean-review flags same-branch tests and narrating or stale comments.
- Removed change-history comments and one vacuous `typeof` test from the repository's own code.

## [6.0.0] - 2026-12-12

### Breaking

- Project maestro files live under `.maestro/`. The loop config moves from `maestro-loop.json` to `.maestro/loop.json` and runbooks move from `docs/verification/<app>/` to `.maestro/verification/<app>/`; the old paths are not read. `resolve` throws `maestro-loop.json moved to .maestro/loop.json` when a root config is left behind, and `resolve` or `stale` throws `<path> is not tracked by git` for a config or runbook that is neither tracked nor staged. `classify` protects all of `.maestro/**`.

## [5.7.1] - 2026-12-11

### Fixed

- The OpenCode plugin loads when installed from npm. It imported `@opencode/schema` at runtime, an optional peer the OpenCode host never supplies, so every load failed with `Cannot find package '@opencode/schema'`. The schema is now a type-only import, and a test pins `src/opencode.ts` to value imports the host resolves.

## [5.7.0] - 2026-12-11

### Added

- `maestro-lean`, an always-on smallest-change plugin. One `rules.md` adapted from an MIT upstream (notice in the plugin) is injected at Claude Code `SessionStart` (`startup`, `resume`, `clear`, `compact`) and in every `SubagentStart`, with a codebase map (`map.mjs`, 2000 character budget) at session start only. The OpenCode plugin appends the same rules and map as one system part per request when the `maestro-lean` area is loaded, and the area adds a `lean-review` skill for reviewing a diff for over-engineering.
- An OpenCode V2 plugin exported as `@ddtcorex/maestro-skills/opencode`. It registers every area skill from the existing `SKILL.md` files through `ctx.skill.transform`, accepts an `areas` option, and keeps one source of truth for skill content. `install.sh` stays as a loose file fallback for OpenCode and the path for GitHub Copilot.

## [5.6.1] - 2026-12-10

### Fixed

- `diagram-studio` now carries the full MIT notice for the adapted `diagram-design` content in `plugins/maestro-design/THIRD-PARTY-NOTICES.md`, and its learnings point at that file before the upstream URL. The editorial rules do not change.

## [5.6.0] - 2026-12-09

### Added

- **Diff scoped mutation (`mutate`) and floor F10.** Mutation runs only on the lines a change added, through a Stryker adapter for JS and TS (PHP, Rust and Go have named slots that fail the proof). A production code change needs a passed proof for the current HEAD before `decide` can merge; `mutation: "off"` in the project file keeps it gated. The proof is bound to HEAD and the merge base; a failing Stryker exit, a file missing from the report, a leftover report from an earlier run, or a source change that only deletes lines fails it. Stryker's report is removed after the run so the tree stays clean.
- **Entry promises and floor F12.** In full mode `decide --promises <file>` needs a JSON list of promises, each naming a check the gate runs or a runbook feature file; `promiseGaps` lists what does not resolve.
- **`stale <runbook>`.** A runbook's `verified-at` and `sources` frontmatter make it stale when any source changed since that commit, including a file renamed away; `verified-at` must be a full commit sha and every source glob must match a file. `maestro-project-verifier` writes both, and `maestro-verify-loop` checks staleness before driving the app.
- **`queue` and `eligible`.** `queue` lists merges waiting for the owner's label; `report` rows mark a class `eligible` at 20 labelled items with no defect, a hint for the owner, never a grant.
- **Delete path in `maestro-skill-improve`.** Blade proposes deleting a prose rule an enforcer now covers; a business rule no code encodes needs an A/B run first. The mine class table is a proposal the human selects from.

### Fixed

- A mutant switched off by a disable comment on a changed line no longer passes the proof: every ignored mutant is listed with its reason and keeps the change gated. This is also how an equivalent mutant reaches a human.
- `mutate` refuses a changed path the mutation tool would read as a pattern (a comma or glob character), and fails the proof naming any file the tool left in the tree, touching none of them.
- Promises are registered at `gate --baseline --promises <file>`, only while HEAD is still the merge base and never with different content; `decide` reports promises that were not registered or changed since. A runbook promise cannot point outside the repository.
- Only labels typed in a terminal count in `report` and `queue`, so the agent the queue judges cannot label its own merges. Labels written before this change carry no terminal mark and no longer count; label those items again from a terminal.
- A hidden file with a code extension (`src/.helper.js`, `.run.sh`, any letter case) is the `src` class, not `config`, so it needs a mutation proof.

## [5.5.0] - 2026-12-09

### Changed

- **`maestro-verify-loop` rebuilt on a CLI.** The mechanics moved out of prose into `scripts/loop.mjs` next to the SKILL.md, Node stdlib only, so every agent runs the same code: `resolve` (one config schema, user file as ceiling with `mode` and `maxMode`), `gate` (checks from config or derived from CI, baseline, fix rounds kept or discarded), `decide` (nine floors with stable ids, auto merge only for an owner grant per repository and change class), `report` and `label` (a private run log and a human labelled review queue). Existing tests, CI files, loop config and instruction files are protected: a fix round that edits them is discarded. Every error fails closed to gated. The SKILL.md keeps only judgment and is under 3000 bytes.
- **No backward compatibility for loop config.** The first schema (`autoMergeRepos`, `samplingReview`, `floors.oneWayDoor`, boolean `autoMerge`) is gone; an unknown key is an error, which gates.

### Fixed

- The 5.4.0 entry named files of a private workspace that this repository does not contain, and stated a deploying merge amendment that never landed. Both statements are removed from that entry.
- Loop fix rounds now compare with the last kept point, so a second round after a discard no longer judges against the discarded commit; a plain `gate` run starts a new round series.
- The loop CLI reads the project config, checks and CI files at the repository root when run from a subdirectory.
- F6 matches a production host in any letter case.
- Only prose extensions (`.md`, `.mdx`, `.rst`, `.adoc`) are the docs class: a script under `docs/` or a served `robots.txt` is `src`.
- Gate state files keep a hash of each check command instead of its text.

## [5.4.0] - 2026-12-09

### Added

- **Three loop skills in `maestro-process`.** `maestro-verify-loop` runs a verification loop with gated and full auto modes, resolves config at user and project scope with the user as ceiling, and decides merge under floors. `maestro-project-verifier` generates and refreshes a project-local runbook that drives the real app. `maestro-skill-improve` mines repeated corrections into mistake classes and converts each into an enforced rule at architecture, types, lint, test or docs level, requiring a check to fail on a real past mistake before shipping. It stays gated even on allowlisted repos and opens at most one pull request. All three are typed-only descriptions, name all six declared agents, use capability words rather than harness tool names, and are covered by contract assertions including mutation proofs for the proof gate and the gating rule.

### Changed

- `maestro-process` now ships seven skills instead of four. SessionStart bootstrap, README and AGENTS name all seven. The bootstrap context is 1394 bytes, under the 4000 byte limit.

## [5.3.0] - 2026-12-04

### Added

- **Antigravity CLI (`agy`) support.** Every area plugin ships a `.antigravity-plugin/plugin.json` mirroring its `.codex-plugin` manifest, every skill's `compatibility:` tag adds `agy`, and the project-level loose-skill path table notes agy shares Codex CLI's `.agents/skills/` directory. No self-hosted marketplace: agy's `marketplace.json` format requires a pinned `https` + `sha256` zip source per entry, not a local relative path, so each area installs individually (verified live with agy 1.5.20: local-dir and github-tree-URL installs both work, `--strict` validation passes for every area except `maestro-process`, whose nested `hooks/hooks.json` is a warning agy promotes to a failure only under `--strict`).

## [5.2.0] - 2026-12-04

### Added

- **`ts-dev-core`, `go-dev-core` and `rust-dev-core` skills in `maestro-dev-standards`.** Same shape as `php-dev-core`: strictness/style, static analysis, packaging and publishing discipline, security baseline, and testing, framework-agnostic per language. `ts-dev-core` covers strict `tsconfig` flags and the Biome-v2-vs-typescript-eslint choice; `go-dev-core` adapts the topic split of `samber/cc-skills-golang` (MIT) and adds packaging/publish and `govulncheck` coverage it lacks; `rust-dev-core` borrows the topic-table shape of community Rust skills and adds `cargo-deny`/`cargo-audit` and `unsafe`/Miri discipline none of the public sources covered.
- **`maestro-process` plugin** with four process skills trimmed from obra/superpowers v7.0.2 (`maestro-brainstorming`, `maestro-plan`, `maestro-execute`, `maestro-tdd`), about 70 percent smaller than their sources (15 KB against 53 KB of `SKILL.md`). Each opens with when it does not apply, none starts another skill, there is no bootstrap and no hook, and every file stays under the 20,000 byte limit Claude Code keeps after compaction (a test enforces it). `maestro-execute` runs a plan inline with one final review, the commits as the record, and stops before a merge, a tag, a publish or a push to a protected branch. `maestro-brainstorming` has a non-interactive path so a headless run does not stop at a question. The fork is not kept in step with upstream; the MIT notice and the source ref are in the plugin's `THIRD-PARTY-NOTICES.md`. This does not restore the 15-skill fork removed in v5. A `SessionStart` hook injects a short bootstrap naming the four skills and when each applies (the mechanism upstream superpowers uses; here it is about 800 characters, with no fork and no child process in the script). Claude Code runs it; DSH does not run plugin hooks, so DSH relies on the instructions naming the same skills.

### Changed

- **`maestro-php` renamed to `maestro-dev-standards`.** Same content (`php-dev-core`), new name and description: a language-rules area for any project, not a PHP-only one, with JS and CSS rules to follow later. `src/areas.ts`, both marketplaces, both plugin manifests, README and the install tests all use the new name; `php-dev-core` itself is unchanged.

### Fixed

- **`maestro-plan` had no non-interactive gate, unlike `maestro-brainstorming`.** A headless end-to-end run (brainstorm, plan, tdd, execute) showed a real agent borrowing `maestro-brainstorming`'s non-interactive wording to skip `maestro-plan`'s own approval wait too, with nothing recording that it had, and proceeding directly on `master` instead of a branch. `maestro-plan` now carries its own `Non-interactive runs` section, marking a self-approved plan in its header; `maestro-execute` recognizes that mark instead of refusing the plan as unapproved; `maestro-brainstorming`'s branch step is now a stated precondition, not a soft continuation.

## [5.1.0] - 2026-11-28

### Added

- **`decision-models` skill in `maestro-craft`.** Decides whether a decision model (a classifier-style API such as TypeSafe Jev) belongs in a step at all, then measures it before wiring: labelled set from real history, majority-class baseline, balanced accuracy, the incumbent on the same rows, three runs for spread, a threshold on the probability read in code (confidence is not a gate), and a pass condition fixed in advance. Carries two dated measurements that both came back negative: agent tool-call tiers (65-74% against a 61% constant answer and a ruleset that scores 100%) and review-finding triage (55-56% balanced against 50% and 66.7% for a chat model). API craft is left to `typesafe-ai/skills`, and the endpoint and model are read from the provider at run time.

### Fixed

- **Changelog:** the docs fix listed under `[Unreleased]` shipped in 5.0.1 and now sits there.

## [5.0.1] - 2026-11-27

### Fixed

- **`source-to-skill` checks for `yt-dlp` before relying on it.** On a host without it, the skill now says so and asks before installing, instead of falling back to an LLM page reader unannounced.
- **Docs no longer mandate skills this library stopped shipping.** `AGENTS.md`, `README.md`, `CONTRIBUTING.md` and the PR template still required the process-skill workflow the v5.0.0 release removed, so a contributor with only this repository installed was told to load skills that are not in it. All four now describe the three phases (design, plan, strict TDD) as the requirement and say the automating skills come from your own agent.

## [5.0.0] - 2026-11-27

### Added

- **`maestro-craft` plugin** with three working-method skills, each proven by a scenario run without and with it (`tests/fixtures/craft/`): `prior-art-search` (search installed skills, the codebase, the public registry with a pinned CLI, package registries and GitHub before building, and record the decision), `source-to-skill` (turn external material into rules only after verifying each claim at its primary source and screening it against the target environment), `principles-from-own-writing` (derive a voice or principles file from the user's own documents, never from a conversation with someone else).

### Changed

- **One plugin per area.** Skills moved from `skills/<name>/` to `plugins/<area>/skills/<name>/`, in four area plugins: `maestro-govard`, `maestro-magento2`, `maestro-php`, `maestro-design` (`src/areas.ts` holds the map). Claude Code cannot disable a single skill inside a plugin, so a project now enables only the areas it uses.

  | Before | After |
  |---|---|
  | `/plugin install maestro-skills@ddtcorex` | `/plugin install <area>@ddtcorex`, once per area |
  | `codex plugin add maestro-skills@ddtcorex` | `codex plugin add <area>@ddtcorex`, once per area |
  | Cordis config `skillsDir` | `pluginsDir`, plus optional `areas: [...]` (default: every area) |
  | `install.sh` installs every skill | same by default; `--area <list>` or `MAESTRO_SKILLS_AREAS` narrows it |
  | `skills/<name>/...` paths | `plugins/<area>/skills/<name>/...` |

  Upgrading Claude Code: `/plugin uninstall maestro-skills@ddtcorex`, `/plugin marketplace update ddtcorex`, then install the areas you need.

  Upgrading OpenCode or Copilot installs: use the curl one-liner, or run `install.sh` twice. A v4 `install.sh` run from the cache pulls the new layout but still looks for the old `skills/` folder, so its first run links nothing and leaves the old links dangling; the second run is the new script, which relinks every skill and prunes the dangling links.

### Removed

- **The forked obra/superpowers process skills** (15 skills), `scripts/sync-superpowers.sh` and `THIRD-PARTY-NOTICES.md`. The library now ships only its own domain skills; install a process-skill library separately if you used them. The DSH presets no longer instruct agents to load process skills.

## [4.0.0] - 2026-11-12

### Added

- **Cold Core Web Vitals pass.** `perf-audit.mjs cwv` now measures one cold load per page right after `bin/magento cache:clean full_page`, proving its `MISS` from the document response and retrying once after another clean when the first load comes back as a `HIT`. Two new closed reasons: `Skipped: no cold MISS` and `Skipped: no cold signal (production mode, built-in FPC)`.
- **Total Blocking Time** on every Lighthouse run, warm and cold.
- **Client report from `clientSummary`.** `render --audience client` writes a self-contained six-section page (Key figures, In short, Next steps and decisions, Results by page, How to read these results, Glossary) with no relative links and no Govard metadata. The summary lives in `sections.json`; a missing or inconsistent one is an error, never a fallback to developer content.
- **Product type in the discovered URL set**, so the three product samples cover distinct types.
- `normalizeCwv` reads a `cwv.json` entry written before the cold run existed.

### Changed

- **BREAKING: report contract 2.** Every report carries `<meta name="maestro-report-contract" content="2">` and `render.mjs --contract` prints `2`. A consumer pinned to contract 1 must update.
- **BREAKING: comparison matrix columns.** The matrix carries twelve closed columns: uncached queries, profiler root, uncached TTFB, then score, LCP and TBT cold and warm, CLS, warm TTFB and the HIT proof. The cold column is measured again, this time proven from the document response.
- **BREAKING: `cwv/cwv.json` entries are `{cold, warm}`.** `normalizeCwv` keeps older files readable.
- **BREAKING: `clientSummary` is required for the client audience**, with 3 to 6 takeaways, priority-sorted next steps and recommendation refs that must resolve.
- **Skill detail moved into `references/`.** Several bodies shrink sharply; the command, budget and checklist detail they used to carry lives one file down, and the tests now read a skill's references alongside its body. Cross-skill links follow.
- Recommendation bullets read `N to M calls: <shape>` so the SQL stays one code span.
- The process skills follow the upstream v7.0.2 snapshot.

### Fixed

- A warm run with no document response counts as a miss, never as a score.
- `report-theme.md` sits inside the 170-220 word lesson budget in both lessons it holds.

## [3.1.0] - 2026-11-12

### Changed

- The `@deepseek-ai/cordis` peer moves from `~4.0.4` to `~4.1.0`, the version DSH 0.2.2 ships, so hosts on the current harness no longer report an unmet peer. A host still on cordis 4.0 stays on 3.0.0. (#116)
- Toolchain: TypeScript 7, vitest 5, `@types/node` 26; `tsconfig.json` names the `node` types explicitly, as TypeScript 6+ no longer loads every `@types` package by default. (#116)

## [3.0.0] - 2026-10-27

### Added

- **Shared report engine in `magento2-dev-core`** (`scripts/report/render.mjs`). Renders `report.md`, `report.html` and `report.body.html` (body-only form for hosts that wrap pages, such as Claude Artifact) from a data file with two layouts: `perf` and `findings`. Every report carries report contract 1: `<meta name="maestro-report-contract" content="1">`, the theme anchors, `data-report-title` and `data-report-verdict`. `render.mjs --contract` prints the number.
- **Performance audit CLI** (`magento2-performance-audit/scripts/perf-audit.mjs`): `discover`, `switch`, `capture`, `analyze`, `cwv`, `invalidate`, `render` and `run`, each ending with one JSON status line. `switch` handles a branch change across `composer.lock` and module changes and flushes the cache stores directly; `invalidate` reproduces a product save through the repository without admin credentials.
- **Findings reports for `magento2-linter`, `magento2-security-scan` and `magento2-code-review`** through `findings.json` (`magento2-dev-core/references/findings-schema.md`); `merge-findings.mjs` merges the trio and the performance audit for code review.
- **Template override coverage.** Discovery lists the themes overriding `product/list.phtml` and `product/view.phtml`; the gate fails when no sample renders one of them.
- A test fails on any em or en dash in the five report skills.

### Changed

- **BREAKING: measurement protocol.** The comparison matrix pairs the uncached server render (queries, profiler root, TTFB) with warm Core Web Vitals (median of 3 Lighthouse runs with devtools throttling, each run proving its own FPC HIT). The cold column (first load after `cache:flush`) is removed: it measured the global cache rebuild, not the page.
- **BREAKING: theme location.** `report-theme.md`, the HTML template (now `report-perf.html.template` plus `report-theme.css`) and the brand assets moved from `magento2-performance-audit/references/` to `magento2-dev-core/references/`.
- **BREAKING: comparison input.** `--compare` accepts only a before side written by this toolkit; the legacy cold-only grandfather rule is removed. Re-measure an older before side with `perf-audit.mjs switch`.
- Narrative numbers (verdict, KPI subtitles, query bullets) come from sentence templates; agent-written sections need `evidence` for every number.
- The publish question follows the conversation language instead of a hardcoded one.

## [2.19.0] - 2026-10-23

### Added

- **`magento2-performance-audit` before/after comparison methodology.** A frozen `urlSet` in `audit-data.json` gates every comparison on the same normalized URIs (a 301 target with a dagger footnote is the only substitution), a closed six-column matrix compares query count, LCP cold and warm, CLS, and performance score cold and warm, and Core Web Vitals record a cold pass after `cache:flush` plus an immediate warm repeat with cache status headers. Missing captures use one of three closed `Skipped:` reasons. (#110)
- **Brand slots in the HTML report template.** `{{brand_logo}}`, `{{brand_colors}}` and `{{brand_font}}`, previously documented only, now exist in `report.html.template`; an overlay replaces all three together. (#110)
- **Overlay token map for report branding.** The header surface is now four tokens (`--header-bg`, `--header-text`, `--header-accent`, `--header-code-bg`) with Maestro defaults, a `--link-decoration` token (default `none`) lets an overlay underline links, and `report-theme.md` lists every token an overlay may redefine plus the exact construct each slot takes: one `:root{...}` block for `{{brand_colors}}`, one complete `body{font-family:...}` rule for `{{brand_font}}`.

### Changed

- **Report defaults carry the Maestro brand** instead of a neutral theme, through the same three slots overlays fill: the inline Maestro lockup (white M on a `#0a84ff` tile), links in `#2563eb`, an `#0a84ff` header accent, Inter with JetBrains Mono, palette copied from the Maestro design system. Standalone `maestro-mark.svg`, `maestro-lockup.svg` and `maestro-lockup-dark.svg` ship beside the template.
- **KPI grid renders in two rows of three on desktop**, one column below 640px. (#111)

### Removed

- **`install.sh` targets `claude`, `codex` and `dsh`, and the DSH preset copy.** Those tools have plugin loaders, and a loose copy linked beside a plugin install shadows it with a stale cache. Migration: run `install.sh --uninstall` once to remove every recorded path, then rerun the installer for OpenCode or Copilot only. Passing a removed target now exits with the plugin install command for that tool. (#109)

### Fixed

- **Baseline audits omit the comparison matrix** and record a `Baseline recorded:` note the step 10 gate accepts. (#111)
- **Core Web Vitals card note** describes its real `Metric | Cold | Warm | Status` columns.

## [2.18.2] - 2026-10-22

### Fixed

- **`magento2-hyva-dev`: Alpine scope follows the DOM.** The review gate
  gains a sixth check: a nested `x-data` reads and writes its ancestors'
  properties, so a property absent from a component's own object is not an
  undefined binding. Reviewers must trace where the child template is
  rendered and compare sibling fields using the same pattern before
  reporting one. A review once raised a blocking false positive on exactly
  this pattern.

## [2.18.1] - 2026-10-21

### Changed

- **Superpowers fork v7.0.0 → v7.0.1.** `brainstorming` is retuned after
  its v7.0.0 rebuild — it digs for context (project, spec, files) before
  its first question, asks follow-ups that build on your answers, only
  offers to skip the questions when it started on its own, and presents
  approaches plus a design doc before building. `subagent-driven-development`
  and `writing-skills` move their long sections into `references/` so the
  skills survive Claude Code compaction (skills re-attach cut at 20k
  characters); `executing-plans` drops its repeated Example Workflow; the
  issue/PR templates and `diagnosing-superpowers` ask for a human-written
  summary under 200 words.

## [2.18.0] - 2026-10-10

### Changed

- **Superpowers fork v6.4.2 → v7.0.0.** `brainstorming` is rebuilt from
  scratch — it draws out what you want with playback, matches the process to
  the work, and reviews the design through a builder check; upstream swaps
  `spec-document-reviewer-prompt.md` for `builder-check-prompt.md` plus a
  `server.cjs` literal-insert fix. `task-done` records silently-passing test
  commands, the `requesting-code-review` example survives skill arguments,
  `sdd-workspace` preserves a committed `.gitignore` and fixes Windows paths,
  the `systematic-debugging` example no longer prints secrets, and
  `using-superpowers` adopts upstream's `superpowers:` namespaced invocation
  (fork note re-applied: this bundle still invokes bare names).

## [2.17.2] - 2026-10-10

### Fixed

- **Preset drops removed delegation keys.** DSH 0.2.1-alpha.x removed `backgroundMode` from dsh-tool-subagent and the loop built-in cwd prompt variable; the `.dsh-plugin` base template states neither, and the working-directory service supplies the directory instead.

## [2.17.1] - 2026-10-09

### Fixed

- **`magento2-performance-audit` report header aligns with the content column.** The HTML report template and theme put the header text flush to the viewport edge while cards sat in a centered 1100px column, so the two drifted apart on wide screens. Header text now lives in `.header-inner` with the same `max-width` and side padding as `.container`; the gradient stays full-bleed.

## [2.17.0] - 2026-10-08

### Added

- **Maestro Creator preset** (`.dsh-plugin-creator/`): a second preset that combines the Creator tooling with the Maestro identity, with a spec covering its template.

### Changed

- **`govard-laravel` documents the sandbox database prerequisite.** A first sandbox deploy needs a database user with a password (created through the container, since root is refused to the deploy user) as well as `shared/.env`; confirmed by a full deploy, redeploy and rollback on a sandbox.
- **Govard skills follow the remaining open-issue fixes.** Remote snapshot location, `open admin` notice on Laravel and Symfony, `sandbox ssh -- <cmd>`, the profiler CSV on Magento.
- **Govard skills follow the sandbox verification fixes.** WordPress `--no-pii` now
  reads the prefix from `wp-config.php` and fails closed; `--db-backup` is a plain
  dump (Magento, WordPress without wp-cli); pulls skip out-of-tree symlinks unless
  `--resolve-symlinks`; `open` resolves the sandbox and `/wp-admin`; `snapshot
  restore` needs `-y` without a TTY; the sandbox key directory ignores itself.

### Fixed

- **`diagram-studio` verifier no longer passes broken Mermaid silently.** `scripts/verify-mermaid.mjs`
  returned `ok: true` for an unclosed bracket because the real parser was never
  loaded and the fallback only caught `A-->`. It now loads `mermaid` (with `jsdom`)
  when available and awaits its async `parse()` per block, reports
  `validator: "mermaid"` or `"heuristic"`, warns when it is only heuristic,
  catches unclosed flowchart brackets and unterminated strings, and gains
  `--require-parser` (exit 2 without a real parser).

## [2.16.0] - 2026-09-27

### Changed

- **Superpowers fork v6.4.1 → v6.4.2.** `writing-plans` now records the
  decisions an implementer cannot make alone — exact signatures, test names
  and assertions, the spec's values — instead of transcribing the code.
  "No Placeholders" becomes "What a Step Contains", step granularity is "one
  action with a checkable result" rather than "2-5 minutes", and self-review
  gains a proportion check that compares the plan's length to the spec's.
  Upstream deleted `writing-plans/plan-document-reviewer-prompt.md` (nothing
  referenced it). The fork's only local addition (the fork-provenance note in
  `using-superpowers/SKILL.md`) is preserved. Total: 32 skills (17 domain +
  15 process).

## [2.15.0] - 2026-09-22

### Fixed

- **A preset persona no longer interpolates `{{model}}`** — the DSH
  `0.1.7` legacy-preset compat layer validates the persona without a model
  in scope, so the token resolved empty and failed the whole preset mount.
  Replaced with a literal; the `{{cwd}}` suffix is unaffected. Pinned by a
  regression test in `preset-persona-row.spec.ts` (#79).

### Changed

- **Performance-audit skill feedback P1–P6** — define On DSH through the
  deferred tools list, use observed effort ranges, teach the `govard sh -c`
  quoting rule once in the toolbox skill, pin the `audit-data.json` sidecar
  schema, add a generic client-facing report variant, fix the brand-fixed
  lesson casing, require the full URL for dev and the full URI for clients,
  state native-tool preference as a capability, and neutralize the
  perf-audit skill content (#78).

## [2.14.0] - 2026-09-19

### Changed

- **Superpowers fork v6.3.0 → v6.4.1.** New `diagnosing-superpowers` skill
  (diagnose what went wrong in a session); `executing-plans` rebuilt with a
  Native inline-execution mode plus `task-start`/`task-done` helpers;
  `writing-plans` gains a Review Focus section; `brainstorming`,
  code-review, TDD and `subagent-driven-development` guidance updates;
  bundled scripts are now invoked through their interpreter; new upstream
  tool maps (`claude-code-tools.md`, `muse-tools.md`). The fork's local
  additions (`dsh-tools.md`, the fork-provenance note in
  `using-superpowers/SKILL.md`) are preserved. Total: 32 skills
  (17 domain + 15 process).
- **`diagram-studio` covers all 52 upstream ordinals** (`cathrynlavery/diagram-design`
  v2.6.32): 34 mapped to the 5 Mermaid grammars (6 verified, 28 unverified),
  18 in an Out-of-scope table with reasons, plus a behavior-first selection
  table and a sixth learning on semantic patterns.
- **Govard skills refreshed from the 09-13/19 govard delta.** Corrected
  stale spellings (`govard sandbox *`, `project orphans`, `varnish ban`,
  audit `lint/profiler/integrity`); documented `deploy plan --json`, the
  nested-only `remotes.<name>.deploy:` topology, the Magento
  `setup:db:status` migrate gate with resume verdicts, and `--remote` on
  `status|releases|unlock`; new `SANDBOX.md` rehearsal reference; new
  gateway, RabbitMQ UI (`:15672`), and remote-DB blocks with FAQ entries.

## [2.13.0] - 2026-09-14

### Added

- **Deployment sections.** `govard-toolbox` gains the base `## Deployment`
  reference — the read-only-first order (`plan` → `check` → `deploy`), each
  subcommand's capability requirement, build modes, the `--db-backup` boundary,
  recovery with `--resume`/`--from`, and the sandbox rehearsal flow — and
  `govard-laravel`, `govard-symfony` and `govard-wordpress` gain one section
  each with their recipe's steps, shared state, settings, sandbox lists and the
  trap that bites on a first deploy. The sections were corrected against the
  implementation by a read-only review. (#70)

### Changed

- The four Govard skill descriptions carry deploy trigger phrases, so they load
  on a deploy question rather than only on framework-command questions. (#70)

## [2.12.1] - 2026-09-13

### Fixed

- Migrate the persona row to prefix/suffix and restore standard parity (#68).

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/).

## [2.12.0] - 2026-09-11

### Added

- `govard-toolbox` gains a "Host Without Docker" section: `govard capabilities`
  for the derived command manifest, exit `3` / `CAPABILITY_MISSING` semantics,
  `--error-json` for the machine-readable envelope, doctor's
  required/severity/affects split with `--strict`, and
  `govard audit run --checks integrity` for container-free analysis. (#66)
- `review-in-worktree` Option 3 becomes a real tool path — `--checks integrity`
  runs on a bare worktree with no stack and no container — with the evidence
  boundary stated explicitly: integrity findings are not lint. (#66)

### Changed

- The four framework skills state the Docker requirement for stack commands and
  point at the container-free check; `magento2-linter` separates its own script
  exit-code table from Govard's capability-first contract. (#66)

### Security

- A new `tests/skill-contract.spec.ts` greps the documented contract markers, so
  an entry-point or exit-code change cannot land without the skill being updated
  in the same release. (#66)

## [2.11.1] - 2026-09-04

### Added

- `govard-magento` gains a "Unit Tests" lesson: run PHPUnit with
  `-c dev/tests/unit/phpunit.xml.dist --filter` (or bootstrap + direct
  module path), never bare at the Magento root, never the full suite in
  review, and capture status via `${PIPESTATUS[0]}` when piping.
  (#60)

## [2.11.0] - 2026-09-03

### Added

- DSH plugin materializes a second agent preset `maestro-skills-subagents` ("Maestro Skills + Subagents (Codex + Claude)") at startup: the same `.dsh-plugin/` template with `disabled: true` stripped from the `tool-subagent-codex` / `tool-subagent-claude-code` rows, so sessions started on that preset can delegate to the Codex and Claude Code subagent providers (gate `installSubagentPreset`, default on). The shipped template keeps both rows disabled; the variant stamp hashes the transformed bytes. (#56)

### Changed

- DSH preset materialize accepts per-file `transforms` on `materializePreset`, hashing the transformed content for upgrade decisions; `maestro-skills-subagents` is produced through them. (#56)

## [2.10.0] - 2026-09-01

### Removed

- The DSH Web restart skill moved out of this package into `@ddtcorex/dsh-maestro-supervisor` as `dsh-safe-restart`; the bundled `restart-dsh-web.sh` script and its test no longer ship here. For DSH Web restart guidance, use `dsh-safe-restart` / the supervisor's `dsh_web_restart` tool instead.

## [2.9.0] - 2026-08-31

### Added

- `govard-toolbox`: add `govard verify` 5-phase executable harness reference (`references/verify.md`, 56 items P1 7 · P2 14 · P3 15 · P4 12 · P5 8, `When isMagento2` → 46 for Laravel/Symfony/WordPress, gates `P4-08` + `--allow-destructive`, `~/.govard/verify-runs/`, `--plan`/`--json`/`--phase`/`--project` flags, `DetectFramework` fallback). Checklist markdown template removed — `govard verify` is the single source. (#51)

### Changed

- `govard-toolbox` + `magento2-linter`: `magelint` → `glint` only (`govard-magelint` `ghcr.io/ddtcorex/govard-magelint` → `govard-glint` `ghcr.io/ddtcorex/govard-glint`, `docker/audit/bin/magelint` kept as symlink). (#50)

## [2.8.1] - 2026-08-30

### Changed

- `govard-toolbox`: sync `lint-jobs` default `2` → `min(nproc,4)` (4 on 12-core, clamped `2–8`) and `scope diff` filtering via `diff-files.txt` mounted as `GOVARD_LINT_DIFF_FILE` (`php/phtml` under target, `vendor/generated/var/pub/media` excluded, empty diff short-circuits as `passed` with `diff-empty` cache) to match `govard` PR #198 (`df1723a` `af9271e`) — quick diff now `3–5s` for 1 file vs `9m` full scan.

## [2.8.0] - 2026-08-30

### Fixed

- `preset` (`maestro-skills` DSH preset): sync `agent.cordis.yml` persona `11→17` domain skills (`magento2-*, govard-*, php-dev-core, maestro-design, diagram-studio` + `Laravel, Symfony, WordPress, generic PHP`) and comment `25→31` skills to match `README 31 (17+14)` and `govard 1.67` 4-framework matrix; `preset.yml` description sync `Laravel → Laravel, Symfony, WordPress, generic PHP`. Fixes review preset staleness that left WP/Laravel/Symfony MRs on `generic` profile.

### Changed

- 5-way version bump `2.7.0` → `2.8.0` (`package.json`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` `metadata.version` + `plugins[0].version`, `.codex-plugin/plugin.json`) for DSH host reload.

## [2.7.0] - 2026-08-29

### Added
- `govard-toolbox`: distill `2026-08-29` bulk-verify lessons — `--timeout auto` (default `90s–30m` framework-aware: `80ms`/`70ms`/`20ms` per-file, `15m` floor for `wordpress`/`magento2` → `22.5m` auto) and **toolchain & image verification** after `make build` (check `ContextDigest` SHA256, `WPCS 3.4.1`+`Symfony 3.16.0` bundle, `RestrictedCodeSniff` patch, `ENTRYPOINT` `commit --change`, lock cleanup, `global==bin` parity). Prevents `cancelled`/`infra_error`/`PSR12 fallback` on large `wordpress`/`magento2`.

### Changed
- 5-way version bump `2.6.0` → `2.7.0` (`package.json`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` `metadata.version` + `plugins[0].version`, `.codex-plugin/plugin.json`) synced with `govard 1.67.0` bulk-verify hardening.

## [2.6.0] - 2026-08-29

### Added
- `maestro-design` skill — Tailwind + shadcn/ui + Radix design system, Figma→code hybrid, 15 curated styles, 12 industry rules, Design System Box, MASTER.md persist, 8-point checklist. Four references: `tokens` (color/typography/spacing/radius/shadow), `components` (15 primitives + composition), `figma-workflow` (auto-layout→flex/grid, variants→props), `a11y-motion` (WCAG 2.2, resilient UX, motion). Pure markdown, no Python.

### Fixed
- `govard-laravel`: restore 661w (keep audit 2-line + Artisan full), fix `--provider govard` → `--lint-provider govard` typo line 39; `govard-symfony` 661w keep + same flag fix; `govard-wordpress` 770w keep Bedrock `web/wp` note in `## WP-CLI` + flag fix — all 3 declare `depends: [govard-toolbox, php-dev-core]` and delegate generic PHP audit to `php-dev-core`.
- `php-dev-core`: keep 1327w, delegate note intact, fix 4 `govard audit run --checks lint --provider govard` → `--lint-provider govard` occurrences (PHPCS/PHPStan/Verification Checklist) plus `references/coding-standards.md`.

### Changed
- `govard-toolbox`: add 4-framework audit matrix (Laravel `PSR12`, Symfony `Symfony`, WordPress `WordPress`, Magento2 `Magento2`) with detection markers, PHP `8.1`–`8.4`, PHPStan level `5`, `phpcs`+`phpstan`; expand `## Audit` intro to cover all 4 frameworks and document `--lint-provider govard` native (alias `--provider` deprecated).
- `magento2-frontend-dev`: add hybrid Hyvä/Luma gating — `composer.json` `hyva-themes/*` + `theme.xml` `Hyva/*` check, dual-stack `luma_child` → frontend-dev vs `hyva_*` → `hyva-dev` (hybrid dual-stack example).
- `magento2-hyva-dev`: add Tailwind v4 `hyva.config.json` CSS-based config + Alpine gating (`@source`/`tailwind.include`/`exclude`, `hyva.config.json` silent no-op on v3, verify `web/tailwind/package.json` major), hybrid dual-stack note.
- `magento2-linter`: keep Govard-Native gate (`govard audit run --checks lint` is real gate, bare `vendor/bin/phpcs`/`phpstan` is pre-check only).
- `README.md`: domain skills `11` → `17` (31 total = 17 domain + 14 superpowers), list Symfony/WordPress/PHP plus `diagram-studio`.
- 5-way version bump `2.5.0` → `2.6.0` (`package.json`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` `metadata.version` + `plugins[0].version`, `.codex-plugin/plugin.json`) + `tsc` build `lib/index.js`.

## [2.5.0] - 2026-08-29

### Added
- `php-dev-core`: Generic PHP foundation skill (PSR-12/Composer/PHPStan/Security) — 5 pillars (Coding Standards, Composer, Static Analysis, Security, Testing) with 3 references (`coding-standards`, `security-best-practices`, `architecture-patterns`), `depends: [govard-toolbox]`. Downstream `govard-laravel`, `govard-symfony`, `govard-wordpress` delegate generic PHP audit to `php-dev-core` and declare `depends: [govard-toolbox, php-dev-core]`; `govard-toolbox` and `magento2-dev-core` add cross-ref. — feat(skills): add php-dev-core

## [2.4.2] - 2026-08-28

### Fixed
- DSH Web restart skill (`restart-dsh-web.sh`): three live-incident fixes from a single 2026-08-28 systemd-managed `dsh-web` session — (1) `resolve_tree()` no longer climbs past a `systemd --user` ancestor into the manager's own PID, which previously sent it `SIGTERM` and tore down every user unit (dsh-web, dsh-web-supervisor, keepalive) instead of just dsh-web; (2) when `systemctl --user is-active dsh-web.service` is true, stop/start goes through `systemctl --user stop`/`start` instead of raw `kill`/`nohup pnpm`, since a raw `kill -TERM` on a `Restart=always` unit's MainPID looks like a crash and races systemd's own auto-relaunch for the port; (3) the post-launch health poll now accepts HTTP 401 (browser-token auth, healthy since DSH 0.1.2) instead of only 200, so it stops spinning the full 90s timeout on an already-healthy service.
- DSH Web restart skill: `check_dangling()` scans sessions for an open `turn/start` without a matching `turn/end` within the last 5 minutes and waits up to 30s (or aborts unless `--auto`) before stopping the process tree, preventing torn Zstandard frames when a restart lands while tools are still running.
- DSH Web restart skill: writes `~/.dsh/.supervisor/planned-restart` right before stopping the process tree (removed on every exit path via `trap`) so `dsh-web-supervisor`'s health poll can distinguish an intentional restart from a crash instead of racing its own rollback against this script.
- CI: pass `pnpm-version: ""` to the reusable `node-plugin.yml` workflow — its default `'11'` collided with this repo's `packageManager: pnpm@11.7.0` pin (`ERR_PNPM_BAD_PM_VERSION`), failing CI on `master` itself regardless of any in-flight PR.

### Changed
- DSH Web restart skill docs: forbid an agent from self-restarting `dsh web` and require an explicit human handoff before the guarded `--confirm` run.

## [2.4.1] - 2026-08-28

### Fixed
- Release workflow `pnpm-version` empty `""` required `packageManager` and broke with `Multiple versions`; set `pnpm-version: "11"` explicitly to match CI `verify` workflow (`pnpm/action-setup@v4` `version: 11`).

## [2.4.0] - 2026-08-28

### Added
- `magento2-performance-audit`: **Branch & Env Gate** (`Step 0` `branch?:string` `scope?:quick|deep` `git fetch --all --prune → rev-parse → checkout -f → pull --ff-only` `Skipped: local diverged`, interactive `ask_user_question` when `On DSH` undefined) + `govard status → env up ~11s + curl 200 verify` before infra, and **host-first discovery `5s` max** (`host curl --max-time 5 --connect-timeout 3` primary `On DSH host curl / Otherwise container curl` fallback `Skipped: container cannot resolve *.test proxy` + `Skipped: no 200 URL`) with `table_prefix` (`app/etc/env.php`/`SHOW TABLES LIKE '%url_rewrite'` `<prefix>` placeholder) and `is_active` adaptive (`information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='<prefix>catalog_category_entity' AND COLUMN_NAME='is_active'`, `DATABASE()` not hard-coded `magento`) for `quick ≤15s deep ≤30s`, `quick 3 pages Skipped per-page` vs `deep 7 pages 7 details mandatory` preserved, `reliability > tốc độ tối đa` `quick 3–5m/deep 8–12m` stable `fix hết 1 lượt` `5` groups verified on `example-project` `develop 543e46c24 Already up to date` `7×200 160–376 QUERY`.

## [2.3.0] - 2026-08-27

### Added
- `diagram-studio`: Hybrid Mermaid + editorial HTML studio for 5 diagram types (flowchart/sequence/class/er/state) — GitHub-native Mermaid + optional self-contained HTML+SVG for client decks. Editorial discipline from `cathrynlavery/diagram-design` (density 4/10, accent 1-2 via `classDef focal fill:#eb6c36`, no shadows, rx:6). Audience Rules (team: svg+pre+tokens vs client: svg only) + deck layout tokens (header 16px/1.6). 2-layer cluster header fix: `init padding 24/rankSpacing 60` + spacer `padRuntime` + SVG `y+16/8` per cluster (never CSS `span {padding}`), vertical 2156×4109. Verification via `packages/dsh-maestro-diagram` (`mermaid_verify`/`mermaid_drift`).

### Fixed
- `diagram-studio` tests now vitest-compatible (pressure 0 tests + verify-cli ENOENT/process.exit) — CI 30/30.

## [2.2.1] - 2026-08-26

### Added
- DSH Web restart skill: a portable DSH Web restart skill with a bundled,
  `--confirm`-guarded helper. It classifies static, client, and host changes;
  requires preflight/dry-boot guidance; and supports a non-mutating
  `--dry-run` process-tree inspection.

### Changed
- The DSH restart procedure is now distributed entirely through the package;
  no workspace-local skill or machine-specific restart script is required.

## [2.2.0] - 2026-08-25

### Added
- Govard v1.64.0 audit sync (verified on reference Magento 2 project (Apache, 2.4.8-p4, 3.2G media)):
  - `govard-toolbox`: Audit gateway — `govard audit run --checks lint` streams live like `vendor/bin` (TTY colorized + uncapped, piped capped), `json` stays single object for agents; `--mode` validates early (`auto`, `project`, `module_in_project`, `standalone`); resilient per-image pulls (`--ignore-buildable`); stale `diagnostics` lease recovery; 7-page manual audit cost 2.5-3 min with `timeout 300` + trap (keep all 7, don't sample fewer).
  - `magento2-linter`: Document `--format text` vs `json` streaming/color and non-zero exit still renders.
  - `magento2-performance-audit`: Detail Govard-native `profiler` lease/`Accept: text/html`/`artifacts/profiler/profile.csv` SHA, and keep 7 pages with 300s trap.
  - `per-page-type-audit`: Expected 50k queries/page (16-26s each on reference project) and stale lock trap.

### Verified
- lint reference module 1.6s/1.1s warm (56 findings, `media-guard` 2ms), `profiler` 11.3s PASSED with `profile.csv`, `--mode` typo reports valid modes, `pub/media` 0 PHP, site 200 after restore.

## [2.1.0] - 2026-08-23

### Fixed
- Plugin-mode skill descriptions: YAML block scalars now parse, so all domain
  skills expose their real trigger text through the DSH skill catalog.
- `govard-laravel` / `govard-magento` command samples route host-side through
  `govard tool` instead of nesting Govard inside the container shell.

### Added
- `review-in-worktree` skill for running Govard workflows against detached
  review worktrees.
- `dsh` declared in every domain skill's compatibility list, enforced by a
  catalog drift-guard test suite.

## [2.0.0] - 2026-08-22

### Added
- **Forked the complete superpowers process-skills library (14 skills) from
  [obra/superpowers](https://github.com/obra/superpowers) v6.3.0** into
  `skills/`: brainstorming, dispatching-parallel-agents, executing-plans,
  finishing-a-development-branch, receiving-code-review,
  requesting-code-review, subagent-driven-development, systematic-debugging,
  test-driven-development, using-git-worktrees, using-superpowers,
  verification-before-completion, writing-plans, writing-skills. MIT license;
  attribution in the new `THIRD-PARTY-NOTICES.md` (license text retained as
  the MIT license requires). The bundle is now 25 skills: 11 domain + 14
  process.
- `skills/using-superpowers/references/dsh-tools.md` — DeepSeek Harness tool
  mapping (the fork's only body-level addition), plus a DSH row in the skill's
  Platform Adaptation list and a fork-provenance note in `using-superpowers/SKILL.md`.
- `scripts/sync-superpowers.sh [ref]` — refreshes the fork from upstream while
  preserving the local additions, for review-before-commit syncing.
- **The DSH Cordis plugin now materializes its agent preset itself**: on every
  boot it copies `.dsh-plugin/{preset.yml,agent.cordis.yml}` into
  `~/.dsh/.agent-presets/maestro-skills/` (opt-out: `installPreset: false` in
  the plugin row's config), so `dsh plugin --profile web add
  github:ddtcorex/maestro-skills` is a complete install — install.sh is no
  longer required on DSH and remains for loose (non-plugin) skill files.

### Changed
- **BREAKING: renamed the plugin from `agent-dev-skills` to `maestro-skills`
  everywhere**: npm `@ddtcorex/maestro-skills`, Claude/Codex plugin name
  `maestro-skills`, installer cache `~/.maestro-skills`, env prefix
  `MAESTRO_SKILLS_*` (legacy `AGENT_DEV_SKILLS_*` still honored as fallback),
  DSH preset id `maestro-skills`, GitHub repo `ddtcorex/maestro-skills` (old
  URLs redirect after the GitHub rename). Individual skill names are
  unchanged, so `depends:` chains and downstream exact-name consumers (e.g.
  the review pipeline's magento2 profile) keep working; bump to 2.0.0 because
  the install command and package name changed.
- DSH agent preset renamed from **"Govard Master"** to **"Maestro Skills"**;
  its persona now names the full 25-skill library and mandates the
  process-first workflow (brainstorming before creative work,
  systematic-debugging on bugs, verification-before-completion before
  claiming done).
- `install.sh` targets `github.com/ddtcorex/maestro-skills`, caches to
  `~/.maestro-skills`, and installs the preset to
  `~/.dsh/.agent-presets/maestro-skills/`.

## [1.0.6] - 2026-08-21

### Fixed
- Cordis plugin install chain for git-source installs (`dsh plugin add github:ddtcorex/agent-dev-skills`): added a `prepare` script (`tsc`) so the package builds `lib/` itself on install — a git install fetches sources only and never runs `build`, so the declared entry `lib/index.js` did not exist (found in awesome-dsh-plugin#2165 review). pnpm ≥ 10 users allow the build once via `allowBuilds` in the profile's `pnpm-workspace.yaml`; `dsh plugin` prints the exact key on first add.
- `cordis.patch.yml` insert row now names `@ddtcorex/agent-dev-skills` instead of the bare `agent-dev-skills`: the loader imports the row's `name` as a Node specifier, and no package named `agent-dev-skills` exists — the bundle layer could never have loaded even with `lib/` built.

### Changed
- Renamed the DSH Web GUI Agent Preset from `"Govard Dev Agent"` to `"Govard Master"` (`preset.yml`; installer output and README updated to match).

## [1.0.5] - 2026-08-20

### Changed
- `magento2-linter` now points at Govard's native `govard audit run` (project/module_in_project/standalone target-mode resolution, native PHP-matrix policy, `--lint-provider` for optional external gates) as the authoritative Magento lint workflow, replacing a vendor CI wrapper script as the primary gate. `magento2-code-review`, `govard-magento`, and `govard-toolbox`'s command reference now link to that authority instead of duplicating its PHP-matrix/provider policy. Depends on [ddtcorex/govard#151](https://github.com/ddtcorex/govard/pull/151) (merged, released through `v1.63.0-beta.5`).
- Documented previously-missing `--allow-lint-ssh-agent` and `--lint-jobs` flags, and corrected the PHP 8.0 support policy (real for `project`/`module_in_project`, with a toolchain-version caveat) and the `--lint-provider <name>` invocation form (no separate `--provider` flag) against the real shipped CLI.

## [1.0.4] - 2026-08-20

### Fixed
- DeepSeek Harness (DSH) submission gate: `package.json` declared `"dsh.bundle": true` as a
  flat key, which the awesome-dsh-plugin CI check does not recognize — it reads the nested
  `dsh.bundle.patch` path. Added the missing root `cordis.patch.yml` and switched the manifest
  to `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`, matching the shape the Cordis
  plugin loader (and the submission gate) actually expects. `src/index.ts`'s skill-provider
  bundle and the `.dsh-plugin/` Agent preset were already real and functional — only the
  manifest wiring was wrong.

## [1.0.3] - 2026-08-18

### Changed
- Renamed DeepSeek Harness Agent Preset from `"Agent Dev Skills (Govard & Frameworks)"` to `"Govard Dev Agent"`.

## [1.0.2] - 2026-08-18

### Changed
- Standardized marketplace publisher scope to `ddtcorex` across Claude Code (`.claude-plugin/marketplace.json`) and Codex CLI (`.agents/plugins/marketplace.json`).
- Updated plugin install command syntax to `agent-dev-skills@ddtcorex` across all documentation.
- Replaced all remaining `dev-skills-hub` references with `agent-dev-skills` in CHANGELOG.md and CLAUDE.md.

## [1.0.1] - 2026-08-18

### Changed
- Standardized marketplace publisher scope to `ddtcorex` across Claude Code (`.claude-plugin/marketplace.json`) and Codex CLI (`.agents/plugins/marketplace.json`).
- Updated plugin install command syntax to `agent-dev-skills@ddtcorex` across all documentation.

## [1.0.0] - 2026-08-18

### Added
- DeepSeek Harness (DSH) Cordis Plugin support (`@ddtcorex/agent-dev-skills`).
- DeepSeek Harness Agent Preset `"Govard Dev Agent"` (`.dsh-plugin/`).
- `--target dsh` support in `install.sh` to install both skills and DSH Agent Preset.

### Changed
- Rebranded repository to `agent-dev-skills` (`@ddtcorex/agent-dev-skills`).
- Expanded project scope to Universal AI Agent Development Skills Hub centered around Govard environment orchestration and supported web frameworks (Magento 2, Laravel, etc.).
- Updated plugin manifests across Claude Code, Codex CLI, OpenCode, GitHub Copilot, and DeepSeek Harness.

## [0.4.16] - 2026-08-15

### Changed
- `magento2-performance-audit`: tightened query-profiling guidance to the hub's lesson budget.
  It now requires request-scoped, multi-line trace parsing; comparable URL/context baselines; and
  evidence-based classification of repeated SQL as core, customization-triggered, or
  customization-amplified. Includes the Magento bundle-price attribution guardrail.

## [0.4.15] - 2026-08-14

### Added
- `magento2-performance-audit`: `references/database-query-profiling.md` documents a
  core-Magento pattern where `catalog_product_entity_tier_price`/`catalogrule_product_price`
  fire once per displayed product on category pages, traced initially (wrongly) to a
  project's own pricing plugin — the plugin is structurally identical to core's own
  `BasePrice::getValue()`. The real mechanism: `Layer\Category\CollectionFilter`'s default
  `addFinalPrice()` sets `tier_price` to a scalar/`NULL` from the price index, which fails
  `TierPrice::getStoredTierPrices()`'s `is_array()` check regardless, and
  `catalog_rule_price` isn't in that join's columns at all. Confirmed on a vanilla install
  (same scaling, 9–24/page) — the count gap was `catalog/frontend/grid_per_page` being
  ~2x, not a code difference. Includes the "diff an `around` plugin against core before
  naming it root cause" rule and the `hasData()`-based batch-load fix.
- `magento2-performance-audit`: `references/code-level-patterns.md` adds two short
  false-positive callouts to the existing N+1/collection-counting patterns (a `Form`
  vs. `Grid` DataProvider matching the N+1 grep is usually one row, not a scaling bug; a
  `count($collection->getItems())` after an earlier `foreach` on the same instance is
  free, not a live query) and a new "Batch-Preload Plugins Must Stay FPC-Safe" section —
  any `SessionManagerInterface`-backed session (customer, checkout/quote, not just
  customer group) read inside a batch-preload plugin on a listing block risks starting a
  session for anonymous FPC-cached traffic; read `Http\Context` instead, the same
  Vary-cookie signal core's own FPC-safe price code uses.

### Fixed
- The first draft of both entries above ran long (884 words prose vs. this hub's ~170–220
  word house style for a single lesson) — cut narrative restatement of the correction,
  kept the mechanism, the two verification checks, and the fix code.

## [0.4.14] - 2026-08-13

### Changed
- `magento2-performance-audit`, `magento2-dev-core`: tightened the two lessons added in
  0.4.13. Both ran 3-4x longer than this hub's own established "on one real audit" callout
  length (measured: 771 and 551 words vs. the ~170-220 word house style elsewhere in the
  same files) — cut the repeated restatements, kept the mechanism, table, grep, and fix
  code. The `magento2-dev-core` entry also named two specific third-party vendor extension
  classes (`Magento\PageBuilder\...`, `Smile\ElasticsuiteVirtualCategory\...`) as if any
  reader should expect to find exactly those two on their own project — genericized to the
  behavior pattern (a stock/category filter plugin, a search-condition filter plugin) since
  the lesson is "audit whatever plugins your project actually has," not "expect these two."
  Confirmed via `grep` across every skill's markdown that no other vendor-specific FQCN or
  project name leaked in elsewhere in the hub.

## [0.4.13] - 2026-08-13

### Added
- `magento2-performance-audit`: `references/database-query-profiling.md` documents a
  core-Magento pattern where `catalog_product_super_link` lookups
  (`Configurable::getParentIdsByChild()`) repeat 48–316×/page on a catalog with zero
  configurable products. Tracing call stacks (not just the query shape) showed the waste
  actually comes from **two unrelated core plugins converging on the same resource-model
  method** — `Magento\Weee\Plugin\Model\ConfigurableVariationAttributePriority` (89% of
  calls, gated by `tax/weee/enable`, unrelated to configurable products at all) and
  `Magento\ConfigurableProduct\Model\Plugin\ProductIdentitiesExtender` (11%, always
  active). Confirmed empirically that toggling `tax/weee/enable` on vanilla Luma sample
  data reproduces the same waste (0 → 1 wasted call/product), proving it's core behavior,
  not project-specific. Documents the frame-#4 grep to get the full caller distribution
  before attributing a fix to just the first plugin traced, and the project-level
  `aroundGetParentIdsByChild()` fix (request-memoized "has configurable products" check,
  patched at the resource-model boundary so it covers every current and future caller).
- `magento2-dev-core`: `references/architecture-patterns.md` documents a plugin-ordering
  hazard under Plugins (Interceptors) — a batch-prefetch plugin that forces early
  collection load (`afterCreateCollection` calling `getItems()`) shipped safely on a
  project-owned leaf class (grep confirmed no other plugin on it), but registering the
  same kind of plugin on the shared core `Magento\CatalogWidget\Block\Product\ProductsList`
  to cover other widgets too meant two real vendor plugins already there
  (`Magento\PageBuilder\...\ProductsListPlugin` sortOrder=1, `Smile\ElasticsuiteVirtualCategory\...\ProductsListPlugin`
  sortOrder=100) would have had their stock/category/virtual-category filters silently
  dropped sitewide without an explicit higher `sortOrder`. Documents the grep to run
  before registering any side-effecting plugin on a class not owned by the project, and
  the rule of thumb for setting `sortOrder` once other plugins are found.

## [0.4.12] - 2026-08-13

### Added
- `magento2-performance-audit`: `references/report-template.md` now requires a
  **Per-Page Query Detail** section — the complete, unfiltered normalized-query
  breakdown for every captured page — as a standing part of every
  database-profiling report, not just the >5-threshold Repeated Query Shapes
  table. Cross-referenced from `SKILL.md`'s Workflow step 9 and from
  `database-query-profiling.md` so it isn't only produced when a user happens
  to ask for it.
- `magento2-performance-audit`: a fifth capture-integrity habit in
  `database-query-profiling.md` — a single homepage warmup does not warm every
  sample page. A real audit saw the same category page read 321, then 676,
  then 320, then 236 queries across separate passes (cron/daemons ruled out);
  isolating the page showed each distinct URL pays its own first-visit cold
  cost after `cache:flush` (layered-nav attribute metadata, category-specific
  EAV lookups) independent of what else was visited first — visiting the
  homepage first never pays it on a category/product page's behalf.
  `per-page-type-audit.md`'s capture loop now warms each URL individually
  right before its own real capture, and re-runs the full 7-page pass a second
  time to confirm exact reproducibility.
- `magento2-performance-audit`: fixed the `base_url` verification habit in
  `database-query-profiling.md` — checking `core_config_data` directly can
  report a value the application isn't actually using, since Magento resolves
  config through a precedence chain (env vars → `app/etc/env.php` locked
  config → DB → `config.xml` defaults) and a locked/overridden `base_url`
  silently wins over the DB row. Use `bin/magento config:show
  web/unsecure/base_url` instead, which resolves the same chain a real
  request does.
- `magento2-performance-audit`: `per-page-type-audit.md`'s page-selection
  queries (section 0) now open with a table-prefix check before any SQL —
  every bare table name in that file (`catalog_category_product`,
  `catalog_category_entity`, `url_rewrite`, etc.) assumed no `db.table_prefix`
  configured in `app/etc/env.php`, which fails loudly on a prefixed install.
  Doesn't apply to `database-query-profiling.md`'s MySQL system-variable
  checks or to `EXPLAIN`ing already-captured SQL, since that SQL already has
  the real prefix baked in. Swept the rest of the plugin for the same gap and
  fixed the two other spots found: `infrastructure-checks.md`'s
  `cron_schedule` freshness check, and a `core_config_data` example in
  `govard-magento/SKILL.md` that had hardcoded an `m2_` prefix as if it were
  universal (it isn't — it depends on that specific install). Also annotated
  `govard-toolbox/SKILL.md`'s generic query example, which is framework-agnostic
  and can carry a Magento/WordPress/etc. prefix depending on the project.

## [0.4.11] - 2026-08-13

### Added
- `magento2-performance-audit`: a fourth capture-integrity habit in
  `database-query-profiling.md`, alongside the existing HTTP-status/UA/base_url
  warnings — don't trust a query-count reading that looks like an outlier,
  especially the first page captured right after `cache:flush`/the warmup
  request. A real audit saw the homepage read 875 queries on the first pass
  (four shapes — `store.*`/`store_group.*`/`store_website.*`/`SET NAMES` —
  each repeating ~210 times), which never reproduced across 4 independent
  re-captures; the likely cause was the *previous* request's shutdown-time log
  write landing after the log was truncated for the next capture. The
  project-baseline paragraph in the same file now points back at this check
  before a number is recorded as a baseline.
- `magento2-performance-audit`: `per-page-type-audit.md` step 0 now checks
  category `is_active` alongside the existing product redirect/website-assignment
  checks — a disabled category still has real `catalog_category_product` rows
  and a resolvable `url_rewrite`, so it looks like a valid small/medium/large
  sample right up until the request 404s.
- `magento2-performance-audit`: `SKILL.md` now distinguishes a scoped ask (the
  user's own words name one specific audit category, e.g. "just check the
  MySQL query count") from an unscoped one ("audit performance", "review this
  project") — the former runs only that category and states the reduced scope
  explicitly in the report; the latter still requires all 9 Workflow steps,
  unchanged. Added as a row in the shortcut-rationalization table to keep
  legitimate scoping distinct from silently dropping steps.

## [0.4.10] - 2026-08-13

### Added
- `magento2-linter`: the same "try `composer install` before concluding
  coverage is blocked" habit added for phpcs's `installed_paths` in 0.4.9
  now also documented for PHPStan — a diff that adds a new `composer.json`
  require reports every method on the unresolved class as undefined,
  identical in appearance whether the package genuinely needs live
  private-repo credentials or is already sitting in `composer.lock`/the
  local Composer cache from a prior install elsewhere in the same
  environment. Run `composer install` first; only report PHPStan coverage
  as blocked if it actually fails or prompts for credentials you don't
  have.
- `magento2-linter`: a new callout under "PHPStan Output" on
  `Call to an undefined method Vendor\Class::setFoo()/getFoo()` as a
  distinct, common false-positive class — almost every Magento Block/Model
  extends `DataObject`'s magic `get*`/`set*`/`has*`/`unset*` accessors,
  which PHPStan can't see without `bitexpert/phpstan-magento`. Documents
  the actual technique for telling a real bug from this noise: look for a
  working precedent of the exact same method on the exact same class (or a
  clearly-related sibling) elsewhere in the codebase. Includes a real
  worked example from a live review — one such finding was the legitimate
  magic-accessor pattern (confirmed via a working vendor precedent), a
  second, superficially identical-looking finding on an unrelated method
  name was a real, previously-undetected bug (no precedent existed on that
  class's actual ancestor chain — it silently returned empty instead of
  throwing).

## [0.4.9] - 2026-08-13

### Fixed
- `magento2-linter`: retracted the previous release's `magelint --path=`
  guidance for in-project `app/code/Vendor/Module` targets — it shipped
  without actually being run, and is wrong. Verified by reading the real
  `magelint` script: `--path` still requires `composer.json` to exist
  *directly at* that path (no "mount the project root, scope the lint
  target to a subdirectory" mode exists), and once resolved, the whole
  `PROJECT_PATH` gets rsync'd and linted as one unit — there's no
  further subdirectory scoping inside the tool. "In-Project `app/code/`
  Modules" in `magento2-linter/SKILL.md` now documents the actual options
  (bare `phpcs`/`phpstan` scoped to the module using the project's own
  installed tools; a full-project unscoped `magelint` run; or a hand-built
  synthetic `composer.json` for real per-module isolation) instead.

## [0.4.8] - 2026-08-13

### Added
- `magento2-dev-core`: a new "XML Config Merging: Per-File vs. Merged
  Schema" section in `references/architecture-patterns.md` — many Magento
  config readers validate a single file against a lenient per-file schema
  (e.g. Magento_Widget's `widget_file.xsd`, where `class` is optional) and
  only the fully merged config against the stricter merged schema (`class`
  required in `widget.xsd`). Documents how to tell which schema actually
  applies before flagging a missing "required" attribute as a break.
- `magento2-dev-core`/`magento2-code-review`: new `M2-ARCH-008` code
  (two or more modules declaring `<preference>` for the same class/
  interface — silently resolved by merge order, no `sortOrder` arbitration
  the way plugins have). `plugin-observer-conflict-check.md` (now titled
  Plugin/Observer/**Preference** Conflict Check) gained a "Find other
  preferences for the same class/interface" grep step alongside its
  existing plugin/observer checks.
- `magento2-code-review`: `theme-audit-checks.md` section 1 now also
  detects CSP vs. non-CSP Hyvä (`Hyva/default-csp` vs. plain
  `Hyva/default`/`Hyva/reset`) and whether the CSP view-model mechanism is
  actually wired up (real class in `vendor/hyva-themes/*`, `hyvaCsp`
  assigned via a layout `viewModel` argument somewhere) — not just
  Hyvä-vs-Luma. A missing `registerInlineScript()` call on a theme with no
  working CSP mechanism is now a non-finding instead of `M2-SEC-010`;
  `scope-modes.md`'s PR/MR-scope static check references the same gate.
- `magento2-linter`: guidance for in-project `app/code/Vendor/Module`
  targets (as opposed to standalone Composer packages) — mount/run a CI
  wrapper like `magelint` from the project root and scope the actual lint
  target with its own path flag (e.g. `--path=app/code/Vendor/Module`)
  instead of trying to isolate the module directory alone, which fails
  immediately with no `composer.json` to install against.
- `magento2-linter`: a troubleshooting note for `phpcs --standard=Magento2`
  failing with "Referenced sniff ... does not exist" — check
  `composer.lock` before concluding the dependency is missing; if it's
  already resolved there, a plain `composer install` (safe/idempotent,
  `Nothing to install, update or remove` is the expected outcome) often
  fixes it by re-running the package's `installed_paths` registration
  script.

## [0.4.7] - 2026-08-13

### Added
- `govard-magento`: `govard tool magerun config:store:get` (cross-scope config
  lookup) added to the Configuration section, and a new **Diagnostics**
  section (`sys:check`, `sys:info`) — both additions alongside the
  existing `bin/magento` commands, nothing replaced.
- `magento2-hyva-dev`: the manual "test in browser, check console for CSP
  errors" Verification step is now a **CSP Console Check** subsection —
  Chrome DevTools MCP's `list_console_messages` preferred when connected,
  the manual browser check kept as a complete, documented fallback.
- `magento2-code-review`: GitHub MCP (`pull_request_read`,
  `pull_request_review_write`, `add_comment_to_pending_review`) added as
  the preferred remote-fetch mechanism for GitHub PRs — including posting
  findings back as inline PR comments instead of only printing a report.
  `gh pr diff`/`glab mr diff` remain the complete fallback for GitHub
  without MCP and for GitLab targets.
- `README.md`: a prominent note (right after the intro paragraph) that
  this skillset works best paired with
  [Govard](https://github.com/ddtcorex/govard), with its one-line install
  command, plus a list of the other soft dependencies individual skills
  assume (n98-magerun2, PHPCS/PHPStan/PHPMD and magento/security-package
  Composer packages, Node/npm, Playwright, Chrome DevTools MCP, GitHub MCP).
- `magento2-dev-core`/`magento2-linter`: a new `M2-STYLE-xxx` code band in
  `severity-and-codes.md` for PHPMD's own finding categories (complexity,
  length, parameter count, unused code, naming) — previously PHPMD findings
  had no code to map to, forcing `magento2-code-review` reports to leave
  them unmapped.
- `magento2-code-review`: PR/MR scope no longer skips performance/theme
  checks entirely — a new "Performance/theme checks by scope" section in
  `references/scope-modes.md` always runs the static, file-scoped subset
  (code-level performance-pattern greps, Customer Data rule reads, CSP
  nonce/pattern check, Alpine hydration-root count) at PR/MR scope, and
  requires the Coverage note to name which live/infra checks (per-page
  audit, Core Web Vitals trace, Tailwind/RequireJS bundle-size regression,
  etc.) were skipped and why. Project/module/theme scope keep the full
  live/infra checks as before.

### Fixed
- `magento2-linter`: "Interpreting Results" now warns that real PHPCS/
  PHPStan/PHPMD output on PHP 8.4+ commonly includes PHP-8.4-compatibility
  deprecation noise the clean example output doesn't show, and instructs
  checking the actual exit code (`echo "EXITCODE:$?"`) instead of judging
  success/failure by output shape alone.
- `magento2-security-scan`: added a "scope boundary" note — Authentication
  & Authorization, Data Exposure, and CSP Configuration are environment-
  level checks (not file-scoped), run once per audit at project/module/
  theme scope and skipped entirely at PR/MR scope; previously undocumented,
  leaving this to be decided ad hoc per review.
- `magento2-dev-core`: `M2-ARCH-004` ("Raw SQL outside a ResourceModel") now
  explicitly excludes a deliberate, isolated batch-read query used to fix
  an N+1 pattern (the same thing `M2-PERF-001` asks for) — previously the
  taxonomy had no way to distinguish that from careless raw SQL.

## [0.4.6] - 2026-08-12

### Added
- New skill `magento2-code-review`: orchestrates a PR/MR, module, theme, or
  full-project review across the existing QA trio (`magento2-linter`,
  `magento2-security-scan`, `magento2-performance-audit`) and
  `magento2-dev-core`, at one of four scopes (full path, explicit file list,
  local `git diff`, or remote `glab mr diff`/`gh pr diff` fetch — the last
  one explicitly limited to text-pattern checks, since PHPStan/PHPMD need a
  real checkout). Adds a plugin/observer conflict check
  (`references/plugin-observer-conflict-check.md`) and theme-scope routing
  for Hyvä and Luma (`references/theme-audit-checks.md`), including three
  checks that existed nowhere before: Tailwind bundle-size regression,
  Alpine hydration-root count, and RequireJS/LESS output-size regression.
- `magento2-dev-core`: new shared `references/severity-and-codes.md` — a
  Critical/High/Medium/Low severity scale and stable `M2-<PREFIX>-xxx`
  finding-code catalogue used by the whole QA quartet (`magento2-linter`,
  `magento2-security-scan`, `magento2-performance-audit`,
  `magento2-code-review`). Replaces the skill's previous inline
  "Anti-Pattern Severity" table.
- `magento2-linter`: new PHPMD capability (cyclomatic complexity, unused
  code, code smells — a signal neither PHPCS nor PHPStan catches) and a
  "Scoping" section accepting an explicit file list instead of only a
  directory path.
- `magento2-security-scan`: new "Scoping" section accepting an explicit file
  list instead of only a directory path.

### Fixed
- `magento2-linter`'s new Security Pattern Detection code column cites the
  same shared `M2-ARCH-001` code as `magento2-dev-core`'s anti-pattern
  table for `ObjectManager::getInstance` (Critical) — an early draft of
  the shared taxonomy briefly minted a second code for this pattern before
  this branch shipped; corrected before release.

## [0.4.5] - 2026-08-12

### Added
- `govard-magento`: new **Frontend Development (BrowserSync / LiveReload)** section covering
  `govard frontend start/logs/stop`, the `stack.features.frontend_sync` prerequisite, Hyva vs.
  Luma discovery requirements (mutually exclusive, exactly one `scripts.browser-sync` owner for
  Hyva), the `browser-sync.config.js` settings that must be correct (`changeOrigin: false`,
  `cookies.stripDomain: false`) to avoid breaking Magento's base-URL redirect or session cookies,
  and how to switch the active Hyva theme. Also adds matching trigger phrases ("start frontend
  sync", "run browser-sync", "govard frontend") to the skill description, which previously had no
  way to match this workflow at all.

## [0.4.4] - 2026-08-06

### Added
- `magento2-linter`: new **Real CI Verification Is Mandatory Before Pushing** section — running a
  project's real CI lint wrapper (e.g. a team's `magelint`) is now a required step before
  pushing or opening a PR/MR, not an optional nice-to-have. A local approximation is a fast
  pre-check only; it must never be presented as proof the branch is clean.
- `magento2-linter`: new callout — when a standalone package uses a `src/`-rooted PSR-4 layout,
  `Test/` must live inside `src/` (e.g. `src/Test/...`), not as a sibling directory at the package
  root, or it silently fails to autoload and gets skipped entirely by a `paths: [src]`-scoped
  phpstan config.

### Fixed
- `magento2-linter`: new callout — new findings sharing an error message with an already-tolerated
  pattern still need their own check against real CI, not a blanket dismissal by shape. On one real
  fix, a batch of new findings got bucketed with older, accepted ones as "same pattern"; the real
  CI run disagreed on one of them.

## [0.4.3] - 2026-08-05

### Fixed
- `magento2-linter`: the "Standalone Composer Packages Need Isolated Verification" section added
  in v0.4.2 was itself followed incorrectly the very next time it was used: phpstan was invoked
  against an isolated scratch copy without first `cd`-ing into it, so it silently loaded the
  *host* project's `vendor/autoload.php` (which had `phpunit/phpunit` installed) instead of the
  scratch copy's. The isolated check reported 0 errors; the real CI, run directly, reported 121 —
  every PHPUnit-based test class had cascaded into "undefined method" findings once the actually
  isolated autoloader was in play. Added an explicit callout that isolating `vendor/` isn't
  enough — the working directory has to be isolated too, since PHPStan resolves
  `vendor/autoload.php` relative to cwd, not to `-c`'s location.

### Added
- `magento2-linter`: documents a related, common case this incident surfaced — a standalone
  package's `Test/` directory can be legitimately unanalysable under a real `--no-dev` CI install
  when the package never declares `phpunit/phpunit` (common, since Composer doesn't force this).
  Recommends excluding `Test/` from that package's own `phpstan.neon` with an explanatory
  comment, rather than adding `phpunit/phpunit` to a real `require` just to satisfy CI (which
  would bloat every production install of the package).

## [0.4.2] - 2026-08-05

### Added
- `magento2-linter`: new **Check the Project's Real CI Setup First** section — a real audit
  removed `@phpstan-ignore` comments as "stale" based on a bare local `vendor/bin/phpstan` run,
  not realizing the project's actual CI installed `bitexpert/phpstan-magento` (a Magento-aware
  extension already listed in this skill's own Prerequisites), which resolves the exact patterns
  those comments were suppressing. Documents searching for the project's real CI config/wrapper
  script and matching its installed PHPStan extensions before trusting a bare local run or
  touching an ignore list.
- `magento2-linter`: new **Standalone Composer Packages Need Isolated Verification** section —
  linting a standalone Composer package (its own `composer.json`, developed as its own git repo)
  nested inside a large host project's `vendor/` can both hide and fabricate findings, because the
  host project's `generated/code/` and autoloader don't match what the package's own isolated CI
  install would see. Documents copying the package to a scratch directory and running
  `composer install --no-dev` there before linting, matching how per-package CI actually verifies it.

## [0.4.1] - 2026-07-31

### Added
- `magento2-performance-audit`: new mandatory **Repeated Query Shapes** table in the Audit
  Report Template — every normalized query shape repeating more than ~5 times on a single page
  load must be listed with its trace and an assessment, not just collapsed into a pass/fail
  "no N+1 detected" checkbox. Closes a gap where a borderline-repeated query could be silently
  judged "probably not a bug" and left out of the report entirely, with no evidence for the
  reader to check that judgment against.
- `magento2-performance-audit`: new `references/html-profiler-audit.md` — the HTML profiler
  (block/template PHP timing) was previously bundled into the database-query-profiling
  reference despite measuring a different signal (PHP execution time, not SQL) with no real
  interpretation guidance. The new file explains what each profiler column means, how to trace
  a slow timer to custom code (including a custom plugin wrapping a *core* method, which hides
  the extra cost inside a core timer), and applies the same site-wide/size-scaling diagnostic
  signals already used for repeated queries to slow blocks/templates. Adds a matching mandatory
  **Slowest Blocks/Templates** table to the Audit Report Template.

### Changed
- `magento2-performance-audit`: Workflow steps 3 and 9, the Audit Categories table, and the
  "Common ways this gets shortcut" table updated to reflect the HTML profiler's own reference
  file and the two new report tables.

## [0.4.0] - 2026-07-31

### Added
- Codex CLI plugin support: `.codex-plugin/plugin.json` (points `skills: "./skills/"` at the
  same `skills/` directory Claude Code's plugin already uses — no content duplication) plus a
  self-listing `.agents/plugins/marketplace.json`, mirroring the existing
  `.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` pair. This repo is now
  installable as a plugin on both Claude Code and Codex CLI from the same source. Verified
  end-to-end against the real `codex` CLI (`codex plugin marketplace add .` /
  `codex plugin add agent-dev-skills@ddtcorex`) — all 10 skills resolve correctly.
- `.github/workflows/release.yml` now also validates `.codex-plugin/plugin.json` and
  `.agents/plugins/marketplace.json` (`jq empty`) on every tagged release.
- README: new "Codex CLI — as a plugin" install section, and a directory-structure entry for
  the new Codex manifests.

### Changed
- `magento2-performance-audit`: split from a single 9,349-word SKILL.md into a lean ~1,165-word
  SKILL.md plus 8 `references/*.md` files (one per audit category), following current
  progressive-disclosure skill-authoring guidance. Cuts the skill's on-invoke token cost from
  ~24.3k to ~3k (verified via `claude --plugin-dir . plugin details agent-dev-skills`) — previously
  ~4x every other skill in this repo, now in line with the rest. No content was cut, only moved;
  the mandatory-checklist framing, workflow steps, and self-verification gate stay in SKILL.md
  exactly as before.
- All 10 skills' frontmatter `description` fields rewritten from a bullet-list `Use when: - "X"`
  format to the current third-person convention (`This skill should be used when the user asks
  to "X", "Y"...`) — same trigger phrases and dependency notes, reworded to match current
  skill-authoring guidance.
- `CLAUDE.md`: documents the dual-ecosystem (Claude Code + Codex CLI) plugin architecture —
  updated marketplace/self-listing section, discovery-paths table, Commands, and release
  checklist (version now bumps in three files, not two).

## [0.3.1] - 2026-07-29

### Added
- `magento2-performance-audit`: added a mandatory-checklist framing right after the intro and a
  "Common ways this gets shortcut" rationalization table, plus a hard self-verification gate as
  the final workflow step (step 10) — every checkbox in the Audit Report Template must resolve to
  either checked-with-evidence or an explicit `Skipped: <reason>` before the report can be
  presented as done. Closes a gap where an agent could run only the steps that felt highest-signal
  for the effort and quietly drop the rest while still presenting a confident, complete-looking
  report. Found via dogfooding: a real audit run skipped 3 of the 9 workflow steps (Slow Query
  Analysis, Cache Invalidation Efficiency, Client-Side AJAX Load) entirely and initially
  under-sampled the Per-Page-Type Audit (1 URL instead of 3 per type) — all without flagging
  either omission — even though the skill's own text already said "3 URLs, not 1" in plain
  language. The gap wasn't instruction clarity, it was the absence of a check *before* the report
  was called finished.

## [0.3.0] - 2026-07-29

### Added
- `magento2-performance-audit`: new **Slow Query Analysis** section — reuses the existing query
  log's `TIME:` field to catch app-level slow queries, adds MySQL/MariaDB's own `slow_query_log`
  (with `mysqldumpslow`/`pt-query-digest` analysis) for cron/import-triggered queries the app-level
  log can't see, and an `EXPLAIN`-based workflow to confirm missing-index findings instead of
  reporting on grep pattern-match alone.
- `magento2-performance-audit`: Per-Page-Type Audit now samples 3 URLs per page type (small/medium/
  large category, 3 products) instead of 1, plus a new size-scaling diagnostic — comparing query
  count across differently-sized samples of the same type catches per-item N+1s whose cost only
  becomes visible at scale, which a single-category spot check can't see at all. Caught two real
  N+1s in dogfooding (a rich-snippets block and a pricing plugin both loading per-product data
  individually) that a 1-URL-per-type audit had missed entirely.
- `magento2-performance-audit`: base-URL verification callout — a project's `base_url` can be stale
  (synced from staging/production) and point at a different server than the one actually being
  audited, producing a silently-empty or wrong-target capture that still looks like valid data.
- `magento2-performance-audit`: two-pass call-stack strategy for the DB query log — count/shape
  first without `--include-call-stack`, re-capture with it only for the page(s) that need tracing,
  instead of stack-walking every page from the start.
- `magento2-performance-audit`: Core Web Vitals section now explains how to read an LCP breakdown
  where render delay dominates (common on Alpine.js/Hyvä and other JS-hydration-driven themes) —
  points at JS-gated visibility (`x-cloak`, reactive `opacity-0` classes) rather than network/image
  causes.
- `magento2-performance-audit`: Cache Invalidation Efficiency Audit now documents a fallback for
  when admin credentials aren't available to reproduce an entity save — report as unverified rather
  than skip silently or work around it with a risky direct DB/bootstrap-script action.
- `magento2-performance-audit`: Client-Side AJAX audit now checks which reactive/AJAX mechanism a
  project actually uses before applying the sections.xml checklist — some stacks (Magewire,
  PWA/headless, GraphQL-driven state) replace it, making the standard reload-storm check moot.

### Changed
- `magento2-performance-audit`: cron and queue-consumer findings are no longer automatically scored
  as Medium/High severity on local dev — an idle crontab and idle payment consumers are frequently
  the deliberate, safe default there (avoids real emails/gateway calls against synced production
  data), the same "confirm the environment first" rule already applied to Redis/Varnish. Severity
  now escalates only once the target is confirmed staging/production.
- `magento2-performance-audit`: Workflow steps renumbered/expanded (now 9 steps) to include slow
  query analysis and the reactive-architecture check.

## [0.2.3] - 2026-07-24

### Fixed
- `magento2-performance-audit`: the PDF export example used `--print-to-pdf-no-header`, a flag
  that doesn't exist in current Chrome and is silently ignored — the real one is
  `--no-pdf-header-footer`. Caught by regenerating the report PDF and finding Chrome's injected
  timestamp/title/URL/page-number header and footer still present; corrected the command and
  added a verification step (`pdftotext` the first page, check for a stray date/URL line) so a
  wrong/renamed flag doesn't silently pass again.

## [0.2.2] - 2026-07-24

### Added
- `magento2-performance-audit`: noted that a published report (markdown or rendered artifact) can
  be exported to PDF via the browser's Print dialog or, from the CLI, headless Chrome
  (`--print-to-pdf`) since the rendered page is self-contained — with a caveat that the PDF is a
  rendering convenience, not a substitute for keeping the markdown/HTML source.

## [0.2.1] - 2026-07-24

### Fixed
- `magento2-performance-audit`: every `curl`-based capture example now requires a realistic
  browser `Accept`/`User-Agent` and an HTTP-status check before the response is trusted. A live
  audit this session found a bare `Accept: text/html` with no `User-Agent` silently triggering a
  fatal 500 on every page type of a real project — the response still looked like a page (HTML,
  a query log, a profiler table) and was analyzed as one, producing query counts wrong by 20-70x
  with no indication anything had failed.
- `magento2-performance-audit`: the DB query-count grep pattern (`grep -c '^## QUERY'`) was
  anchored against a header format (`## <connectionId> ## QUERY`) that never matches at line
  start, silently producing a false "0 queries" reading.
- `magento2-performance-audit`: `bin/magento config:set dev/debug/debug_logging 1` targeted the
  wrong config store for enabling cache-invalidation debug logging; corrected to the deployment
  config command (`setup:config:set --enable-debug-logging=1`), and noted it's on by default
  outside production mode.

### Changed
- `magento2-performance-audit`: replaced the flat `< 80` / `< 150` / `< 150` query-count
  pass/fail gate with a tiered read (vanilla / typical-extensions / heavy-stack / likely-N+1)
  plus project-specific baseline tracking for repeat audits — the flat numbers don't survive
  contact with a real commerce Magento build carrying a typical third-party extension stack.
- `magento2-performance-audit`: Core Web Vitals now prefers Chrome DevTools MCP's
  `performance_start_trace` when available, with Lighthouse CI as the CI/no-MCP fallback.
- `magento2-performance-audit`: noted the report can be published as a rendered artifact where
  the environment supports it (e.g. Claude Code), with markdown staying the portable fallback.

### Added
- `magento2-performance-audit`: grep recipes for scanning `app/code` for N+1/collection-count
  anti-patterns, vendor-vs-in-house guidance for third-party N+1s, business-critical severity
  escalation for idle payment/inventory message-queue consumers, and a note that DB query counts
  only cover the initial server-rendered request (not the page's own AJAX/GraphQL follow-ups).

## [0.2.0] - 2026-07-24

### Added
- `magento2-performance-audit`: **Cache Invalidation Efficiency Audit** section —
  traces `full_page` cache flushes via Magento's built-in `cache_invalidate:`
  debug.log entries (Redis or file backend, no env.php changes needed) or, for
  Varnish, `varnishlog`/`ban.list`, to distinguish correctly-scoped invalidation
  from custom code causing blanket flushes; includes a temporary diagnostic
  plugin pattern for tracing cron/CLI-triggered flushes back to file:line, and
  a WRONG/CORRECT code pattern for targeted vs. blanket cache clearing.
- `magento2-performance-audit`: **Client-Side AJAX Request Load Audit** section —
  captures the same-origin AJAX footprint of a page (customer data, GraphQL,
  custom endpoints) across all 3 page types, since these bypass `full_page`
  cache entirely and are what JS-executing crawlers multiply under load; covers
  auditing `sections.xml` for overly broad Customer Data invalidation and a
  known Magento quirk where an empty `sections=` parameter returns every
  registered section (including the full country/region directory) instead of
  none.

Both new sections were validated live against a running Magento 2.4.7 project
rather than written from assumption alone — this caught and corrected an
invalid config path, an unnecessary env.php step, and a wrong assumption about
what a "full flush" looks like in `debug.log`.

## [0.1.1] - 2026-07-24

### Added
- `CLAUDE.md` documenting the repo's architecture, plugin/marketplace structure,
  `install.sh` design, and release checklist for future contributors.
- `.gitignore` for common local/editor artifacts.

### Changed
- Strengthened cross-skill dependency signaling: all 8 skills declaring
  `depends:` (`govard-laravel`, `govard-magento`, `magento2-backend-dev`,
  `magento2-frontend-dev`, `magento2-hyva-dev`, `magento2-linter`,
  `magento2-performance-audit`, `magento2-security-scan`) now state their
  prerequisite as an explicit `REQUIRED BACKGROUND` instruction in the skill
  body, since Claude Code's schema doesn't act on `depends:` frontmatter alone.
- Removed `Usage`/"Trigger phrases" sections that duplicated each skill's
  frontmatter `description` verbatim; kept the one genuine step-by-step
  workflow (renamed to `Workflow`) in `magento2-performance-audit`.

## [0.1.0] - 2026-07-14

### Added
- Packaged the skill collection as a Claude Code plugin (`.claude-plugin/plugin.json`,
  self-listing `marketplace.json` with `"source": "./"`), installable with
  `/plugin marketplace add ddtcorex/agent-dev-skills` + `/plugin install agent-dev-skills@ddtcorex`.
- `install.sh`, a one-line installer/updater (`curl -fsSL .../install.sh | bash`):
  clones into `~/.agent-dev-skills` and links each skill into whichever directory
  Claude Code, OpenCode, Codex CLI, or GitHub Copilot scans, with project/personal
  scope, symlink/copy modes, selective skill/target install, and `--uninstall`.
- 10 skills: `magento2-dev-core`, `magento2-linter`, `magento2-performance-audit`,
  `magento2-security-scan`, `magento2-hyva-dev`, `magento2-frontend-dev`,
  `magento2-backend-dev`, `govard-toolbox`, `govard-magento`, `govard-laravel`.

### Changed
- Restructured from a flat top-level layout to `skills/<name>/SKILL.md` — the
  layout Claude Code's plugin loader requires and the one the wider
  [Agent Skills standard](https://agentskills.io) (also adopted by OpenCode,
  Codex CLI, and GitHub Copilot) expects.
- Renamed the project — repo, plugin, and marketplace — from `ai-skills` to
  `agent-dev-skills`, and repositioned the description around "development
  skills" generally rather than only the Magento 2 / Govard skills bundled
  today.
