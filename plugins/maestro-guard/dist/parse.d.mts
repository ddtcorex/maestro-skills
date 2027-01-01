/**
 * Shell-aware tokenizer and segmenter for the guard's command surface.
 *
 * The guard judges a command by what it actually executes, and a regex over the
 * raw string cannot do that. It splits on operators that sit inside quotes, and
 * — the live bypass this module exists to close — it cannot see the subcommand
 * of `git -C /repo push origin v1.2.3`, because a value-taking global option
 * sits between `git` and `push`.
 *
 * The parse is deliberately shallow: just enough structure (segments, argv, the
 * verb/subcommand, flags, refspecs, paths, ambiguity) for the rule layer, never
 * a POSIX implementation. Two invariants hold:
 *
 * - nothing is silently dropped — every word, operator, redirection operator and
 *   redirection target appears exactly once across the segments' `argv`, so a
 *   rule can always re-derive the text it needs (an operator keeps its own
 *   token kind and is never read as a word). The one deliberate exception is a
 *   heredoc BODY: it is not command surface, so it leaves the token stream and
 *   is attached to its owning segment as `Segment.heredoc` instead;
 * - anything unresolvable is marked `ambiguous` rather than guessed, and the
 *   rule layer treats ambiguity as "ask", never as "allow".
 *
 * Two consequences of that second invariant are worth naming, because both were
 * live bypasses before they were closed:
 *
 * - an option the tables do not know is NOT assumed valueless when a word
 *   follows it. `git --bare push` (valueless) and `git --shallow-file x push`
 *   (value-taking) differ only in git's own option table, so the parser cannot
 *   resolve the subcommand and marks the segment `ambiguous` instead of reading
 *   `x` as the subcommand and losing the push;
 * - a backtick substitutes a command exactly like `$(...)` does, so it sets the
 *   same expandable signal — otherwise `` echo `git -C /repo push origin v1.2.3`
 *   `` reads as a resolved `echo` and the push never reaches a rule.
 *
 * `unwrapSegments` is the layer above that parse. It removes the wrappers that
 * only change WHO runs a command (`env VAR=…`, `sudo`, `nohup`, `time`), replaces
 * a shell wrapper with the script it runs (`bash -c <script>`, `bash -s`, and a
 * `bash <<EOF` body), and tags every segment it derives with `wrappedBy`. A body
 * fed to a non-shell — `cat`, `tee`, an interpreter — stays data and is never
 * turned into segments; it is attached as `Segment.heredoc` so a rule can inspect
 * it without parsing it. A wrapper whose script cannot be read (a script file, a
 * `-c` with no argument, a nest deeper than `MAX_WRAP_DEPTH`, an interpreter's
 * inline program) marks its segments `ambiguous` instead of being treated as
 * resolved — and so does an exec-like wrapper the guard deliberately does not
 * unwrap (`timeout`, `nice`, `setsid`, `watch`, …), which runs a command of its
 * own that would otherwise never reach a rule.
 *
 * Pure with respect to the environment it inspects: string in, data out. It
 * writes no file, starts no child process, opens no socket and never expands
 * `$VAR`/backticks — an unexpanded token is exactly what `ambiguous` records.
 * Reading the ambient environment is allowed where the caller cannot supply it:
 * `node:os` `homedir()` and `node:path` resolve a `~`-relative `cd` target in
 * `getCommandWorkingDir`, which is the only reason either is imported.
 */
