import { execFileSync } from 'node:child_process';
import { loadGuardConfig } from './config.mjs';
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
const TIER_RANK = { allow: 0, journal: 1, ask: 2, deny: 3 };
/** The one evaluation every adapter calls: classify every rule, resolve each level, strictest wins. */
export async function evaluateCall(call, opts = {}) {
    const env = opts.env ?? process.env;
    const cwd = call.cwd ?? process.cwd();
    let config = opts.config;
    let problems = opts.problems ?? [];
    if (config === undefined) {
        const res = await loadGuardConfig({ cwd, env, surface: opts.surface });
        config = res.config;
        problems = [...res.problems, ...problems];
    }
    const cfg = config;
    const classifyFn = opts.classifyAllFn ?? classifyAll;
    const verdicts = classifyFn({
        tool: call.tool,
        args: call.args,
        cwd: call.cwd,
        settings: {
            protectedBranches: cfg.protectedBranches,
            protectedPaths: cfg.protectedPaths,
            guardPaths: cfg.guardPaths,
            workingDirContainment: cfg.workingDirContainment,
        },
        branchOf: opts.branchOfFn ?? branchOf,
    });
    const seen = new Set();
    const findings = [];
    for (const verdict of verdicts) {
        if (seen.has(verdict.ruleId))
            continue;
        seen.add(verdict.ruleId);
        const { tier } = decide(verdict, cfg.rules);
        if (tier === 'allow')
            continue;
        findings.push({ ...verdict, level: tier });
    }
    let level = 'allow';
    for (const f of findings) {
        if (TIER_RANK[f.level] > TIER_RANK[level])
            level = f.level;
    }
    const top = findings.filter((f) => f.level === level);
    const reason = top.map((f) => renderReason(f, redact)).join('; ');
    return { level, findings, top, reason, config: cfg, problems };
}
