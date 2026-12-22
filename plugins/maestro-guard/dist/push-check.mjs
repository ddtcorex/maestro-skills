import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseVerify } from './config.mjs';
import { readReceipt } from './verify.mjs';
const GIT_TIMEOUT_MS = 2000;
const ALLOWED_BEFORE_PUSH = new Set([
    'status', 'log', 'diff', 'show', 'rev-parse', 'fetch', 'remote',
    'ls-files', 'ls-remote', 'describe', 'merge-base',
]);
function baseName(verb) {
    if (verb === undefined)
        return undefined;
    const cut = verb.lastIndexOf('/');
    return cut === -1 ? verb : verb.slice(cut + 1);
}
function gitOut(repo, args) {
    try {
        return execFileSync('git', args, {
            cwd: repo, encoding: 'utf8', timeout: GIT_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
    }
    catch {
        return undefined;
    }
}
function verifyBin() {
    return resolve(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'maestro-guard');
}
function isPushSegment(seg) {
    if (baseName(seg.verb) !== 'git')
        return false;
    if (seg.subcommand === 'push')
        return true;
    return seg.ambiguous && (seg.argv.includes('push') || seg.refspecs.includes('push'));
}
function sourceOf(refspec) {
    return refspec.replace(/^\+/, '').split(':')[0];
}
function readGuardAt(repo, commit) {
    let text;
    try {
        text = execFileSync('git', ['show', `${commit}:.maestro/guard.json`], {
            cwd: repo, encoding: 'utf8', timeout: GIT_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'],
        });
    }
    catch {
        return { kind: 'none' };
    }
    let raw;
    try {
        raw = JSON.parse(text);
    }
    catch (e) {
        return { kind: 'invalid', error: `.maestro/guard.json is not valid JSON: ${e.message}` };
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        return { kind: 'invalid', error: '.maestro/guard.json must be a JSON object' };
    }
    const verify = raw.verify;
    if (verify === undefined)
        return { kind: 'none' };
    const parsed = parseVerify(verify);
    if ('error' in parsed)
        return { kind: 'invalid', error: parsed.error };
    return { kind: 'steps', steps: parsed.steps };
}
function workingCopyHasVerify(root) {
    try {
        const raw = JSON.parse(readFileSync(join(root, '.maestro', 'guard.json'), 'utf8'));
        return raw !== null && typeof raw === 'object' && raw.verify !== undefined;
    }
    catch {
        return false;
    }
}
function sameSteps(a, b) {
    return a.length === b.length && a.every((s, i) => s === b[i]);
}
function remoteBase(repo, remote, branches) {
    const head = gitOut(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/HEAD^{commit}`]);
    if (head)
        return head;
    for (const branch of branches) {
        const commit = gitOut(repo, ['rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}^{commit}`]);
        if (commit)
            return commit;
    }
    return undefined;
}
/**
 * Check every `git push` in the command for a verification receipt on the
 * pushed commit's tree. Returns at most one verdict for the rule.
 */
