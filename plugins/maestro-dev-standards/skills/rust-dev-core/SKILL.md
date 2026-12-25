---
name: rust-dev-core
description: Use when writing generic Rust, building a crate, running rustfmt or Clippy, starting child processes or writing files from Rust, handling Rust security, unsafe code discipline, or framework-agnostic Rust logic.
compatibility: claude, codex, opencode, copilot, dsh, agy
metadata:
  audience: developers
  workflow: rust
---

# Rust Developer Core

Topic-table shape borrowed from the `rust-best-practices` community skill pattern (style,
errors, ownership, async, testing, Clippy); `cargo-deny`/`cargo-audit` and `unsafe`/Miri
discipline below are this skill's own addition, no public source for either was found. The lint,
process, file and number traps were reproduced on Rust 1.100 (2026-12-25).

## When to use

Load this skill for Rust work outside a specific framework (an async runtime or web
framework's own conventions still get their own skill when one exists).

- "write generic Rust", "create a crate", "run rustfmt", "run Clippy"
- "run a command from Rust", "write a config file safely", "set up Rust CI"
- "Rust security", "unsafe code", "cargo-deny", "framework-agnostic Rust logic"

**Keep the project's existing edition, `rust-toolchain.toml` and MSRV.** Do not upgrade the
edition or add a crate just to follow an example below; an existing project's pins win.

## 1. Style and Formatting

```bash
cargo fmt --check           # CI gate, never just `cargo fmt` silently in CI
```

- `rustfmt.toml` lives at the workspace root if any non-default setting is needed; otherwise
  the default profile is the convention, do not hand-roll an alternative.
- Prefer `impl Trait` in argument position for a concrete-enough type; return `impl Trait`
  only when the concrete type is not nameable (a closure, an iterator chain).

## 2. Error Handling

- Library crates: a typed error enum with `thiserror` (`#[derive(thiserror::Error)]`), so
  callers can match on variants.
- Binary/application crates: `anyhow::Result` at the top level is fine; do not propagate
  `anyhow::Error` across a library's public API, that pushes the error-handling decision onto
  every downstream consumer.
- `unwrap()`/`expect()` outside `#[test]` is a defect unless the panic is the documented
  contract (and even then, prefer returning `Result` so the caller decides).

## 3. Ownership and Async

- Borrow before you clone; a `clone()` to silence the borrow checker is usually a sign the
  data should be restructured (an `Rc`/`Arc` boundary, or a smaller borrow scope), not a fix.
- `tokio` is the de facto async runtime; do not mix runtimes in one binary (a `tokio` task
  calling blocking `std` I/O without `spawn_blocking` stalls the whole worker thread).
- `Send`/`Sync` bounds on a public async trait's futures are not boilerplate, they are what
  let the type actually be used across an executor's worker threads; do not strip them to
  "simplify" a signature.

## 4. Clippy and Lints

```bash
cargo clippy --all-targets -- -D warnings
```

- Lint each feature set the project ships. `--all-features` is right only when features add up;
  two that exclude each other fail the build, so run those one `--features` list at a time.
- Workspace-level `[lints]` in the root `Cargo.toml` (stable since Rust 1.74) centralizes lint
  configuration instead of a `#![warn(...)]` line repeated in every crate:

```toml
[workspace.lints.clippy]
all = { level = "warn", priority = -1 }  # a group goes below the single lints that override it
needless_return = "allow"

[workspace.lints.rust]
unsafe_code = "deny"
```

- Every member opts in with `[lints] workspace = true`. Without it that crate gets none of the
  rules, and Clippy passes on code the others reject.
- A member cannot opt in and also override one lint in its own `Cargo.toml`: Cargo rejects the
  manifest. The crate that needs `unsafe` puts `#![allow(unsafe_code, reason = "...")]` in
  `lib.rs`, which works over `deny` and not over `forbid`.
- `pedantic` with `-D warnings` turns every opinion into a build failure. Turn on the single
  pedantic lints you want.

- Use `#[expect(lint_name, reason = "...")]` over `#[allow(...)]` where the toolchain supports
  it: `expect` fails the build if the lint stops firing, so a silenced warning cannot go stale
  silently; `allow` never notices.

## 5. Packaging and Publishing

```bash
cargo package --list         # review exactly what ships before publishing
cargo publish --dry-run      # verify it builds from the packaged tarball, not the workspace
cargo publish                # only after dry-run is clean and tag/release process says go
```

- `Cargo.toml` `version` follows semver; a breaking public API change is a major bump even in
  a pre-1.0 crate's own convention (0.x breaking = minor bump, by Cargo's semver-compatibility
  rule, not a true major).
