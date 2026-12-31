# Reading caught email

Every project sends to one shared Mailpit: web UI `https://mail.govard.test`, SMTP `mail:1025` from the containers. Read it through its HTTP API, from the host: the API does not answer from inside the containers.

## Before you trigger an email

- Check that the project really sends to Mailpit. A database imported from a live site can carry an SMTP module or a mailer DSN that points at a real server, and then real customers receive the test.
- Use a recipient of your own, such as `signup-4821@example.test`. The mailbox holds the mail of all projects, so a search by subject alone can return another project's message.

## Find and read

```bash
M=https://mail.govard.test
TO=signup-4821@example.test

# list, newest first
curl -sG $M/api/v1/search --data-urlencode "query=to:$TO" | jq -r '.messages[] | [.ID, .Created, .Subject] | @tsv'

# text of the newest match, in one call (404 when nothing matches)
curl -sfG $M/view/latest.txt --data-urlencode "query=to:$TO"

# one message by ID: subject, sender, text, HTML, attachments
ID=$(curl -sG $M/api/v1/search --data-urlencode "query=to:$TO" | jq -r '.messages[0].ID // empty')
curl -s $M/api/v1/message/$ID | jq '{Subject, From, To, Text, Attachments}'

# links, such as a password reset; HTML escapes & as &amp;
curl -s $M/api/v1/message/$ID | jq -r .HTML | grep -oE 'https?://[^"<> ]+' | sed 's/&amp;/\&/g'

# headers and full source
curl -s $M/api/v1/message/$ID/headers
curl -s $M/api/v1/message/$ID/raw
```

Terms combine: `to:`, `from:`, `subject:"Reset your password"`, `is:unread`, `has:attachment`, `after:"2026-12-31T08:40:00Z"`. Give `after:` a UTC time in that form (`date -u +%Y-%m-%dT%H:%M:%SZ`); a local time without a zone matches the wrong messages. Reading a message by ID marks it as read.

To look at the layout, open `$M/view/$ID.html` in a browser.

## Wait for a message

```bash
for i in $(seq 15); do curl -sfG $M/view/latest.txt --data-urlencode "query=to:$TO" && break; sleep 2; done
```

## Nothing arrived

1. The application queues its mail: run its cron or queue worker, then search again.
2. The mail went elsewhere: check the application's mailer settings, then `govard logs --tail 200 php`.
3. Mailpit is down: `curl -s -o /dev/null -w '%{http_code}' $M/api/v1/info` must print 200; otherwise run `govard svc up`.
4. The message is gone: the mailbox keeps the newest 500 messages and is emptied when its container is recreated.

## Clean up

Delete only your own messages. `DELETE /api/v1/messages` without IDs empties the mailbox of every project.

```bash
curl -s -X DELETE -G $M/api/v1/search --data-urlencode "query=to:$TO"
```
