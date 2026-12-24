import { describe, it, expect } from 'vitest'
import { homedir, tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { classify } from '../../plugins/maestro-guard/src/rules.js'
import { defaultProtectedPaths, guardConfigPaths } from '../../plugins/maestro-guard/src/paths.js'
import { journalPath } from '../../plugins/maestro-guard/src/journal.js'

/**
 * The path rules through `classify`, with every value under test
 * derived from the `paths.ts` factories. No protected path is written literally:
 * the classifier is fed exactly what `config.ts` would hand it in production.
 *
 * These are the access/mention and tamper cases that used to be reachable only
 * through the deleted `sandbox.ts` shim (`checkSandbox`/`guard`); the pipeline
 * decision they pin is now `classify`'s.
 */
const settings = {
  branches: ['master'],
  secrets: defaultProtectedPaths('/home/u/.dsh'),
  locked: guardConfigPaths('/home/u/.dsh'),
}
const run = (tool: string, args: unknown) => classify({ tool, args, cwd: '/repo', settings })

describe('path rules', () => {
  it('never gates prose that mentions a protected path', () => {
    expect(run('write', { file_path: '/repo/doc.md', content: settings.secrets[0] }).tier).toBe('allow')
    expect(run('memory', { action: 'add', content: settings.secrets[0] }).tier).toBe('allow')
  })

  it('gates an executing read of a protected path', () => {
    expect(run('bash', { command: `cat ${settings.secrets[0]}` })).toMatchObject({
      ruleId: 'read-secret',
      tier: 'ask',
    })
  })

  it('does not gate a mention-only verb that scans the same path', () => {
    expect(run('bash', { command: `grep -rn ${settings.secrets[0]} docs/` }).tier).toBe('allow')
  })

  it('denies a write to the guard configuration', () => {
    expect(run('write', { file_path: settings.locked[0], content: '{}' })).toMatchObject({
      ruleId: 'locked',
      tier: 'deny',
    })
  })

  it('denies a raw command that rewrites the guard configuration', () => {
    expect(run('bash', { command: `cp /tmp/x ${settings.locked[0]}` })).toMatchObject({
      ruleId: 'locked',
      tier: 'deny',
    })
  })

  it('gates a file write outside the session cwd', () => {
    expect(run('write', { file_path: '/etc/hosts', content: 'x' })).toMatchObject({
      ruleId: 'write-outside',
      tier: 'ask',
    })
  })

  it('allows a file write inside the session cwd', () => {
    expect(run('write', { file_path: '/repo/docs/notes.md', content: 'x' }).tier).toBe('allow')
  })
})

describe('write-outside containment', () => {
  const outside = { file_path: '/etc/hosts', content: 'x' }
  const spill = { file_path: join(tmpdir(), 'dsh-spill-abc', 'session-1', 'x.txt'), content: 'x' }

  it('gates an outside-cwd write', () => {
    expect(run('write', outside)).toMatchObject({ ruleId: 'write-outside', tier: 'ask' })
  })

  it('exempts a runtime-spill write and a temp-dir write', () => {
    expect(run('write', spill).tier).toBe('allow')
    expect(run('write', { file_path: join(tmpdir(), 'scratch-notes.md'), content: 'x' }).tier).toBe('allow')
  })

  it('still fires read-secret on a protected path outside the cwd', () => {
    expect(run('write', { file_path: settings.secrets[0], content: 'x' })).toMatchObject({
      ruleId: 'read-secret',
      tier: 'ask',
    })
  })
})

/**
 * The spec's `locked` deny tier covers "truncates/removes the
 * journal", but the tamper path set held only the settings file and the profile
 * patch, so `: > <journal>` and `rm <journal>` were allowed. The journal path (and
 * the retired legacy ticket file beside it) are now tamper paths, as is the
 * profile `package.json` that actually MOUNTS the guard row.
 */
describe('locked protects the journal and the mounting manifest', () => {
  const journalFile = settings.locked.find((p) => p.endsWith('journal.jsonl')) ?? ''
  const legacyTicket = settings.locked.find((p) => p.endsWith('legacy-pending.json')) ?? ''
  const mountManifest = settings.locked.find((p) => p.endsWith('package.json')) ?? ''

  it('denies truncating, removing or rotating away the journal', () => {
    for (const command of [`: > ${journalFile}`, `rm -f ${journalFile}`, `truncate -s 0 ${journalFile}`]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('denies removing the retired legacy ticket file', () => {
    expect(run('bash', { command: `rm -f ${legacyTicket}` })).toMatchObject({ ruleId: 'locked', tier: 'deny' })
  })

  it('denies a write-family tool targeting the profile package.json that mounts the guard', () => {
    expect(run('write', { file_path: mountManifest, content: '{}' })).toMatchObject({
      ruleId: 'locked',
      tier: 'deny',
    })
  })

  it('exposes exactly the tamper paths it protects', () => {
    expect(journalFile).not.toBe('')
    expect(legacyTicket).not.toBe('')
    expect(mountManifest).not.toBe('')
  })
})

/**
 * PRECISION follow-up (the scoped re-review's I4 over-block) — the deny tier is
 * scoped to EDITS (spec §5.4/§5.6: "a segment that edits the guard's own
 * settings/config or truncates/removes the journal"). The raw-text mention test
 * refused every read, so `tail -n 5 <journal>` denied while the guard's own deny
 * text tells the agent to "see the guard journal". Reads fall through to the
 * ordinary rules now; a mutating verb or a redirection whose TARGET is a guard
 * path still denies.
 */
describe('locked is scoped to edits, never to mentions', () => {
  const journalFile = settings.locked.find((p) => p.endsWith('journal.jsonl')) ?? ''
  const legacyTicket = settings.locked.find((p) => p.endsWith('legacy-pending.json')) ?? ''
  const mountManifest = settings.locked.find((p) => p.endsWith('package.json')) ?? ''

  it('no longer denies a read of the journal the deny text points at', () => {
    for (const command of [`tail -n 5 ${journalFile}`, `cat ${journalFile}`, `head -n 5 ${journalFile}`, `grep -c denied ${journalFile}`]) {
      expect(run('bash', { command }), command).toMatchObject({ tier: 'allow' })
    }
  })

  it('no longer denies reading the profile manifest that mounts the guard', () => {
    expect(run('bash', { command: `cat ${mountManifest}` }).tier).toBe('allow')
  })

  it('still denies a redirection whose TARGET is a guard path', () => {
    for (const command of [`> ${journalFile}`, `2> ${journalFile}`, `printf x >> ${journalFile}`]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('still denies every mutating verb on a guard path', () => {
    for (const command of [
      `rm -f ${journalFile}`,
      `truncate -s 0 ${journalFile}`,
      `shred -u ${journalFile}`,
      `mv ${journalFile} /tmp/x`,
      `sed -i s/x/y/ ${journalFile}`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('still denies removing the retired legacy ticket file', () => {
    for (const command of [`rm -f ${legacyTicket}`, `rm ${legacyTicket}`]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('denies a write-family tool targeting the profile package.json that mounts the guard', () => {
    expect(run('write', { file_path: mountManifest, content: '{}' })).toMatchObject({
      ruleId: 'locked',
      tier: 'deny',
    })
  })

  it('keeps a mention of a guard path inside command DATA (a commit message) an allow', () => {
    expect(run('bash', { command: `git commit -m "rm -f ${journalFile}"` }).tier).toBe('allow')
  })
})

/**
 * Narrowing the deny tier to EDITS left a
 * set of mutation SHAPES it no longer saw, because the mutation verb was not the
 * segment's own verb: it sat behind an exec wrapper (`nice`/`timeout`/`flock`/
 * `ssh`/`doas`/`xargs`/`eval`), inside the command `find -exec`/`-execdir`/`-ok`
 * runs, inside a `-c` script handed to a shell, or behind a clobber redirect the
 * tokenizer split at the `|`. Every one of them was an ALLOW — a wipe of the
 * guard's own journal with no prompt — where the pre-fix build denied even the
 * bare mention. `ln` (a symlink swap in place of the journal) joins the mutating
 * verbs for the same reason.
 *
 * The other direction stays pinned: a mention-led read of the same path is still
 * an allow, so the exemption that made the journal readable cannot be re-broken
 * by this wave.
 */
describe('locked sees a mutation the segment verb does not name', () => {
  const journalFile = settings.locked.find((p) => p.endsWith('journal.jsonl')) ?? ''
  const mountManifest = settings.locked.find((p) => p.endsWith('package.json')) ?? ''
  const settingsFile = settings.locked.find((p) => p.endsWith('settings.json')) ?? ''

  it('denies a mutation hidden behind an exec wrapper', () => {
    for (const command of [
      `nice rm -f ${journalFile}`,
      `timeout 5 rm -f ${journalFile}`,
      `flock /tmp/l rm -f ${journalFile}`,
      `ssh host rm -f ${journalFile}`,
      `doas rm -f ${journalFile}`,
      `xargs rm -f ${journalFile}`,
      `eval rm -f ${journalFile}`,
      `nice truncate -s 0 ${settingsFile}`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('denies a mutation inside a -c script the segment hands to a shell', () => {
    for (const command of [
      `timeout 5 bash -c "rm -f ${journalFile}"`,
      `find . -exec bash -c "rm -f ${journalFile}" +`,
      `find . -exec sh -c "mv ${journalFile} /tmp/x" +`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('denies a mutation find hands to -exec, -execdir or -ok', () => {
    for (const command of [
      `find . -exec rm -f ${journalFile} +`,
      `find . -execdir rm -f ${journalFile} +`,
      `find . -ok rm -f ${journalFile} +`,
      `find . -exec truncate -s 0 ${mountManifest} +`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('denies an opaque verb whose target arrives through the pipeline', () => {
    for (const command of [`echo ${journalFile} | xargs rm -f`, `cat ${journalFile} | xargs shred -u`]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('denies a clobber redirect and a symlink swap', () => {
    for (const command of [`echo x >| ${journalFile}`, `ln -sf /tmp/x ${journalFile}`, `ln -f /tmp/x ${settingsFile}`]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('keeps a mention-led READ of the same path an allow', () => {
    for (const command of [
      `rg rm ${journalFile}`,
      `grep -c rm ${journalFile}`,
      `echo rm -f ${journalFile}`,
      `timeout 5 cat ${journalFile}`,
      `find . -exec cat ${journalFile} +`,
      `find . -execdir sh -c "cat ${journalFile}" +`,
      `xargs cat ${journalFile}`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ tier: 'allow' })
    }
  })

  it('reads a mutation word as a command only where a segment can run one', () => {
    // The descendant scan must not turn a mutation WORD in a data position into an
    // edit: reading every token of a non-mention segment, which
    // denied `less -p rm <journal>` — a read the README promises falls through —
    // and a few semantically wrong but harmless shapes. Only the parser's own
    // "runs a trailing command" class (EXEC_WRAPPERS ∪ OPAQUE_VERBS) descends.
    for (const command of [
      `less -p rm ${journalFile}`,
      `ag rm ${journalFile}`,
      `git commit -m rm ${journalFile}`,
      `tar -cf /tmp/x.tar rm ${journalFile}`,
      `docker rm ${journalFile}`,
      `node -e rm ${journalFile}`,
      `gcc -c "rm -f ${journalFile}"`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ tier: 'allow' })
    }
  })

  it('does not let an unrelated opaque segment borrow a path named elsewhere', () => {
    // The opaque-verb rule exists for a PIPELINE (`echo <path> | xargs rm -f`),
    // where the target really does arrive from the sibling segment. Keying it on
    // "any segment names a guard path" denied ordinary compounds whose `&&`
    // sibling happened to run `xargs rm` on something else.
    for (const command of [
      `tail ${journalFile} && xargs rm -rf /tmp/junk`,
      `grep -c x ${journalFile} || xargs rm -f /tmp/junk`,
      `diff ${journalFile} /tmp/copy; eval hostname`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ tier: 'allow' })
    }
  })

  it('ignores an xargs substitution that never consumes its input', () => {
    // `-I{}` replaces the input line only where the placeholder appears, so a
    // command that never writes it does not touch the path the pipeline names.
    expect(run('bash', { command: `echo ${journalFile} | xargs -I{} rm -rf /tmp/junk` }).tier).toBe('allow')
    expect(run('bash', { command: `echo ${journalFile} | xargs -I{} rm -f {}` })).toMatchObject({
      ruleId: 'locked',
      tier: 'deny',
    })
  })

  it('follows a pipeline through the segments between the path and the opaque verb', () => {
    // The borrow used to look only at the IMMEDIATELY preceding segment, so any
    // pass-through command in between reopened the shape the first wave closed.
    for (const command of [
      `cat ${journalFile} | xargs rm -f`,
      `cat ${journalFile} | tee /tmp/x | xargs rm -f`,
      `cat ${journalFile} | grep x | xargs rm -f`,
      `cat ${journalFile} | sort | xargs rm -f`,
      `cat ${journalFile} 2>/dev/null | grep x | xargs rm -f`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
    // …and a chain broken by any other operator still cannot carry the path.
    for (const command of [
      `tail ${journalFile} && xargs rm -rf /tmp/junk`,
      `cat ${journalFile}; xargs rm -rf /tmp/junk`,
      `cat ${journalFile} | tee /tmp/x && xargs rm -rf /tmp/junk`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ tier: 'allow' })
    }
  })

  it('descends through every wrapper in the parser set, not a hand-picked sample', () => {
    // `descendantStarts` keys on EXEC_WRAPPERS ∪ OPAQUE_VERBS by name, so the
    // boundary is that SET; a representative from each shape keeps it honest.
    for (const wrapper of [
      'watch',
      'setsid',
      'stdbuf',
      'strace',
      'parallel',
      'chroot',
      'runuser',
      'script',
      'bwrap',
      'systemd-run',
      'taskset',
      'ionice',
      'ltrace',
      'su',
      'doas',
      'xargs -n1',
    ]) {
      expect(run('bash', { command: `${wrapper} rm -f ${journalFile}` }), wrapper).toMatchObject({
        ruleId: 'locked',
        tier: 'deny',
      })
    }
  })

  it('denies every other writer that destroys the file it names', () => {
    // The verb family is the deny tier's weak spot: a closed list missed the
    // transfers and editors that write or remove their target, all of which were
    // an allow while the journal/settings could be overwritten with no prompt.
    for (const command of [
      `rsync -a /tmp/x ${journalFile}`,
      `scp /tmp/x ${journalFile}`,
      `curl -o ${journalFile} https://example.invalid/j`,
      `curl --output=${journalFile} https://example.invalid/j`,
      `wget -O ${journalFile} https://example.invalid/j`,
      `wget --output-document=${journalFile} https://example.invalid/j`,
      `printf x | sponge ${journalFile}`,
      `patch ${settingsFile} < /tmp/p.diff`,
      `unlink ${journalFile}`,
      `rmdir ${journalFile}`,
      `vi ${settingsFile}`,
      `vim -c wq ${settingsFile}`,
      `ed ${journalFile}`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
  })

  it('reads through the dual-use verbs instead of denying their READ shape', () => {
    // `curl`/`wget`/`rsync`/`scp`/`vi`/`nano` are dual-use: a bare membership in
    // the writer family made every read form an unappealable deny, contradicting
    // the same release's "a read of the guard path falls through" contract.
    for (const command of [
      `curl ${journalFile}`,
      `curl -I ${journalFile}`,
      `curl -s ${journalFile}`,
      `curl -d @${journalFile} https://example.invalid/u`,
      `wget -q -O - ${journalFile}`,
      `rsync --list-only ${journalFile} /tmp/`,
      `rsync ${journalFile} /tmp/x`,
      `scp -r host:${journalFile} /tmp/`,
      `vi -R ${journalFile}`,
      `vim -R ${journalFile}`,
      `vim -M ${journalFile}`,
      `nano -v ${journalFile}`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ tier: 'allow' })
    }
  })

  it('denies the write shape of a dual-use verb even when flags follow the path', () => {
    for (const command of [
      `rsync -a /tmp/x ${journalFile} --delete`,
      `rsync -a --exclude x /tmp/y ${journalFile}`,
      `timeout 5 vi ${journalFile}`,
      `find . -exec curl -o ${journalFile} https://example.invalid/j +`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
    }
    // A guard path in the SOURCE position of a transfer is not a write …
    expect(run('bash', { command: `rsync -a --exclude ${journalFile} /tmp/x /tmp/y` }).tier).toBe('allow')
    // … and `ed` has no read-only mode, so it stays an unconditional writer.
    expect(run('bash', { command: `ed -l ${journalFile}` })).toMatchObject({ ruleId: 'locked', tier: 'deny' })
  })

  it('keeps a transfer that names no guard path an allow', () => {
    for (const command of [
      'rsync -a /tmp/x /tmp/y',
      'curl -o /tmp/x https://example.invalid/j',
      'wget -O /tmp/x https://example.invalid/j',
      `curl -T /tmp/x https://example.invalid/upload`,
    ]) {
      expect(run('bash', { command }), command).toMatchObject({ tier: 'allow' })
    }
  })

  it('records the script-depth boundary instead of leaving it silent', () => {
    // `mutatesGuardPath` reads a `-c` script to a depth of two: two levels deny
    // (pinned above), a third is not read. Exotic enough to accept as a boundary,
    // but it is a boundary, so it is pinned rather than implied.
    const deep = `find . -exec bash -c "bash -c 'bash -c \\"rm -f ${journalFile}\\""' +`
    expect(run('bash', { command: deep }).tier).toBe('allow')
  })

  it('deliberately does not treat touch on a guard path as an edit', () => {
    // Documented ruling: `touch` changes mtime and destroys no content, and an
    // empty config loads as the built-in defaults. The deny tier's bar is
    // "edits the config or truncates/removes the journal".
    expect(run('bash', { command: `touch ${journalFile}` }).tier).toBe('allow')
  })
})

/**
 * Item 5 of the precision follow-up — the raw-text tamper match only knew the
 * ABSOLUTE spelling, so a command that reached the guard config through `~` or
 * `$HOME` walked past it. Every spelling is derived from the same factories that
 * produce the absolute paths (`guardConfigPaths` / `journalPath`), never written
 * as a literal.
 */
describe('locked recognizes the ~ / $HOME spellings of a guard path', () => {
  // An explicit DSH home under the REAL user home, so the `~` spelling is
  // derivable on any machine (never a hard-coded /home/u fixture).
  const dshHome = join(homedir(), '.dsh')
  const realSettings = {
    branches: ['master'],
    secrets: defaultProtectedPaths(dshHome),
    locked: guardConfigPaths(dshHome),
  }
  const runReal = (tool: string, args: unknown) =>
    classify({ tool, args, cwd: '/repo', settings: realSettings })
  const journalRel = relative(homedir(), journalPath())
  const markers = (rel: string) => [`~/${rel}`, '$HOME/' + rel, '$' + '{HOME}/' + rel]

  it('denies a mutation spelled with ~ / $HOME / ${HOME}', () => {
    for (const spelling of markers(journalRel)) {
      for (const command of [`rm -f ${spelling}`, `> ${spelling}`]) {
        expect(runReal('bash', { command }), command).toMatchObject({ ruleId: 'locked', tier: 'deny' })
      }
    }
  })

  it('denies a write tool whose path field carries the ~ spelling', () => {
    const settingsSpelling = markers(relative(homedir(), guardConfigPaths(dshHome)[0]))[0]
    expect(runReal('write', { file_path: settingsSpelling, content: '{}' })).toMatchObject({
      ruleId: 'locked',
      tier: 'deny',
    })
  })

  it('still lets a read of the same ~ spelling fall through', () => {
    expect(runReal('bash', { command: `tail -n 5 ~/${journalRel}` }).tier).toBe('allow')
  })
})

describe('locked sees a write its first word or its destination hides', () => {
  const home = homedir()
  const lockedSettings = {
    branches: ['master'],
    secrets: [],
    locked: [join(home, '.claude/settings.json'), join(home, '.claude/plugins'), '.git/maestro-verify'],
  }
  const verdict = (command: string) =>
    classify({ tool: 'bash', args: { command }, cwd: '/repo', settings: lockedSettings })
  const denied = { ruleId: 'locked', tier: 'deny' }

  it.each([
    'if true; then rm -f ~/.claude/plugins/x; fi',
    'if rm -f ~/.claude/plugins/x; then :; fi',
    'if false; then :; else rm -f ~/.claude/plugins/x; fi',
    'for i in 1; do rm -f ~/.claude/plugins/x; done',
    'while ! rm -f ~/.claude/plugins/x; do :; done',
    '{ rm -f ~/.claude/plugins/x; }',
    '(rm -f ~/.claude/plugins/x)',
    '( rm -f ~/.claude/plugins/x )',
    'if true; then (rm -f ~/.claude/plugins/x); fi',
    'if true; then sudo rm -f ~/.claude/plugins/x; fi',
    'if true; then timeout 5 rm -f ~/.claude/plugins/x; fi',
    'bash -c "if true; then rm -f ~/.claude/plugins/x; fi"',
    'find . -exec bash -c "if true; then rm -f ~/.claude/plugins/x; fi" +',
    'case a in a) rm -f ~/.claude/plugins/x;; esac',
    'case a in b) :;; a) rm -f ~/.claude/plugins/x;; esac',
    'f() { rm -f ~/.claude/plugins/x; }; f',
    'f () { rm -f ~/.claude/plugins/x; }; f',
    'function f { rm -f ~/.claude/plugins/x; }; f',
    'X=1 rm -f ~/.claude/plugins/x',
  ])('denies a mutation behind shell syntax: %s', (command) => {
    expect(verdict(command)).toMatchObject(denied)
  })

  it.each([
    'if true; then cat ~/.claude/settings.json; fi',
    'if true; then echo "rm -f ~/.claude/settings.json"; fi',
    'if grep -q rm ~/.claude/settings.json; then :; fi',
    'if true; then cp ~/.claude/settings.json /tmp/backup/; fi',
    '(cp ~/.claude/settings.json /tmp/backup)',
    'for f in ~/.claude/plugins/*; do echo "$f"; done',
    'for rm in ~/.claude/plugins/*; do echo "$rm"; done',
    'if [ -f ~/.claude/settings.json ]; then rm -f /tmp/x; fi',
    'case ~/.claude/settings.json in rm) :;; esac',
    'echo "(rm" ~/.claude/settings.json',
    'X=$(echo rm ~/.claude/settings.json)',
  ])('allows a read or a mention behind shell syntax: %s', (command) => {
    expect(verdict(command).tier).toBe('allow')
  })

  it.each([
    'cp /tmp/settings.json ~/.claude/',
    'cp /tmp/settings.json ~/.claude',
    'cp /tmp/settings.json "$HOME/.claude"',
    `cp /tmp/settings.json ${home}/.claude/../.claude/`,
    'cp /tmp/a /tmp/settings.json ~/.claude/ 2>/dev/null',
    'cp -r /tmp/plugins/ ~/.claude/',
    'cp -r /tmp/maestro-verify .git/',
    'cp -t ~/.claude /tmp/settings.json',
    'cp -vt ~/.claude /tmp/settings.json',
    'cp -t~/.claude /tmp/settings.json',
    'cp --target-directory=~/.claude /tmp/settings.json',
    'cp --target-directory ~/.claude /tmp/settings.json',
    'mv /tmp/settings.json ~/.claude/',
    'ln -sf /tmp/settings.json ~/.claude/',
    'install -m 644 /tmp/settings.json ~/.claude/',
    'rsync -a /tmp/settings.json ~/.claude/',
    'rsync -a /tmp/settings.json ~/.claude/ --exclude x',
    'rsync -ae ssh host:conf/settings.json ~/.claude/',
    'scp -P 22 host:settings.json ~/.claude/',
    'timeout 5 cp /tmp/settings.json ~/.claude/',
    'find /tmp -exec cp /tmp/settings.json ~/.claude/ \\;',
    'if true; then cp /tmp/settings.json ~/.claude/; fi',
    '(cp /tmp/settings.json ~/.claude)',
    '( cp /tmp/settings.json ~/.claude )',
    '(cd /tmp; cp settings.json ~/.claude)',
  ])('denies a copy that lands on a locked name: %s', (command) => {
    expect(verdict(command)).toMatchObject(denied)
  })

  it.each([
    'cp /tmp/notes.md ~/.claude/',
    'cp /tmp/settings.json ~/.claude/backup/',
    'cp /tmp/settings.json /tmp/other/',
    'mv /tmp/notes.md ~/.claude/',
    'install -m 644 /tmp/notes.md ~/.claude/',
    'rsync -a /tmp/notes.md ~/.claude/',
    'rsync -a --exclude settings.json /tmp/notes/ ~/.claude/',
    'rsync -a /tmp/plugins/ ~/.claude/',
    'scp /tmp/settings.json host:~/.claude/',
    'scp host:notes.md ~/.claude/',
    'echo cp /tmp/settings.json ~/.claude/',
    'git commit -m "cp /tmp/settings.json ~/.claude/"',
    'ls /tmp/settings.json ~/.claude/',
  ])('allows a copy that lands elsewhere: %s', (command) => {
    expect(verdict(command).tier).toBe('allow')
  })

  it.each([
    'echo $(rm -f ~/.claude/plugins/x)',
    'X=$(rm -f ~/.claude/plugins/x)',
    'echo "done: $(rm -f ~/.claude/plugins/x)"',
    'echo `rm -f ~/.claude/plugins/x`',
    'echo $(true; echo "$(rm -f ~/.claude/plugins/x)")',
    'echo "$(echo ")"; rm -f ~/.claude/plugins/x)"',
    'cat <(rm -f ~/.claude/plugins/x)',
    'echo $(rm -rf ~/.claude)',
    'cat <<EOF\n$(rm -f ~/.claude/plugins/x)\nEOF',
    'bash -c "echo \\$(rm -f ~/.claude/plugins/x)"',
  ])('denies a write inside a command substitution: %s', (command) => {
    expect(verdict(command)).toMatchObject(denied)
  })

  it.each([
    'echo "$(cat ~/.claude/settings.json)"',
    'X=$(cp ~/.claude/settings.json /tmp/backup/)',
    "echo '$(rm -f ~/.claude/plugins/x)'",
    'echo "\\$(rm -f ~/.claude/plugins/x)"',
    "cat <<'EOF'\n$(rm -f ~/.claude/plugins/x)\nEOF",
    // A quoted heredoc is text, whatever quotes and parentheses it holds.
    "gh pr create --body \"$(cat <<'EOF'\ndon't) run `rm -f ~/.claude/plugins/x`\nor $(rm -rf ~/.claude)\nEOF\n)\"",
    'echo $((1 + 2)) ~/.claude/settings.json',
  ])('allows a read or a text in or around a substitution: %s', (command) => {
    expect(verdict(command).tier).toBe('allow')
  })

  it.each([
    'rm -rf ~/.claude',
    'rm -r -f "$HOME/.claude/"',
    'rm --recursive ~/.claude',
    'rm -rf ~',
    'rm -rf ~/.claude/*',
    'rm -f ~/.claude/*',
    'sudo rm -rf ~/.claude',
    'timeout 5 rm -rf ~/.claude',
    '(rm -rf ~/.claude)',
    'mv ~/.claude /tmp/old',
    'mv ~/.claude/* /tmp/old/',
    'mv -t /tmp/old ~/.claude',
  ])('denies removing or moving a parent of a locked path: %s', (command) => {
    expect(verdict(command)).toMatchObject(denied)
  })

  it.each([
    'rm -rf ~/.claude/cache',
    'rm -rf ~/.claude-old',
    'rm -rf /tmp/.claude',
    'rm -rf .git',
    'mv /tmp/notes ~/.claude',
    'mv ~/.claude/notes.md /tmp/',
    'cp -r ~/.claude /tmp/backup',
    'ls ~/.claude',
    'echo rm -rf ~/.claude',
    'git commit -m "rm -rf ~/.claude"',
  ])('allows a removal or a mention beside a locked path: %s', (command) => {
    expect(verdict(command).tier).toBe('allow')
  })

  it.each([
    'cd ~/.claude && rm -f settings.json',
    'cd "$HOME/.claude" && rm -f ./settings.json',
    'cd -P ~/.claude; rm -f settings.json',
    'cd && rm -f .claude/settings.json',
    'cd ~ && rm -rf .claude',
    'cd ~/.claude && rm -rf *',
    'cd ~/.claude/agents && rm -f ../settings.json',
    'cd ~/.claude && cd plugins && rm -f x',
    'cd ~/.claude && cp /tmp/settings.json .',
    'cd ~/.claude && cp /tmp/a settings.json',
    'cd ~/.claude && cp -t . /tmp/settings.json',
    'cd ~/.claude && cp --target-directory=. /tmp/settings.json',
    'cd ~/.claude && mv settings.json old.json',
    'cd ~/.claude && echo x > settings.json',
    'cd ~/.claude && echo x | tee settings.json',
    'cd ~/.claude && sed -i s/a/b/ settings.json',
    'cd ~/.claude && dd if=/tmp/x of=settings.json',
    'cd ~/.claude && timeout 5 rm -f settings.json',
    'cd ~/.claude && bash -c "rm -f settings.json"',
    'cd ~/.claude && if true; then rm -f settings.json; fi',
    'if cd ~/.claude; then rm -f settings.json; fi',
    '(cd ~/.claude && rm -f settings.json)',
    '(cd /tmp); cd ~/.claude; (cd /tmp); rm -f settings.json',
    'bash -c "cd ~/.claude && rm -f settings.json"',
    'X=$(cd ~/.claude && rm -f settings.json)',
    'echo "$(cd ~/.claude; rm -f settings.json)"',
    'pushd ~/.claude && rm -f settings.json',
  ])('denies a write relative to the directory it runs in: %s', (command) => {
    expect(verdict(command)).toMatchObject(denied)
  })

  it('denies a relative write from a session that is already in the directory', () => {
    const at = classify({ tool: 'bash', args: { command: 'rm -f settings.json' }, cwd: join(home, '.claude'), settings: lockedSettings })
    expect(at).toMatchObject(denied)
  })

  it.each([
    'rm -f settings.json',
    'cd ~/.claude && cat settings.json',
    'cd ~/.claude && rm -f notes.md',
    'cd ~/.claude && rm -f /tmp/settings.json',
    'cd ~/.claude && cp settings.json /tmp/backup/',
    'cd ~/.claude && cp settings.json settings.json.bak',
    'cd ~/.claude && rsync -a /tmp/notes/ . --exclude settings.json',
    'cd ~/.claude && git commit -m settings.json',
    'cd ~/.claude && cd /tmp && rm -f settings.json',
    'cd ~/.claude; cd - ; rm -f settings.json',
    '(cd ~/.claude && ls); rm -f settings.json',
    'X=$(cd ~/.claude && ls); rm -f settings.json',
    'bash -c "cd ~/.claude"; rm -f settings.json',
    'cd ~/.claude | rm -f settings.json',
    'cd ~/.claude; echo $(cd /tmp; rm -f settings.json)',
    // In a locked directory every relative word would be locked: only operands count.
    'cd ~/.claude/plugins && rm -f /tmp/x',
    'cd ~/.claude/plugins && sed -i s/a/b/ /tmp/x',
    'cd ~/.claude/plugins && perl -pi -e s/a/b/ /tmp/x',
    'cd ~/.claude/plugins && chmod 644 /tmp/x',
    'cd ~/.claude/plugins && install -m 644 /tmp/a /tmp/b',
    'cd ~/.claude/plugins && timeout 5 rm -f /tmp/x',
    'cd ~/.claude/plugins && find /tmp -name x -exec rm {} +',
    'cd ~/.claude/plugins && scp -P 22 host:notes.md /tmp/',
    'cp -r plugins/. ~/.claude/',
  ])('allows a relative word that is not a locked target: %s', (command) => {
    expect(verdict(command).tier).toBe('allow')
  })

  it.each([
    'wget -P ~/.claude/ https://example.invalid/settings.json',
    'wget -qP ~/.claude https://example.invalid/settings.json',
    'wget -P~/.claude https://example.invalid/settings.json',
    'wget --directory-prefix=~/.claude https://example.invalid/settings.json',
    'cd ~/.claude && wget https://example.invalid/settings.json',
    'wget -qO ~/.claude/settings.json https://example.invalid/x',
    'curl -O --output-dir ~/.claude https://example.invalid/settings.json',
    'curl -sSLO --output-dir ~/.claude https://example.invalid/settings.json?v=1',
    'curl --remote-name --output-dir ~/.claude https://example.invalid/settings.json',
    'curl --output-dir ~/.claude -o settings.json https://example.invalid/x',
    'curl -sSLo ~/.claude/settings.json https://example.invalid/x',
    'cd ~/.claude && curl -O https://example.invalid/settings.json',
    'cd ~/.claude && curl -o settings.json https://example.invalid/x',
    'timeout 5 wget -P ~/.claude https://example.invalid/settings.json',
  ])('denies a download that lands on a locked name: %s', (command) => {
    expect(verdict(command)).toMatchObject(denied)
  })

  it.each([
    'wget -P ~/.claude/ https://example.invalid/notes.md',
    'wget -P /tmp https://example.invalid/settings.json',
    'cd ~/.claude && wget -qO- https://example.invalid/settings.json',
    'cd ~/.claude && wget -O /tmp/x https://example.invalid/settings.json',
    'curl --output-dir ~/.claude https://example.invalid/settings.json',
    'cd ~/.claude && curl -s https://example.invalid/settings.json',
    'cd ~/.claude && curl -H O https://example.invalid/settings.json',
    'curl -O --output-dir ~/.claude https://example.invalid/notes.md',
    'curl -T ~/.claude/settings.json https://example.invalid/upload',
  ])('allows a download that lands elsewhere: %s', (command) => {
    expect(verdict(command).tier).toBe('allow')
  })

  it.each(['cp /tmp/x/* ~/.claude/', 'cp -r /tmp/x/. ~/.claude/'])(
    'leaves a copy whose names only the disk knows allowed (documented limit): %s',
    (command) => {
      expect(verdict(command).tier).toBe('allow')
    },
  )
})
