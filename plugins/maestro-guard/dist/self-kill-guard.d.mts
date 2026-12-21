/**
 * Self-kill guard for `tools/pre-execute`: deny bash/shell commands that would
 * kill or restart the very dsh web process the agent is running inside. The
 * model must route restarts through the supervisor's dsh_web_restart tool, not
 * by killing the host.
 *
 * The predicate is scoped to the HOST, not to the verb family: what makes a
 * command a self-kill is its TARGET (a live host pid, or the `dsh` name in a
 * kill/restart shape), never the mere presence of `kill`/`pkill`/`killall`.
 * A blanket verb deny read as "no process may ever be killed through the agent"
 * and blocked ordinary work (`pkill -f chrome`, `systemctl status nginx`,
 * `kill 1234 2>/dev/null`), which is not the protection this file exists for.
 */
/**
 * Remove data spans (quoted strings and heredoc bodies) from a command before
 * self-kill matching. Text inside quotes or a heredoc is content — an echo,
 * printf, node -e script or cat <<'EOF' body can legitimately discuss kill
 * commands without executing one.
 */
export declare function stripDataSpans(cmd: string): string;
/**
 * The dsh web ports: 3080 (PIN proxy), 3081 (public proxy), 3082 (raw webserver).
 * Only listeners on these ports can be dsh web; every other listening process
 * on the host (mysql, sshd, nginx, redis, a dev server on :3000, ...) is
 * explicitly NOT protected.
 */
export declare const DSH_WEB_PORTS: number[];
export type TreeBoundaryKind = 'none' | 'launcher' | 'service-manager';
/**
 * Boundary classification for the ancestor walk — mirrors
 * `skills/dsh-safe-restart/scripts/restart-dsh-web.sh`'s `resolve_tree()`:
 * the walk stops at `pnpm` (the launcher — everything above it is the
 * launching shell, not dsh web) and never walks into a `systemd --user`
 * manager (it owns every user unit on the box). `launcher` pids stay in the
 * forest; `service-manager` pids are never included.
 */
export declare function treeBoundaryKind(commandLine: string): TreeBoundaryKind;
export interface ProcessRow {
    pid: number;
    ppid: number;
}
/**
 * Resolve the pids that belong to the dsh web process forest. `listeners` are
 * the pids owning the dsh-web ports (already narrowed by the caller). A pid is
 * protected iff its upward ancestor chain reaches the forest before pid 1:
 *
 *   - the forest roots are the listeners plus every ancestor up to the
 *     `launcher` boundary (pnpm stays inside the forest; systemd --user and
 *     the launching shell stay out);
 *   - the descendant closure then protects the whole owned subtree — the dsh
 *     web node processes AND their bash-tool/browser children — while never
 *     climbing into unrelated ancestors.
 *
 * `boundary(pid)` classifies the command line of a walked pid; it is only
 * invoked for the handful of listener + ancestor pids, never for the full
 * table.
 */
export declare function resolveDshWebTreePids(listeners: number[], rows: ProcessRow[], boundary?: (pid: number) => TreeBoundaryKind): number[];
/**
 * Whether a shell command is a self-kill. Two questions decide it, and both are
 * about the TARGET, never about the verb:
 *
 * 1. does the command name a pid of the dsh web process forest? A command that
 *    signals a live host pid is a self-kill in whatever shape it arrives
 *    (`kill -9 300`, `kill -9 300 2>/dev/null`, `nice kill 300`, `pkill -9 300`),
 *    because the target is exact;
 * 2. does a kill-family or restart shape name the host? `kill`/`pkill`/`killall`
 *    carrying `dsh` in any argument (`pkill -f "dsh web"`, `bash -c "pkill -f
 *    dsh"`), a `systemctl` ACTION on a dsh unit, the `restart-dsh-web` helper,
 *    and killing whatever owns :3080.
 *
 * Everything else is allowed, including a kill of an unrelated pid, `killall
 * node`, `pkill -f chrome` and `systemctl restart mysql`. Wide patterns such as
 * `pkill -f node` can still take the host down, so the guard only promises that
 * it will not DENY ordinary kill-family work: the host's own recovery (supervisor
 * daemon + auto-resume) is what covers an agent that aims badly, exactly as
 * before this file existed.
 */
export declare function isSelfKillCommand(cmd: string, livePids: number[]): boolean;
/**
 * Live pids of the dsh web OWN forest: pids owning the dsh-web ports
 * (3080/3081/3082) plus their ancestor chain up to the pnpm/systemd boundary and
 * the owned subtree. A kill of an unrelated listener (mysql/sshd/nginx) is
 * therefore allowed — before this scoping the guard denied `kill <pid>` of ANY
 * pid holding a listening socket as a "restart dsh web".
 */
export declare function dshWebTreeLivePids(): number[];
/**
 * Build a `tools/pre-execute` waterfall listener: deny matching
 * bash/shell/exec commands, otherwise delegate to `next()`. Live pids default
 * to the dsh web process forest (see `dshWebTreeLivePids`) so `kill <pid>` of
 * a live host process is caught even when the command names no tool, while a
 * kill of an unrelated service is not.
 */
export declare function makePreExecuteGuard(opts?: {
    livePids?: () => number[];
}): (exec: any, next: () => Promise<any>) => Promise<any>;
