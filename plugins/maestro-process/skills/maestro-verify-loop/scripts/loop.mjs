#!/usr/bin/env node
// Verification loop CLI. Every command prints one JSON object on stdout.
// Any error fails closed: verdict gated, reason error, exit 0.
import { label, report, stateDir } from './record.mjs'
import { readConfigs, resolve } from './resolve.mjs'

function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = {}
  const args = []
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (!a.startsWith('--')) { args.push(a); continue }
    const next = rest[i + 1]
    if (next === undefined || next.startsWith('--')) flags[a.slice(2)] = true
    else { flags[a.slice(2)] = next; i++ }
  }
  return { command, flags, args }
}

const commands = {
  resolve: ({ cwd }) => resolve(readConfigs(cwd)),
  report: () => ({ rows: report(stateDir()) }),
  label: ({ args: [id, value] }) => {
    if (!id || !value) throw new Error('usage: label <queue id> ok|defect:<slug>')
    label(stateDir(), id, value)
    return { labelled: id, value }
  },
}

export async function main(argv, { cwd = process.cwd() } = {}) {
  try {
    const { command, flags, args } = parseArgs(argv)
    const fn = commands[command]
    if (!fn) throw new Error(`unknown command ${command ?? '(none)'}; expected one of ${Object.keys(commands).join(', ')}`)
    return await fn({ cwd, flags, args })
  } catch (e) {
    return { verdict: 'gated', reasons: ['error'], error: e.message }
  }
}

const out = await main(process.argv.slice(2))
process.stdout.write(JSON.stringify(out) + '\n')
