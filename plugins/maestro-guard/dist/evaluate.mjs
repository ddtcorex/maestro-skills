import { execFileSync } from 'node:child_process';
import { loadGuardConfig, readProjectLayer } from './config.mjs';
import { hiddenDirs, targetRepos } from './repos.mjs';
import { checkPushes } from './push-check.mjs';
import { extractCommandText, parseCommand, unwrapSegments, withHidden } from './parse.mjs';
import { classifyAll } from './rules.mjs';
import { decide, renderReason } from './decide.mjs';
import { redact } from './redact.mjs';
/** Branch of the repository at `dir`; undefined when unreadable or empty. */
export function branchOf(dir) {
    if (!dir)
        return undefined;
    try {
        return execFileSync('git', ['branch', '--show-current'], { cwd: dir, timeout: 800, encoding: 'utf-8' }).trim() || undefined;
    }
    catch {
        return undefined;
    }
}
const TIER_RANK = { allow: 0, log: 1, ask: 2, deny: 3 };
/** The one evaluation every adapter calls: classify every rule, resolve each level, strictest wins. */
export async function evaluateCall(call, opts = {}) {
    const env = opts.env ?? process.env;
    const cwd = call.cwd ?? process.cwd();
    const repos = targetRepos({ tool: call.tool, args: call.args, cwd });
    let config = opts.config;
    let problems = opts.problems ?? [];
    if (config === undefined) {
        const projectProblems = [];
        const projects = [];
        for (const root of repos) {
            const layer = readProjectLayer(root, projectProblems);
            if (layer)
                projects.push(layer);
        }
        const res = await loadGuardConfig({ cwd, env, surface: opts.surface, projects });
        config = res.config;
        problems = [...res.problems, ...projectProblems, ...problems];
    }
    const cfg = config;
    const classifyFn = opts.classifyAllFn ?? classifyAll;
    const command = extractCommandText(call.args);
    const written = command === undefined ? [] : unwrapSegments(parseCommand(command));
    const segs = withHidden(written);
    const dirs = hiddenDirs(written, cwd);
    const verdicts = classifyFn({
        tool: call.tool,
        args: call.args,
        cwd: call.cwd,
        dirs,
        settings: {
            branches: cfg.branches,
            secrets: cfg.secrets,
            locked: cfg.locked,
            roots: opts.namesFromDirs ? [...repos, ...dirs.filter((dir) => dir !== undefined)] : repos,
        },
        branchOf: opts.branchOfFn ?? branchOf,
    });
    verdicts.push(...checkPushes(segs, dirs, cfg.branches, cwd, env));
    // One finding per rule: its strictest match in the command.
    const byRule = new Map();
    for (const verdict of verdicts) {
        const { tier } = decide(verdict, cfg.rules);
        if (tier === 'allow')
            continue;
        const known = byRule.get(verdict.ruleId);
        if (known === undefined || TIER_RANK[tier] > TIER_RANK[known.level])
            byRule.set(verdict.ruleId, { ...verdict, level: tier });
    }
    const findings = [...byRule.values()];
    let level = 'allow';
    for (const f of findings) {
        if (TIER_RANK[f.level] > TIER_RANK[level])
            level = f.level;
    }
    const top = findings.filter((f) => f.level === level);
    let reason = top.map((f) => renderReason(f, redact)).join('; ');
    if ((level === 'ask' || level === 'deny') && problems.length > 0) {
        reason += ` — config: ${problems[0]}`;
        if (problems.length > 1)
            reason += '; run maestro-guard show for more';
    }
    return { level, findings, top, reason, config: cfg, problems };
}