- Pin a git dependency with `rev`. With `branch`, the next `cargo update` moves it. Crates from one
  repository share one `rev`; two revisions build two copies whose types do not match.
- Commit `Cargo.lock` and pass `--locked` in CI, so a stale lock file fails instead of being rewritten.
- `[package] exclude`/`include` controls what `cargo package` ships; never ship test fixtures,
  `target/`, or local tooling scripts in the published crate.

## 6. Security and Unsafe Code

```bash
cargo audit                  # known vulnerabilities (RustSec advisory database)
cargo deny check             # licenses, bans, advisories and sources in one policy file
```

- `unsafe` blocks: smallest possible scope, a comment directly above stating the invariant
  that makes it sound (what the compiler cannot verify and why it holds here); a bare
  `unsafe { ... }` with no comment is a reviewer asking "why is this safe" with no answer.
- Run `cargo +nightly miri test` on any crate with real `unsafe` code; Miri catches undefined
  behavior (out-of-bounds, uninitialized reads, data races) that compiles and passes normal
  tests clean.
- Never parse untrusted input with hand-rolled byte manipulation inside an `unsafe` block;
  use a safe parsing crate (`nom`, `serde`) and keep `unsafe` strictly for FFI or genuine
  performance-critical sections with Miri coverage.

## 7. Child Processes

- Pass a fixed program and an argument list to `Command`; never build a `sh -c` string from data.
- Read the output while the child runs. `wait()` or a `try_wait()` loop on a piped child hangs once
  the pipe is full (64 KiB by default on Linux). `output()` or `wait_with_output()` reads both pipes.
- `kill()` stops the direct child only; what it started lives on and can hold the pipe open, so
  the read still blocks. For a timeout, start with `process_group(0)` (Unix) and signal the group.
- After `kill()`, call `wait()`, or the child stays as a zombie.
- `std::env::set_var` and `remove_var` are `unsafe` in edition 2024, because another thread may be
  reading the environment. Use `Command::env` for a child, and change your own environment only
  at the top of `main`, before any thread.

## 8. Files, Secrets and Numbers

- Replace a file by writing a temporary one in the same directory, then `rename` it over the
  target: a reader sees the old or the new content, never half of it. Two things get lost, so
  handle them: the new file has its own mode (a `0600` file can come back `0644`), and a symlink is
  replaced by a plain file. Create the temporary file as `0600`, copy the target's mode to it just
  before the rename, and resolve the link first.
- `OpenOptions::mode(0o600)` applies only when the call creates the file. An existing `0644` file
  stays readable while the secret is written into it.
- `#[derive(Debug)]` prints every field. A struct that holds a token gets a hand-written `Debug`
  that hides it, and a test that formats the struct and looks for the value.
- `&s[..n]` panics when `n` falls inside a multi-byte character. Use `chars().take(n)` or
  `floor_char_boundary` for text you did not write.
- Integer overflow panics in a debug build and wraps in release, so tests do not show what users
  get. Use `checked_` or `saturating_` arithmetic on input, and `try_from` instead of `as`.

## 9. Testing

- `cargo test` runs unit, integration (`tests/`), and doc tests together; keep it that way,
  do not disable doctests to "speed up CI", they are the first thing to catch a stale example.
- `cargo test --all-targets` and `cargo nextest run` both skip doctests. When CI uses either, add
  `cargo test --doc`.
- Keep files, the clock and the network behind arguments (a home directory, a `now`), so a test uses
  a temporary directory and never the developer's real home.
- When documentation lists commands or options, read it in a test with `include_str!` and compare it
  with the code, so the two cannot drift.
- Property testing (`proptest` or `quickcheck`) for any function with a clear invariant
  (a parser's round-trip, a sort's ordering) instead of hand-picking edge cases alone.

### Verification Checklist (Run Before Every Commit)

```bash
cargo fmt --check                                     # 1. Format clean
cargo clippy --all-targets --locked -- -D warnings    # 2. Lint clean, per shipped feature set
cargo audit                                            # 3. No known vulnerabilities
cargo deny check                                       # 4. License/ban/source policy clean
cargo test --locked                                    # 5. Tests green, including doctests
```