/** How many shell-wrapper levels `parseCommand` will descend before giving up. */
export declare const MAX_WRAP_DEPTH = 3;
export interface Segment {
    /** The original source text of this segment, quoting preserved. */
    raw: string;
    /** Every token of the segment: quotes stripped, operator and redirections kept. */
    argv: string[];
    verb?: string;
    subcommand?: string;
    flags: string[];
    refspecs: string[];
    paths: string[];
    ambiguous: boolean;
    wrappedBy?: string;
    /**
     * Every heredoc body this segment owns (`<<`/`<<-`), concatenated in feed
     * order with a `\n` between them: terminators are excluded and each body keeps
     * its own trailing newline. Present only when the segment owns at least one
     * heredoc redirection, so more than one cannot be told apart here. A rule that
     * judges content inspects it instead of forcing the body back through the
     * parser.
     */
    heredoc?: string;
}
/** Verbs whose meaning is entirely "run whatever the arguments say". */
export declare const OPAQUE_VERBS: Set<string>;
/**
 * Verbs that run a trailing COMMAND of their own — after their own options and,
 * for most of them, a leading duration/priority/pid argument. The verb the guard
 * reads is therefore not the verb that executes: `timeout 5 bash -c '…'` runs
 * bash, never `timeout`, and the real command is invisible to a rule keyed on it.
 *
 * `unwrapSegments` does not unwrap these forms, because their argument grammar
 * is per-verb (`timeout 5 CMD`, `nice -n 5 CMD`, `stdbuf -o0 CMD`, `flock FILE
 * CMD`, …) and a wrong guess would hide the command rather than reveal it. Each
 * one is marked `ambiguous` instead, which the rule layer answers with a prompt,
 * never an allow. `xargs` is the same shape and is already in `OPAQUE_VERBS`.
 *
 * The class is closed over that SHAPE, not over a hand-picked sample: a verb that
 * runs a trailing command belongs here even when it is a tracer (`strace`,
 * `ltrace`), a sandbox/root switcher (`chroot`, `setarch`, `bwrap`, `fakeroot`),
 * a remote runner (`ssh`), or a scheduler/multiplexer (`parallel`, `unbuffer`,
 * `script`, `caffeinate`). Leaving one out does not fail safe: the segment reads
 * as a resolved verb and the command it really runs never reaches a rule.
 *
 * Exported (with `OPAQUE_VERBS`) so the rule layer can tell which segments hold a
 * COMMAND in their quoted spans rather than data — see `rawSurface` in `rules.ts`.
 */
export declare const EXEC_WRAPPERS: Set<string>;
/**
 * Verbs that only SCAN or PRINT their arguments, never execute them: the
 * protected phrase in `grep -rn npm publish docs` is the pattern being searched
 * for, not a command. They lead a segment whose later words name a rule verb
 * without running it, so the later-token shape test must not apply to them.
 *
 * `find` is the one verb here that CAN run a command — but only through one of
 * its action flags ({@link FIND_ACTION_FLAGS}), which {@link unresolvedCommand}
 * treats separately. The set is exported so the rule layer applies the same
 * reading to a protected path.
 */
export declare const MENTION_VERBS: Set<string>;
/**
 * The `find` actions that really RUN the command they name (every other find
 * predicate only tests the entry). `-exec` alone was recognized, so a protected
 * push or a protected-path mutation under `-execdir`/`-ok`/`-okdir` reached no
 * rule — the escalation found nothing and the call was allowed.
 */
export declare const FIND_ACTION_FLAGS: Set<string>;
/**
 * A shell's "run this script text" switch (`-c`, `-lc`, `--command`). The token
 * after it is a COMMAND LINE, not an argument: `bash -c "rm -f <path>"` hands the
 * mutation to a shell, and `find -exec bash -c "…" +` hides it one level deeper.
 */
export declare const SHELL_COMMAND_FLAG: RegExp;
/** The shells that read `{@link SHELL_COMMAND_FLAG}`; a wrapper may hand them the script. */
export declare const SHELL_VERBS: Set<string>;
/**
 * Parse a shell command into its segments. `depth` is the shell-wrapper nesting
 * level: once it reaches `MAX_WRAP_DEPTH` the segments are marked ambiguous
 * instead of parsed, so an unreadable wrapper can never be treated as harmless.
 *
 * The operator that ends a segment stays in that segment's `argv` (its kind is
 * `sep`, so no rule reads it as a word): splitting must not drop tokens, and the
 * concatenated `argv` still holds every word, operator and redirection target of
 * the command. A heredoc BODY is the one deliberate exception — it is not argv —
 * so the round trip covers the command surface only: every body is removed from
 * the token stream and attached to its owning segment as `Segment.heredoc`.
 */
