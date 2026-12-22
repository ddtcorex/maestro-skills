export { classify, classifyAll, RULE_IDS, DEFAULT_TIERS } from './rules.js'
export type { Verdict, ClassifyContext } from './rules.js'
export { decide, renderReason } from './decide.js'
export { branchOf, evaluateCall } from './evaluate.js'
export type { Evaluation, EvaluateOptions, Finding, GuardCall } from './evaluate.js'
export { redact } from './redact.js'
export { Journal, journalDir, journalLockPath, journalPath } from './journal.js'
export type { JournalConfig, JournalEntry, JournalOptions } from './journal.js'
export type { Tier } from './tiers.js'
export {
  DEFAULT_CONFIG,
  guardDisabled,
  loadGuardConfig,
  projectConfigPath,
  projectConfigTracked,
  resolveGuardConfig,
  userConfigPath,
} from './config.js'
export type { ConfigSource, GuardBlacklistConfig, GuardConfigV2, GuardResolution } from './config.js'
export { parsePatternsMarkdown, scanBlacklist } from './blacklist.js'
export type { BlacklistHit, ScanBlacklistOptions, ScanBlacklistResult } from './blacklist.js'
