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

describe('ordinary spellings of the same commands', () => {
  it.each([
    ['ssh h -t \'govard deploy production\'', 'deploy'], ['npx dep deploy production', 'deploy'],
    ['composer exec dep deploy production', 'deploy'], ['my-runner govard deploy production', 'deploy'],
    ['dep -o branch=main deploy production', 'deploy'], ['dep -f deploy.yml deploy', 'deploy'],
    ['ssh h -p 2222 \'rm -rf /srv/x\'', 'destroy-data'], ['ssh -tp 22 h rm -rf x', 'destroy-data'],
    ['ssh -B eth0 h rm -rf x', 'destroy-data'], ['ssh -- h rm -rf x', 'destroy-data'],
    ['mysql shop -e"DROP TABLE a"', 'destroy-data'], ['mysql shop -Ne"DROP TABLE a"', 'destroy-data'],
    ['psql -c"DROP TABLE a"', 'destroy-data'], ['mysql --execute="DROP TABLE a"', 'destroy-data'],
    ['ssh h "find /srv/r -mindepth 1 -exec rm -rf {} +"', 'destroy-data'],
    ['find . -exec docker volume rm x \\;', 'destroy-data'],
    ['docker exec db env MYSQL_PWD=x mysql -e "DROP TABLE a"', 'destroy-data'],
    ['docker exec test mysql -e "DROP TABLE a"', 'destroy-data'],
    ['docker compose run --rm db mysql -e "DROP TABLE a"', 'destroy-data'],
    ['docker container exec db mysql -e "DROP TABLE a"', 'destroy-data'],
    ['govard projects rm shop -f', 'destroy-data'], ['govard rmt exec staging -- rm -rf var', 'destroy-data'],
    ['govard db -e staging query "DROP TABLE a"', 'destroy-data'],
    ['docker compose --progress plain down -v', 'destroy-data'], ['docker --log-level debug volume rm x', 'destroy-data'],
    ['docker compose down --volumes=true', 'destroy-data'], ['docker compose down -vt 5', 'destroy-data'],
    ['kubectl --as admin delete ns x', 'destroy-data'], ['kubectl -s x delete ns x', 'destroy-data'],
    ['helm uninstall web --dry-run=false', 'destroy-data'], ['terraform apply --destroy', 'destroy-data'],
    ['su mysql -c "docker compose down -v"', 'destroy-data'], ['flock /tmp/docker docker compose down -v', 'destroy-data'],
    ['sshpass -p docker ssh h "rm -rf x"', 'destroy-data'], ['xargs sh -c \'docker volume rm $0\'', 'destroy-data'],
    ['watch -n 5 "docker volume prune -f"', 'destroy-data'],
    ['php -d memory_limit=-1 vendor/bin/dep deploy production', 'deploy'],
    ['govard tool php vendor/bin/dep deploy production', 'deploy'],
    ['govard tool mysql -e "drop database shop"', 'destroy-data'],
    ['govard sh -c \'mysql -e "drop database shop"\'', 'destroy-data'],
    ['docker volume rm help', 'destroy-data'], ['ssh h "rm -rf x" --help', 'destroy-data'],
  ])('asks before %s', (c, ruleId) => expect(call(c)).toMatchObject({ ruleId, tier: 'ask' }))

  it.each([
    'ls | xargs grep -n \'docker compose down -v\'', 'timeout 60 rg "govard deploy production" docs',
    'timeout 30 git commit -m "govard deploy production"', 'timeout 60 gh pr create --title t --body "govard deploy production now asks"',
    'timeout 120 claude -p "docker volume rm x is the command to explain"', 'timeout 60 grep -rn docker volume rm',
    'helm upgrade --help', 'kubectl apply --help', 'kubectl delete -h', 'terraform destroy -help',
    'vendor/bin/dep deploy --help', 'docker volume rm --help', 'docker compose down -v --help',
    'docker compose down -v --dry-run', 'docker compose --dry-run down -v', 'kubectl apply view-last-applied deploy/web',
    'govard tool php bin/console cache:clear', 'php -d a=b bin/magento setup:di:compile',
    'ssh h "git rm -r x"', 'ssh h -p 2222', 'docker run --name mysql -e A=b mysql:8', 'find . -name docker -print',
  ])('stays quiet for %s', (c) => expect(call(c).tier).toBe('allow'))
})