export declare function parseCommand(command: string, depth?: number): Segment[];
/**
 * Remove every wrapper around a parsed command and return the segments that
 * actually run.
 *
 * A segment that is not a wrapper is returned unchanged — same object, no
 * re-derivation — so the common path costs nothing and cannot drift. A shell
 * wrapper (`bash -c …`, `bash -s`, a `bash <<EOF` body) is REPLACED by the
 * segments of its script, each tagged `wrappedBy`. A wrapper that cannot be read
 * — unknown nesting past `MAX_WRAP_DEPTH`, a `-c` with no argument, a script file
 * the guard cannot open, an interpreter's inline program — stays in the result
 * marked `ambiguous`, which the rule layer answers with a prompt, never an allow.
 * An exec-like wrapper (`timeout`, `nice`, `setsid`, `watch`, …) is not unwrapped
 * at all and is `ambiguous` for the same reason: the command it runs is not the
 * command the guard read.
 */
export declare function unwrapSegments(segs: Segment[], depth?: number): Segment[];
/**
 * The commands a segment runs once the shell syntax in front of them is gone:
 * `then rm X`, `{ rm X`, `(rm X)`, `a) rm X`, `f() { rm X` and `V=1 rm X` all run
 * `rm X`. A segment that starts with its command is returned as it is.
 *
 * The commands come back `ambiguous`, so a rule asks about them.
 */
export declare function commandsAfterSyntax(seg: Segment): Segment[];
/** The command lines a segment runs through a substitution, in its words or in a heredoc the shell expands. */
export declare function substitutedCommands(seg: Segment): string[];
/**
 * The commands a segment runs out of sight of its own words: behind shell syntax or in a substitution.
 *
 * shortcut: `$(case a in a) X;; esac)` is read as ending at `a)`, so `X` is not seen; teach `closingParen` about `case` if that form turns up.
 */
export declare function hiddenSegments(seg: Segment, depth?: number): Segment[];
/** `segs` with the hidden commands of each one in front of it, the order the shell runs them in. */
export declare function withHidden(segs: Segment[]): Segment[];
/**
 * The directory each command of `segs` runs in, one entry per segment that
 * `unwrap` returns. Unlike `segmentDirs` it follows a `cd` behind shell syntax or
 * options and forgets it where its `( … )`, `$( … )`, pipe or `bash -c` ends.
 * Only the `locked` rule reads this.
 *
 * shortcut: a `cd` in a branch that may not run (`a || cd b`, `if …; then cd b; fi`)
 * is taken as run; tell the branches apart if that ever denies wrongly.
 */
export declare function commandDirs(segs: Segment[], cwd: string | undefined, unwrap?: (seg: Segment) => Segment[]): Array<string | undefined>;
/**
 * Collapse quoted spans — text inside quotes is data (echo/printf/script
 * bodies), not argv.
 */
export declare function stripQuoted(cmd: string): string;
/**
 * Collapse heredoc bodies — the lines fed to a command's stdin are data, not
 * argv. A heredoc body routinely contains protected path literals (setup
 * scripts, config generators) which must not be mistaken for an access.
 * Run this AFTER `stripQuoted` so a quoted delimiter (`<<'EOF'`) is already
 * reduced to its bare form.
 */
export declare function stripHeredocs(cmd: string): string;
/**
 * The executed command surface of a tool call. Shell-style tools carry their
 * script in `args.command` (bash/exec/shell/govard_shell); bare string args are
 * the command itself. Tools with no command field (read/write/memory/...) have
 * no execution surface, so protected-op detection must not apply to their
 * content — that was the source of the analysis-tool false positives.
 */
export declare function extractCommandText(args: unknown): string | undefined;
/**
 * The path a file-oriented tool call targets, from the args shapes the DSH and
 * Maestro file tools use (`path` / `file` / `file_path` / `filePath`, or a bare
 * string arg). Returns undefined when the call carries no path.
 */
export declare function extractPathField(args: unknown): string | undefined;
/**
 * Resolve the working directory a command actually executes in, when it names
 * one explicitly (cd <dir> / git -C <dir>). Falls back to the passed cwd when
 * the command has no explicit target — preserving the historical session-cwd
 * semantics for commands that run in place.
 */
export declare function getCommandWorkingDir(command: string | undefined, cwd: string | undefined): string | undefined;
