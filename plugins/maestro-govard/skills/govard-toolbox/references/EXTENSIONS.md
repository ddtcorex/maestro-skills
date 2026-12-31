# Hooks, custom commands and overrides

How a project extends Govard, what runs by itself, and how to see or skip it. Everything
except the YAML form of hooks needs Govard 1.85.

| Path | Purpose |
|---|---|
| `.govard/hooks/<event>.sh` | Hook file, runs by itself on that event |
| `.govard/commands/<name>` | Project command, run as `govard <name>` |
| `.govard/docker-compose.override.yml` | Compose overrides, merged last |
| `.govard/nginx/custom/*.conf`, `.govard/apache/custom/*.conf` | Extra web server directives |

`~/.govard/hooks/`, `~/.govard/hooks.yml` and `~/.govard/commands/` do the same for every project of this user.

## Hooks

Every command has a `pre_` and a `post_` event named after it: `post_up`, `post_db_import`, `pre_snapshot_restore`. Names use underscores; `post-up` is refused.

```bash
govard hooks list               # every step, its source file and its state; needs no Docker
govard hooks add post_db_import # creates .govard/hooks/post_db_import.sh, never overwrites
govard up --skip-hooks          # or GOVARD_SKIP_HOOKS=1; deploy.hooks still run
```

```yaml
hooks:
  post_db_import:
    - name: reindex
      service: php                    # empty means the host; also: user
      run: bin/magento indexer:reindex
    - name: notify
      optional: true                  # a failure only warns
      run: ./notify.sh
```

- Lists of several layers add up. A later step with the same `name` replaces the earlier one; `disabled: true` on that name drops it.
- A failing `pre_` step stops the command.
- `service` is rejected for `pre_up`, `post_stop` and `post_delete`, when no container exists.
- A hook file runs on the host. A line `## Service: php` in its first 20 lines runs it in that container.
- `govard restart` runs `pre_up` and `post_up` too.
- `env exec` and the other Compose passthrough commands have no events.

## Custom commands

`govard <name>` works from any subdirectory and runs in the project root; `govard custom list` lists them. A built-in command of the same name wins, so scripts and CI use `govard custom <name>`. All arguments go to the script, and its exit code comes back unchanged.

## Overrides

Merge small additions (environment, labels, ports). Replacing a whole list such as `services.web.volumes` drops mounts Govard needs. The next `govard env up` renders again when one of these files changed. A changed project Dockerfile needs `govard env build <service>` first.
