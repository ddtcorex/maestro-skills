export { classify, classifyAll, RULE_IDS, DEFAULT_TIERS } from './rules.js'
export type { Verdict, ClassifyContext } from './rules.js'
export { decide, renderReason } from './decide.js'
export { branchOf, evaluateCall } from './evaluate.js'
export { segmentDirs, targetRepos } from './repos.js'
export { readReceipt, receiptDir, runVerify, verifyStatus } from './verify.js'
export type { Receipt } from './verify.js'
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
  parseVerify,
  resolveGuardConfig,
  userConfigPath,
} from './config.js'
export type { ConfigSource, GuardConfig, GuardResolution, ProjectLayer, RuleId, VerifySetting } from './config.js'
export { scanBlacklist } from './blacklist.js'
export type { BlacklistHit, ScanBlacklistOptions, ScanBlacklistResult } from './blacklist.js'
