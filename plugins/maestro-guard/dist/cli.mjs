#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGuardConfig, userConfigPath } from './config.mjs';
import { evaluateCall } from './evaluate.mjs';
import { runVerify, verifyStatus } from './verify.mjs';
import { cleanPatterns, scanBlacklist, suggestFromHistory } from './blacklist.mjs';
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
async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin)
        chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks).toString('utf8');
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
        const evaluation = await evaluateCall({ tool: call.tool, args: call.args ?? {}, cwd: callCwd }, { env });
        const first = evaluation.top[0];
        const output = {
            tier: evaluation.level,
            ruleId: first?.ruleId ?? '',
            reason: evaluation.reason,
            target: first?.target ?? '',
        };
        return { code: 0, stdout: JSON.stringify(output) + '\n', stderr: '' };
    }
    if (command === 'verify') {
        if (rest.includes('--status')) {
            const status = verifyStatus(resolve(cwd), env);
            if (status.error !== undefined) {
                return { code: 2, stdout: '', stderr: `maestro-guard verify --status: ${status.error}\n` };
            }
            const ok = status.receipt !== undefined;
            return { code: ok ? 0 : 1, stdout: ok ? `pass ${status.tree}\n` : `no pass for ${status.tree}\n`, stderr: '' };
        }
        const lines = [];
        const code = await runVerify(resolve(cwd), { env, print: opts.print ?? ((line) => lines.push(line)) });
        return { code, stdout: lines.map((line) => line + '\n').join(''), stderr: '' };
    }
    if (command === 'blacklist') {
        const configArg = flagValue(rest, '--config');
        let config = {};
        if (configArg) {
            const configPath = resolve(cwd, configArg);
            let rawConfig;
            try {
                rawConfig = JSON.parse(await readFile(configPath, 'utf8'));
            }
            catch (e) {
                return { code: 1, stdout: '', stderr: `maestro-guard blacklist: cannot read config ${configPath}: ${e.message}\n` };
            }
            config = isPlainObject(rawConfig) ? rawConfig : {};
        }
        let roots = Array.isArray(config.roots) ? config.roots.filter((r) => typeof r === 'string') : [];
        if (!configArg) {
            try {
                const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
                    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
                }).trim();
                if (top)
                    roots = [top];
            }
            catch {
                roots = [];
            }
        }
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
        const patterns = cleanPatterns(userRes.config.blacklist);
        if (patterns.length === 0) {
            return {
                code: 1,
                stdout: '',
                stderr: `maestro-guard blacklist: no words configured; add them to the blacklist list in ${userConfigPath(env)}\n`,
            };
        }
        const stagedOnly = rest.includes('--staged');
        const suggest = !stagedOnly && (rest.includes('--suggest') || rest.includes('--fix'));
        const stagedCwdFlag = flagValue(rest, '--staged-cwd');
        const stagedCwd = stagedCwdFlag === undefined ? cwd : resolve(cwd, stagedCwdFlag);
        const result = scanBlacklist({ roots, patterns, allowlist, excludes, stagedOnly, stagedCwd, secretPatterns, cwd });
        const lines = [`[blacklist] ${patterns.length} patterns loaded from the user guard config (blacklist)`];
        if (result.hits.length > 0) {
            lines.push('', `[blacklist] ❌ ${result.hits.length} file(s) hit the blacklist${stagedOnly ? ' (staged)' : ''}:`);
            for (const h of result.hits) {
                lines.push(`  ${h.file}:${h.line}  pat=\`${h.pattern}\`  ...${h.snippet}...`);
            }
            lines.push('', 'Fix: replace with a placeholder and re-run.');
        }
        else {
            lines.push(`[blacklist] ✅ 0 hits — ${stagedOnly ? 'staged files clean' : 'tracked files clean'}.`);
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
        stderr: 'usage: maestro-guard <show [--json] | check --input <json|-> | verify [--status] | blacklist [--config <file>] [--staged] [--suggest]>\n',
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
/** Run the command line in this process. */
export function main() {
    return runCli(process.argv.slice(2), { cwd: process.cwd(), env: process.env, print: (line) => process.stdout.write(line + '\n') })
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
if (isMain)
    void main();
