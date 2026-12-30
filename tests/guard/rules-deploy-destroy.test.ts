import { describe, it, expect } from 'vitest'
import { classify } from '../../plugins/maestro-guard/src/rules.js'
import type { RuleSettings } from '../../plugins/maestro-guard/src/rules.js'

// Every command here is only a string handed to the classifier; none is run.
const settings: RuleSettings = { branches: ['master', 'main'], secrets: [], locked: [] }
const call = (command: string) =>
  classify({ tool: 'bash', args: { command }, cwd: '/repo', settings, branchOf: () => 'feature' })

describe('deploy', () => {
  it.each([
    'govard deploy production', 'govard deploy', 'govard deploy --branch status production',
    'govard deploy production --branch sandbox', 'govard deploy rollback production --yes',
    'govard deploy $ENV', 'cd app && govard deploy --remote staging',
    'dep deploy production', 'vendor/bin/dep rollback production', 'php vendor/bin/dep deploy production',
    'dep -f deploy.php deploy production', 'kubectl -n shop apply -f a.yml', 'helm upgrade web ./chart',
    'terraform apply -auto-approve', 'timeout 60 govard deploy production',
    'ssh ci.example.com "cd app && govard deploy production"', 'bash -c "govard deploy production"',
    'echo $(govard deploy production)',
    '(cd app && govard deploy)', 'eval "govard deploy production"',
  ])('asks before %s', (c) => expect(call(c)).toMatchObject({ ruleId: 'deploy', tier: 'ask' }))

  it.each([
    'govard deploy plan production', 'govard deploy check production', 'govard deploy status',
    'govard deploy releases production', 'govard deploy build production', 'govard deploy unlock production',
    'govard deploy --help', 'govard deploy sandbox', 'govard deploy rollback sandbox --yes',
    'govard deploy --remote sandbox', 'dep deploy:unlock production', 'dep list',
    'kubectl get pods', 'kubectl apply --dry-run=client -f a.yml', 'terraform plan', 'helm list',
    'git commit -m "govard deploy production"', 'grep -rn "govard deploy production" docs',
    'ssh h "grep -rn \'govard deploy production\' docs"', 'cf deploy', 'wrangler deploy',
    '(cd app && govard deploy plan)',
  ])('stays quiet for %s', (c) => expect(call(c).tier).toBe('allow'))
})
