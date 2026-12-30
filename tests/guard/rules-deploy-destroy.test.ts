import { describe, it, expect } from 'vitest'
import { classify, classifyAll } from '../../plugins/maestro-guard/src/rules.js'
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
    'govard --verbose deploy production', '(cd app && govard deploy)', 'eval "govard deploy production"',
  ])('asks before %s', (c) => expect(call(c)).toMatchObject({ ruleId: 'deploy', tier: 'ask' }))

  it.each([
    'govard deploy plan production', 'govard deploy check production', 'govard deploy status',
    'govard deploy releases production', 'govard deploy build production', 'govard deploy unlock production',
    'govard deploy --help', 'govard deploy sandbox', 'govard deploy rollback sandbox --yes',
    'govard deploy --remote sandbox', 'dep deploy:unlock production', 'dep list',
    'kubectl get pods', 'kubectl apply --dry-run=client -f a.yml', 'terraform plan', 'helm list',
    'git commit -m "govard deploy production"', 'grep -rn "govard deploy production" docs',
    'ssh h "grep -rn \'govard deploy production\' docs"', 'cf deploy', 'wrangler deploy',
    'govard --verbose deploy plan production', '(cd app && govard deploy plan)',
  ])('stays quiet for %s', (c) => expect(call(c).tier).toBe('allow'))
})

describe('destroy-data', () => {
  it.each([
    'docker compose down -v', 'docker compose -f a.yml down --volumes', 'docker-compose down -v',
    'govard env down -v', 'govard down -v', 'docker volume rm shop_db', 'docker volume prune -f',
    'docker system prune -a --volumes', 'docker volume ls -q | xargs docker volume rm',
    'for v in a b; do docker volume rm $v; done', 'govard project delete shop', 'govard project rm shop -f',
    'mysql -e "DROP DATABASE shop"', 'mysql shop -e "select 1; drop table a"', 'psql -c "TRUNCATE orders"',
    'mysql shop <<EOF\nDROP TABLE a;\nEOF', 'docker compose exec -T db mysql -e "DROP TABLE a"',
    'docker exec -i -e A=b db mysql shop <<EOF\nDROP TABLE a;\nEOF', 'timeout 60 mysql -e "select 1; DROP TABLE a"',
    'govard db query "DROP TABLE a"', 'ssh h rm -rf /srv/x', 'ssh -p 22 h "cd /srv && rm -r x"',
    'ssh h <<EOF\nrm -rf /srv/x\nEOF', 'ssh h "docker compose down -v"',
    'govard remote exec staging -- rm -rf var', 'kubectl delete ns shop', 'terraform destroy',
    'govard --error-json=true down -v', 'govard --verbose remote exec staging -- rm -rf var',
    'helm uninstall web', 'terraform apply -destroy', 'ssh h mysql shop <<EOF\nDROP TABLE a;\nEOF',
    'docker exec db sh -c \'mysql -e "DROP TABLE a"\'', 'docker compose exec -T db bash -lc \'mysql -e "DROP TABLE a"\'',
    'docker exec -i db bash <<EOF\nmysql -e "DROP TABLE a"\nEOF',
    'timeout 60 docker exec db sh -c \'mysql -e "DROP TABLE a"\'', 'mysql shop <<< "DROP TABLE a"',
  ])('asks before %s', (c) => expect(call(c)).toMatchObject({ ruleId: 'destroy-data', tier: 'ask' }))

  it.each([
    'docker compose down', 'govard env down', 'docker compose up -d -V', 'docker volume ls',
    'docker run -v a:/a img down', 'docker system prune -f', 'govard project list', 'govard project delete --help',
    'mysql -e "select truncate(price, 2) from a"', 'mysql -e "show tables"', 'rm -rf node_modules',
    'git reset --hard HEAD~1', 'git clean -fdx', 'git branch -D feat/x', 'ssh h "rm /srv/x.log"',
    'git commit -m "DROP TABLE a"', 'echo "docker compose down -v"', 'grep -rn "DROP TABLE" src',
    'ssh h "grep -rn \'DROP TABLE\' src"', 'cat > a.sql <<EOF\nDROP TABLE a;\nEOF', 'kubectl delete --dry-run=client ns shop',
  ])('stays quiet for %s', (c) => expect(call(c).tier).toBe('allow'))

  it('names both rules once each when one command does both', () => {
    const command = 'govard down -v && govard deploy production'
    const verdicts = classifyAll({ tool: 'bash', args: { command }, cwd: '/repo', settings })
    expect(verdicts.map((v) => v.ruleId).sort()).toEqual(['deploy', 'destroy-data'])
  })
})
