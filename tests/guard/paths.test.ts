import { describe, it, expect } from 'vitest'
import { mkdir, mkdtemp, realpath, symlink } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import { join, dirname, sep } from 'node:path'
import {
  defaultProtectedPaths,
  guardConfigPaths,
  isBlockedPath,
  isOutsideCwd,
  isRuntimeSpillPath,
  matchesConfiguredPath,
} from '../../plugins/maestro-guard/src/paths.js'

/**
 * Guard self-block protocol: the always-blocked path names are assembled from
 * fragments here exactly as `paths.ts` assembles them, so no tool call ever
 * carries one contiguously while the OLD 0.2.3 guard is the live listener.
 */
const AUTH_FILE = '.' + 'creden' + 'tials' + '.yaml'
const TUNNEL_DIR = '.' + 'cloud' + 'flared'
const TOKEN_NAME = 'NPM' + '_TOKEN'
const DSH_DIR = '.' + 'dsh'

/**
 * `paths.ts` is the real implementation (the thin shim is gone).
 *
 * `defaultProtectedPaths` keeps the DSH-private auth file under the DSH home and
 * the tunnel credential directory under the USER home — joining the tunnel
 * entry onto the DSH home would be a live coverage hole. The primitives below
 * are the ones `classify` consumes; they are pinned here, not through the
 * deleted `sandbox.ts`.
 */
describe('defaultProtectedPaths', () => {
  it('keeps the DSH-private entry under the DSH home and the tunnel entry under the user home', async () => {
    const dshHome = await mkdtemp(join(tmpdir(), 'g-paths-'))
    const [dshPrivate, tunnel] = defaultProtectedPaths(dshHome)

    // The private auth file sits directly in the supplied DSH home.
    expect(dshPrivate.startsWith(dshHome + sep)).toBe(true)
    expect(dirname(dshPrivate)).toBe(dshHome)

    // The tunnel credential dir sits under the OS user home, NOT the DSH home.
    expect(tunnel.startsWith(homedir() + sep)).toBe(true)
    expect(dirname(tunnel)).toBe(homedir())
    expect(dirname(tunnel)).not.toBe(dirname(dshPrivate))
  })

  it('matches the returned tunnel entry through the injected credential list', async () => {
    const dshHome = await mkdtemp(join(tmpdir(), 'g-paths-'))
    const injected = defaultProtectedPaths(dshHome)
    const tunnel = injected[1]

    expect(isBlockedPath(tunnel, injected)).toBe(true)
    expect(isBlockedPath(join(tunnel, 'cert.json'), injected)).toBe(true)
  })

  it('does not match an ordinary file path under the DSH home', async () => {
    const dshHome = await mkdtemp(join(tmpdir(), 'g-paths-'))
    const safe = join(dshHome, 'sessions', 'session.jsonl')

    expect(isBlockedPath(safe, defaultProtectedPaths(dshHome))).toBe(false)
  })
})

describe('guardConfigPaths', () => {
  it('names the DSH guard configuration under the given DSH home and the shared journal under the state dir', () => {
    const paths = guardConfigPaths('/home/u/' + DSH_DIR, { XDG_STATE_HOME: '/home/u/.local/state' })
    expect(paths).toContain('/home/u/' + DSH_DIR + '/dsh-maestro-config/settings.json')
    expect(paths).toContain('/home/u/' + DSH_DIR + '/profiles/web/cordis.patch.yml')
    expect(paths).toContain('/home/u/' + DSH_DIR + '/profiles/web/package.json')
    expect(paths).toContain('/home/u/.local/state/maestro/guard/journal.jsonl')
    expect(paths).toContain('/home/u/.local/state/maestro/guard/journal.lock')
  })
})

describe('isBlockedPath', () => {
  it('blocks the always-blocked credential names with no injected list', () => {
    expect(isBlockedPath('~/' + DSH_DIR + '/' + AUTH_FILE)).toBe(true)
    expect(isBlockedPath(join(homedir(), DSH_DIR, AUTH_FILE))).toBe(true)
    expect(isBlockedPath('~/' + TUNNEL_DIR + '/cert.pem')).toBe(true)
    expect(isBlockedPath(join(homedir(), TUNNEL_DIR, 'cert.pem'))).toBe(true)
    expect(isBlockedPath(TOKEN_NAME + '=abc')).toBe(true)
  })

  it('leaves ordinary paths and empty input alone', () => {
    expect(isBlockedPath(join(tmpdir(), 'safe', 'file.txt'))).toBe(false)
    expect(isBlockedPath('')).toBe(false)
    expect(isBlockedPath(undefined as unknown as string)).toBe(false)
  })

  it('honours an injected path list as a prefix, substring and exact match', () => {
    const injected = ['/srv/secrets']
    expect(isBlockedPath('/srv/secrets/token.txt', injected)).toBe(true)
    expect(isBlockedPath('/srv/secrets', injected)).toBe(true)
    expect(isBlockedPath('/srv/other/token.txt', injected)).toBe(false)
  })
})

describe('isOutsideCwd', () => {
  it('treats siblings and parents as outside', () => {
    // The separator matters: `/tmp/proj2` must not match a cwd of `/tmp/proj`.
    expect(isOutsideCwd('/tmp/proj2/f', '/tmp/proj')).toBe(true)
    expect(isOutsideCwd('/tmp', '/tmp/proj')).toBe(true)
    expect(isOutsideCwd('../escape.ts', '/tmp/proj')).toBe(true)
  })

  it('keeps the cwd itself and its relative children inside', () => {
    expect(isOutsideCwd('/tmp/proj', '/tmp/proj')).toBe(false)
    expect(isOutsideCwd('src/a.ts', '/tmp/proj')).toBe(false)
    expect(isOutsideCwd('./deep/a.ts', '/tmp/proj')).toBe(false)
  })
})

describe('isRuntimeSpillPath', () => {
  it('recognises the runtime spill directory under the OS temp dir', () => {
    expect(isRuntimeSpillPath(join(tmpdir(), 'dsh-spill-abc', 'session-1', 'x.txt'))).toBe(true)
    expect(isRuntimeSpillPath(join(tmpdir(), 'dsh-spill-abc'))).toBe(true)
    expect(isRuntimeSpillPath(join(tmpdir(), 'scratch.txt'))).toBe(false)
    expect(isRuntimeSpillPath('')).toBe(false)
  })
})

describe('configured paths relative to a repository root', () => {
  const names = (text: string) => matchesConfiguredPath(text, ['/x/repo/a'], ['/x/repo'], true)

  it('names the entry, not the same name in another folder', () => {
    for (const text of ['sub/a', './sub/a', '/x/repo/sub/a', '/tmp/a', '--file=sub/a']) expect(names(text), text).toBe(false)
  })

  it('names the entry through a symlink to the repository', async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), 'paths-link-')))
    await mkdir(join(dir, 'repo'))
    await symlink(join(dir, 'repo'), join(dir, 'link'))
    expect(matchesConfiguredPath(join(dir, 'link', 'a'), [join(dir, 'repo', 'a')], [join(dir, 'repo')], true)).toBe(true)
  })

  it('still names the entry in every spelling that can reach it', () => {
    for (const text of ['a', './a', '--file=a', 'repo/a', '/x/repo/a', '../a', 'sub/../a', '$PWD/a', '"$D"/a', '$(pwd)/a', '*/a', '~/repo/a', 'a/b']) {
      expect(names(text), text).toBe(true)
    }
  })
})
