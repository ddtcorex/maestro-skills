import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { extractCommandText, extractPathField, hiddenSegments, parseCommand, unwrapSegments } from './parse.mjs';
import { repoRoot } from './config.mjs';
const OPERATORS = new Set(['&&', '||', ';', '|']);
const SHELL_VERBS = new Set(['ash', 'bash', 'busybox', 'dash', 'ksh', 'sh', 'zsh']);
function baseName(verb) {
    if (verb === undefined)
        return undefined;
    const cut = verb.lastIndexOf('/');
    return cut === -1 ? verb : verb.slice(cut + 1);
}
function expandToken(token) {
    if (token === '~')
        return homedir();
    if (token.startsWith('~/'))
        return join(homedir(), token.slice(2));
    return token;
}
function canResolve(token) {
    if (token === undefined || token === '')
        return false;
    if (OPERATORS.has(token))
        return false;
    if (token === '-')
        return false;
    return !/[$`*?]/.test(token);
}
function resolveDir(token, base) {
    if (!canResolve(token))
        return undefined;
    const expanded = expandToken(token);
    if (isAbsolute(expanded))
        return resolve(expanded);
    if (base === undefined)
        return undefined;
    return resolve(base, expanded);
}
/** `git -C <dir>` value of a git segment, or undefined. */
function gitDir(seg, base) {
    let dir;
    for (let i = 1; i < seg.argv.length && seg.argv[i] !== seg.subcommand; i++) {
        const word = seg.argv[i];
        if (!word.startsWith('-C'))
            continue;
        // git applies each -C on top of the one before it.
        dir = resolveDir(word.length > 2 ? word.slice(2) : seg.argv[++i], dir ?? base);
        if (dir === undefined)
            return undefined;
    }
    return dir;
}
/**
 * Working directory of each segment, following `cd`, `pushd` and `git -C` in order.
 * `undefined` when it cannot be read (a variable, `cd -`, `popd`).
 */
export function segmentDirs(segs, cwd) {
    let cur = cwd;
    return segs.map((seg) => {
        const verb = baseName(seg.verb);
        if (verb === 'cd' || verb === 'pushd' || verb === 'popd') {
            // Options come first, as in `cd -P dir`; `cd -`, `popd` and `pushd -n` stay unreadable.
            const target = seg.argv.slice(1).find((word) => word === '-' || !/^[-+]./.test(word));
            cur = verb === 'popd' || (verb === 'pushd' && seg.argv.includes('-n')) ? undefined : resolveDir(target, cur);
            return cur;
        }
        if (verb === 'git') {
            const dir = gitDir(seg, cur);
            if (dir !== undefined)
                return dir;
            // A `git -C` whose target cannot be read stays unreadable.
            if (seg.argv.includes('-C'))
                return undefined;
        }
        return cur;
    });
}
/** The directory of each segment of `withHidden(segs)`. A hidden command starts where its segment does, before any `git -C`. */
export function hiddenDirs(segs, cwd) {
    const dirs = segmentDirs(segs, cwd);
    return segs.flatMap((seg, i) => {
        const hidden = hiddenSegments(seg);
        if (hidden.length === 0)
            return [dirs[i]];
        const start = segmentDirs([...segs.slice(0, i), { ...seg, verb: undefined }], cwd)[i];
        return [...segmentDirs(hidden, start), dirs[i]];
    });
}
function hasUnreadableGitC(seg) {
    return baseName(seg.verb) === 'git' && seg.argv.includes('-C');
}
function repoForPath(target, cwd) {
    const expanded = expandToken(target.trim());
    let cur = resolve(cwd, expanded);
    if (existsSync(cur) && statSync(cur).isFile())
        cur = dirname(cur);
    for (;;) {
        if (existsSync(cur)) {
            const root = repoRoot(cur);
            if (root)
                return root;
        }
        const parent = dirname(cur);
        if (parent === cur)
            return undefined;
        cur = parent;
    }
}
/** The git roots a tool call works on, distinct. */
export function targetRepos(call) {
    const cwd = call.cwd ?? process.cwd();
    const command = extractCommandText(call.args);
    const roots = [];
    const add = (dir) => {
        if (!dir)
            return;
        const root = repoRoot(dir);
        if (root && !roots.includes(root))
            roots.push(root);
    };
    if (command !== undefined) {
        const segs = unwrapSegments(parseCommand(command));
        // A shell wrapper's inner segments are what actually run.
        const expanded = segs.flatMap((s) => (s.verb !== undefined && SHELL_VERBS.has(baseName(s.verb) ?? '') ? [] : [s]));
        const use = expanded.length > 0 ? expanded : segs;
        const dirs = segmentDirs(use, cwd);
        for (const dir of dirs)
            add(dir);
        if (roots.length === 0 && !commandNamesUnreadableDir(use, dirs))
            add(cwd);
        return roots;
    }
    const path = extractPathField(call.args);
    if (path && path !== '') {
        const root = repoForPath(path, cwd);
        if (root)
            roots.push(root);
    }
    return roots;
}
function commandNamesUnreadableDir(segs, dirs) {
    return segs.some((seg, i) => {
        const verb = baseName(seg.verb);
        if ((verb === 'cd' || verb === 'pushd' || verb === 'popd') && dirs[i] === undefined)
            return true;
        if (hasUnreadableGitC(seg) && dirs[i] === undefined)
            return true;
        return false;
    });
}
