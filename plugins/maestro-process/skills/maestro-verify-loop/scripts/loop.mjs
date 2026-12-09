#!/usr/bin/env node
// Verification loop CLI. Every command prints one JSON object on stdout.
// Any error fails closed: verdict gated, reason error, exit 0.
import { readConfigs, resolve } from './resolve.mjs'

function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = {}
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]
    if (!a.startsWith('--')) throw new Error(`unexpected argument ${a}`)
    const next = rest[i + 1]
    if (next === undefined || next.startsWith('--')) flags[a.slice(2)] = true
    else { flags[a.slice(2)] = next; i++ }
  }
  return { command, flags }
}

const commands = {
  resolve: ({ cwd }) => resolve(readConfigs(cwd)),
}

export async function main(argv, { cwd = process.cwd() } = {}) {
  try {
    const { command, flags } = parseArgs(argv)
    const fn = commands[command]
    if (!fn) throw new Error(`unknown command ${command ?? '(none)'}; expected one of ${Object.keys(commands).join(', ')}`)
    return await fn({ cwd, flags })
  } catch (e) {
    return { verdict: 'gated', reasons: ['error'], error: e.message }
  }
}

const out = await main(process.argv.slice(2))
process.stdout.write(JSON.stringify(out) + '\n')