export function checkPushes(segs, dirs, branches = ['master', 'main']) {
    let best;
    const offer = (v) => {
        if (best === undefined || (v.tier === 'deny' && best.tier !== 'deny'))
            best = v;
    };
    for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (!isPushSegment(seg))
            continue;
        // Any git command before the push in the same line that is not read-only
        // changes the state the hook would otherwise inspect fit for.
        if (segs.slice(0, i).some((prior) => {
            if (baseName(prior.verb) !== 'git')
                return false;
            return prior.subcommand === undefined || !ALLOWED_BEFORE_PUSH.has(prior.subcommand);
        })) {
            offer({
                ruleId: 'push-unverified', tier: 'deny', target: seg.raw,
                message: 'the command changes git state before the push; run them as separate commands',
            });
            continue;
        }
        const dir = dirs[i];
        if (dir === undefined)
            continue;
        const rootRaw = gitOut(dir, ['rev-parse', '--show-toplevel']);
        if (!rootRaw)
            continue;
        const root = rootRaw;
        const ok = (v) => offer(v);
        const deleteFlag = seg.flags.includes('--delete') || seg.flags.includes('-d');
        const refspecs = seg.refspecs;
        const remoteOpt = refspecs[0];
        const explicit = refspecs.slice(1);
        const unreadable = seg.flags.includes('--all') || seg.flags.includes('--mirror') || seg.flags.includes('--tags')
            || refspecs.some((r) => /[$`]/.test(r));
        if (unreadable) {
            ok({
                ruleId: 'push-unverified', tier: 'deny', target: seg.raw,
                message: 'push target cannot be read; use an explicit refspec',
            });
            continue;
        }
        const nonDeletion = explicit.filter((r) => !deleteFlag && sourceOf(r) !== '');
        if ((explicit.length > 0 && nonDeletion.length === 0) || (explicit.length === 0 && deleteFlag)) {
            continue;
        }
        const branch = gitOut(root, ['branch', '--show-current']) ?? '';
        const remote = remoteOpt && remoteOpt !== ''
            ? remoteOpt
            : (gitOut(root, ['config', '--get', `branch.${branch}.remote`]) || 'origin');
        const hasVerifyWork = workingCopyHasVerify(root);
        if (explicit.length === 0) {
            const pushDefault = gitOut(root, ['config', '--get', 'push.default']);
            const remotePush = gitOut(root, ['config', '--get-all', `remote.${remote}.push`]);
            if (pushDefault === 'matching' || (remotePush !== undefined && remotePush !== '')) {
                ok({
                    ruleId: 'push-unverified', tier: 'deny', target: seg.raw,
                    message: 'push without an explicit refspec while push.default or remote.<name>.push is set; use an explicit refspec',
                });
                continue;
            }
        }
        const sources = explicit.length === 0 ? ['HEAD'] : nonDeletion.map(sourceOf);
        const commits = [];
        let unreadableSource = false;
        for (const source of sources) {
            const commit = gitOut(root, ['rev-parse', '--verify', '--quiet', `${source}^{commit}`]);
            if (!commit) {
                unreadableSource = true;
                break;
            }
            commits.push(commit);
        }
        if (unreadableSource) {
            if (hasVerifyWork) {
                ok({
                    ruleId: 'push-unverified', tier: 'deny', target: seg.raw,
                    message: `push target cannot be read; use an explicit refspec (run: cd ${root} && ${verifyBin()} verify)`,
                });
            }
            continue;
        }
        const base = remoteBase(root, remote, branches);
        const baseGuard = base ? readGuardAt(root, base) : { kind: 'none' };
        const baseSteps = baseGuard.kind === 'steps' ? baseGuard.steps : undefined;
        let askChanged = false;
        let denied;
        for (const commit of commits) {
            const guard = readGuardAt(root, commit);
            if (guard.kind === 'invalid') {
                denied ??= {
                    ruleId: 'push-unverified', tier: 'deny', target: seg.raw,
                    message: `verify setting is invalid: ${guard.error}`,
                };
                continue;
            }
            const pushedSteps = guard.kind === 'steps' ? guard.steps : undefined;
            if (pushedSteps !== undefined) {
                if (baseSteps !== undefined && !sameSteps(pushedSteps, baseSteps))
                    askChanged = true;
                const tree = gitOut(root, ['rev-parse', '--verify', '--quiet', `${commit}^{tree}`]);
                if (!tree) {
                    if (hasVerifyWork || baseSteps !== undefined) {
                        denied ??= {
                            ruleId: 'push-unverified', tier: 'deny', target: seg.raw,
                            message: `git could not read the pushed tree; run: cd ${root} && ${verifyBin()} verify`,
                        };
                    }
                    continue;
                }
                if (!readReceipt(root, tree, pushedSteps)) {
                    denied ??= {
                        ruleId: 'push-unverified', tier: 'deny', target: seg.raw,
                        message: `run: cd ${root} && ${verifyBin()} verify`,
                    };
                }
            }
            else if (baseGuard.kind !== 'none') {
                // Removed verify compared with the base, or base had an invalid one.
                askChanged = true;
            }
        }
        if (denied)
            ok(denied);
        else if (askChanged) {
            ok({
                ruleId: 'push-unverified', tier: 'ask', target: seg.raw,
                message: 'verify steps changed or removed compared with the remote base; ask the owner',
            });
        }
    }
    return best ? [best] : [];
}
