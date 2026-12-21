#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGuardConfig, userConfigPath } from './config.mjs';
import { classify } from './rules.mjs';
import { decide, renderReason } from './decide.mjs';
import { redact } from './redact.mjs';
import { cleanPatterns, parsePatternsMarkdown, scanBlacklist, suggestFromHistory } from './blacklist.mjs';
import { TIERS } from './tiers.mjs';
function isPlainObject(v) {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function flagValue(args, name) {
    for (let i = 0; i < args.length; i++) {
        if (args[i] === name)
            return args[i + 1];
        if (args[i].startsWith(name + '='))
            return args[i].slice(name.length + 1);
    }
    return undefined;
}
function branchOf(dir) {
    if (!dir)
        return undefined;
    try {
        return execFileSync('git', ['branch', '--show-current'], { cwd: dir, timeout: 800, encoding: 'utf-8' }).trim() || undefined;
    }
    catch {
        return undefined;
    }
}
async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin)
        chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8');
}
function defaultStorePath(env) {
    const home = env.DSH_HOME || join(homedir(), '.dsh');
    return join(home, 'dsh-maestro-config', 'settings.json');
}
/** Map the previous DSH store document to a user guard config file. */
export function migrateStoreDocument(raw) {
    const domains = isPlainObject(raw) && isPlainObject(raw.domains) ? raw.domains : {};
    const guard = isPlainObject(domains.guard) ? domains.guard : {};
    const out = {};
    if (isPlainObject(guard.rules)) {
        const rules = {};
        for (const [rule, tier] of Object.entries(guard.rules)) {
            if (typeof tier === 'string' && TIERS.includes(tier))
                rules[rule] = tier;
        }
        if (Object.keys(rules).length > 0)
            out.rules = rules;
    }
    for (const key of ['protectedBranches', 'protectedPaths', 'guardPaths']) {
        if (Array.isArray(guard[key])) {
            const list = guard[key].filter((x) => typeof x === 'string');
            if (list.length > 0)
                out[key] = list;
        }
    }
    if (isPlainObject(guard.journal)) {
        const j = guard.journal;
        const journal = {};
        if (typeof j.enabled === 'boolean')
            journal.enabled = j.enabled;
        if (typeof j.allowCounters === 'boolean')
            journal.allowCounters = j.allowCounters;
        if (typeof j.retainDays === 'number' && Number.isInteger(j.retainDays) && j.retainDays > 0)
            journal.retainDays = j.retainDays;
        if (typeof j.retainFiles === 'number' && Number.isInteger(j.retainFiles) && j.retainFiles > 0)
            journal.retainFiles = j.retainFiles;
        if (Object.keys(journal).length > 0)
            out.journal = journal;
    }
    if (isPlainObject(guard.workingDirContainment)) {
        const c = guard.workingDirContainment;
        const containment = {};
        if (typeof c.enabled === 'boolean')
            containment.enabled = c.enabled;
        if (typeof c.spillReads === 'boolean')
            containment.spillReads = c.spillReads;
        if (Object.keys(containment).length > 0)
            out.workingDirContainment = containment;
    }
    if (isPlainObject(domains.guardBlacklist)) {
        const bl = domains.guardBlacklist;
        const blacklist = {};
        if (Array.isArray(bl.patterns)) {
            const patterns = bl.patterns.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean);
            if (patterns.length > 0)
                blacklist.patterns = patterns;
        }
        if (isPlainObject(bl.placeholders)) {
            const placeholders = {};
            for (const [k, v] of Object.entries(bl.placeholders))
                if (typeof v === 'string')
                    placeholders[k] = v;
            if (Object.keys(placeholders).length > 0)
                blacklist.placeholders = placeholders;
        }
        if (Object.keys(blacklist).length > 0)
            out.blacklist = blacklist;
    }
    return out;
}
/** Run one CLI invocation and return its streams and exit code. */
export async function runCli(args, opts = {}) {
    const cwd = opts.cwd ?? process.cwd();
    const env = opts.env ?? process.env;
    const command = args[0];
    const rest = args.slice(1);
    if (command === 'show') {
        const res = await loadGuardConfig({ cwd, env });
        if (rest.includes('--json')) {
            return {
                code: 0,
                stdout: JSON.stringify({ config: res.config, sources: res.sources, problems: res.problems }, null, 2) + '\n',
                stderr: '',
            };
        }
        const lines = ['effective config:', JSON.stringify(res.config, null, 2), 'sources:'];
        for (const [key, source] of Object.entries(res.sources))
            lines.push(`  ${key}: ${source}`);
        lines.push('problems:');
        if (res.problems.length === 0)
            lines.push('  (none)');
        else
            for (const problem of res.problems)
                lines.push(`  - ${problem}`);
        return { code: 0, stdout: lines.join('\n') + '\n', stderr: '' };
    }
    if (command === 'check') {
        const raw = flagValue(rest, '--input');
        if (raw === undefined)
            return { code: 1, stdout: '', stderr: 'maestro-guard check: --input <json|-> is required\n' };
        let text = raw;
        if (raw === '-') {
            text = opts.stdin !== undefined ? opts.stdin : await readStdin();
        }
        let call;
        try {
            call = JSON.parse(text);
        }
        catch (e) {
            return { code: 1, stdout: '', stderr: `maestro-guard check: invalid JSON input: ${e.message}\n` };
        }
        if (!isPlainObject(call) || typeof call.tool !== 'string') {
            return { code: 1, stdout: '', stderr: 'maestro-guard check: input must be a JSON object with a string tool\n' };
        }
        const callCwd = typeof call.cwd === 'string' ? call.cwd : cwd;
        const res = await loadGuardConfig({ cwd: callCwd, env });
        const cfg = res.config;
        const verdict = classify({
            tool: call.tool,
            args: call.args ?? {},
            cwd: callCwd,
            settings: {
                protectedBranches: cfg.protectedBranches,
                protectedPaths: cfg.protectedPaths,
                guardPaths: cfg.guardPaths,
                workingDirContainment: cfg.workingDirContainment,
            },
            branchOf,
        });
        const { tier } = decide(verdict, cfg.rules);
        const output = {
            tier,
            ruleId: verdict.ruleId,
            reason: renderReason(verdict, redact),
            target: verdict.target,
        };
        return { code: 0, stdout: JSON.stringify(output) + '\n', stderr: '' };
    }
    if (command === 'migrate') {
        const from = flagValue(rest, '--from') ?? defaultStorePath(env);
        const outPath = userConfigPath(env);
        const force = rest.includes('--force');
        if (existsSync(outPath) && !force) {
            return { code: 1, stdout: '', stderr: `maestro-guard migrate: ${outPath} already exists; pass --force to overwrite\n` };
        }
        let raw;
        try {
            raw = JSON.parse(await readFile(from, 'utf8'));
        }
        catch (e) {
            return { code: 1, stdout: '', stderr: `maestro-guard migrate: cannot read ${from}: ${e.message}\n` };
        }
        const migrated = migrateStoreDocument(raw);
        await mkdir(dirname(outPath), { recursive: true, mode: 0o700 });
        await writeFile(outPath, JSON.stringify(migrated, null, 2) + '\n', { mode: 0o600 });
        return { code: 0, stdout: `wrote ${outPath}\n`, stderr: '' };
    }
    if (command === 'blacklist') {
        const configArg = flagValue(rest, '--config');
        if (!configArg) {
            return { code: 1, stdout: '', stderr: 'usage: maestro-guard blacklist --config <file> [--staged] [--suggest] [--patterns-file <file>]\n' };
        }
        const configPath = resolve(cwd, configArg);
        let rawConfig;
        try {
            rawConfig = JSON.parse(await readFile(configPath, 'utf8'));
        }
        catch (e) {
            return { code: 1, stdout: '', stderr: `maestro-guard blacklist: cannot read config ${configPath}: ${e.message}\n` };
        }
        const config = isPlainObject(rawConfig) ? rawConfig : {};
        const roots = Array.isArray(config.roots) ? config.roots.filter((r) => typeof r === 'string') : [];
        const allowlist = Array.isArray(config.allowlist)
            ? config.allowlist
            : undefined;
        const excludes = {
            dirs: Array.isArray(config.excludeDirs) ? config.excludeDirs.filter((x) => typeof x === 'string') : undefined,
            files: Array.isArray(config.excludeFiles) ? config.excludeFiles.filter((x) => typeof x === 'string') : undefined,
        };
        const secretPatterns = Array.isArray(config.secretPatterns)
            ? config.secretPatterns.filter((x) => typeof x === 'string')
            : undefined;
        const userRes = await loadGuardConfig({ cwd, env });
        let patterns = cleanPatterns(userRes.config.blacklist?.patterns ?? []);
        let patternSource = 'the user guard config (blacklist.patterns)';
        if (patterns.length === 0) {
            const pf = flagValue(rest, '--patterns-file')
                ?? (typeof config.patternsFile === 'string' ? config.patternsFile : undefined);
            if (pf) {
                const pfPath = resolve(cwd, pf);
                try {
                    patterns = parsePatternsMarkdown(await readFile(pfPath, 'utf8'));
                    patternSource = pfPath;
                }
                catch (e) {
                    return { code: 1, stdout: '', stderr: `maestro-guard blacklist: cannot read patterns file ${pfPath}: ${e.message}\n` };
                }
            }
        }
        const stagedOnly = rest.includes('--staged');
        const suggest = !stagedOnly && (rest.includes('--suggest') || rest.includes('--fix'));
        const stagedCwdFlag = flagValue(rest, '--staged-cwd');
        const stagedCwd = stagedCwdFlag === undefined ? cwd : resolve(cwd, stagedCwdFlag);
        const result = scanBlacklist({ roots, patterns, allowlist, excludes, stagedOnly, stagedCwd, secretPatterns, cwd });
        const lines = [`[blacklist] ${patterns.length} patterns loaded from ${patternSource}`];
        if (result.hits.length > 0) {
            lines.push('', `[blacklist] ❌ ${result.hits.length} file(s) hit the blacklist${stagedOnly ? ' (staged)' : ''}:`);
            for (const h of result.hits) {
                lines.push(`  ${h.file}:${h.line}  pat=\`${h.pattern}\`  ...${h.snippet}...`);
            }
            lines.push('', 'Fix: replace with placeholder (see docs/PUBLIC_WORD_BLACKLIST.md tables) and re-run.');
        }
        else {
            lines.push(`[blacklist] ✅ 0 hits — ${stagedOnly ? 'staged files clean' : 'public repos clean (HEAD)'}.`);
        }
        if (suggest) {
            const suspects = suggestFromHistory(roots, cwd, patterns);
            if (suspects.length > 0) {
                lines.push('', '[suggest] Recent history suspects (90d log):');
                for (const [slug, count] of suspects)
                    lines.push(`  ${slug}  (${count}x)`);
            }
            else {
                lines.push('', '[suggest] No new suspects from recent history (beyond existing blacklist).');
            }
        }
        return { code: result.hits.length > 0 ? 1 : 0, stdout: lines.join('\n') + '\n', stderr: '' };
    }
    return {
        code: 1,
        stdout: '',
        stderr: 'usage: maestro-guard <show [--json] | check --input <json|-> | migrate [--from <settings.json>] [--force] | blacklist --config <file> [--staged] [--suggest] [--patterns-file <file>]>\n',
    };
}
const isMain = (() => {
    try {
        return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    }
    catch {
        return false;
    }
})();
if (isMain) {
    runCli(process.argv.slice(2), { cwd: process.cwd(), env: process.env })
        .then(({ code, stdout, stderr }) => {
        if (stdout)
            process.stdout.write(stdout);
        if (stderr)
            process.stderr.write(stderr);
        process.exitCode = code;
    })
        .catch((e) => {
        process.stderr.write(`maestro-guard: ${e?.message ?? String(e)}\n`);
        process.exitCode = 1;
    });
}
