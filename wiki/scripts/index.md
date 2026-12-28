# Write from a script

A script can leave a note, take nodes, write down a repair and read the journal. This page has one example of each with curl. The [API reference](api.md) has the limits and the errors.

## Give the script a login

1. Create [an account](../run/logins.md#add-an-account-or-change-a-password) for the script, with the `operator` role. What the script writes carries the name of this account, so use one per script. The examples use `alice`.

2. Make a file that only the user who runs the script can read:

    ```bash
    install -m 600 /dev/null ~/.bbui-netrc
    ```

3. Write the login in it, in your editor. `machine` takes the name of the server, without `https://` or a port:

    ```text
    machine mgmt1.example.org
    login alice
    password the-password
    ```

    A password with a space goes between double quotes, with curl 7.84 or later.

4. Check that BBUI accepts it:

    ```bash
    api=https://mgmt1.example.org/webui/bbui/api/v1
    curl --netrc-file ~/.bbui-netrc $api/status
    ```

    ```text
    {"version":"0.2.0","schema":3,"engine":"sqlite"}
    ```

Do not write `-u alice:password` in a script or a command: the list of processes can show it to everyone on the machine, and your shell keeps it in its history. Keep `https://` too, since the login goes with each request.

The examples below use `$api`, and this header, which every write needs:

```bash
json='Content-Type: application/json'
```

## Leave a note

On one node or several:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" \
  -d '{"hosts": "c[001-002]", "text": "Fan 3 noisy, to watch"}' $api/notes
```

```text
{"id":"n-22","hosts":"c[001-002]","text":"Fan 3 noisy, to watch","redacted":null,"author":"alice","created_at":"2026-12-28T16:25:30.336Z"}
```

To send a text that comes from a variable or a command, let jq write the JSON. It takes care of the quotes and the line breaks:

```bash
jq -n --arg text "$(uptime)" '{hosts: "c001", text: $text}' |
  curl --netrc-file ~/.bbui-netrc -H "$json" -d @- $api/notes
```

## Take nodes, then release them

A claim tells the others that you are on the nodes:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -X PUT \
  -d '{"hosts": "c[001-002]", "take_over": false}' $api/claims
```

```text
{"id":"c-6","hosts":"c[001-002]","user":"alice","since":"2026-12-28T16:25:30.342Z"}
```

Read `hosts` in the answer: it is what you took. BBUI leaves out the nodes that somebody holds already, you included, with no error. When none is left to take, the answer is `null`. With `"take_over": true`, you also take the nodes of the others.

A claim stays until you release it or somebody takes it over. The release answers nothing, with the status 204:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" -d '{"hosts": "c[001-002]"}' $api/claims/release
```

## Write down a repair

It goes in the logbook of one node. `part`, `serial` and `ticket` are optional:

```bash
curl --netrc-file ~/.bbui-netrc -H "$json" \
  -d '{"text": "Fan 3 replaced", "serial": "SN-0042", "ticket": "RMA 4471"}' \
  $api/hosts/c001/logbook
```

```text
{"id":"l-27","text":"Fan 3 replaced","redacted":null,"part":null,"serial":"SN-0042","ticket":"RMA 4471","author":"alice","created_at":"2026-12-28T16:25:30.427Z"}
```

## Read the journal

It has all of these, the newest first:

```bash
curl --netrc-file ~/.bbui-netrc -G --data-urlencode 'hosts=c[001-002]' -d limit=1 $api/journal
```

```text
{"entries":[{"id":"l-27","kind":"logbook","hosts":"c001","action":null,"text":"Fan 3 replaced","redacted":null,"part":null,"serial":"SN-0042","ticket":"RMA 4471","plan":null,"author":"alice","created_at":"2026-12-28T16:25:30.427Z"}],"total":4,"authors":["alice"]}
```

Pass a node set with `--data-urlencode`, as here: curl gives brackets in an address a meaning of its own. The [other filters](api.md#filters-of-the-journal) are in the reference.

## A whole script

curl exits with 0 even when BBUI refuses. `--fail-with-body` (curl 7.76 or later) makes it exit with 22 and still print the reason. This script takes a node, and releases it even when the work fails:

```bash
#!/usr/bin/env bash
set -euo pipefail

api=https://mgmt1.example.org/webui/bbui/api/v1
node=c001

bbui() {
  curl -sS --fail-with-body --netrc-file ~/.bbui-netrc \
    -H 'Content-Type: application/json' "$@"
}

claim=$(bbui -X PUT -d "{\"hosts\": \"$node\", \"take_over\": false}" $api/claims) || {
  echo "$claim" >&2
  exit 1
}
if [ "$claim" = null ]; then
  echo "$node is already taken" >&2
  exit 1
fi
trap 'bbui -d "{\"hosts\": \"$node\"}" $api/claims/release' EXIT

# Your work on the node goes here.

bbui -d '{"text": "Fan 3 replaced"}' $api/hosts/$node/logbook
```

The script stops when the node is already taken, even by its own account. That happens after a `kill -9` or a power cut, which leave no time for the release: the claim then stays until you release it.

curl can also fail after BBUI saved the write. Before your script sends anything twice, see [when a write may have been saved](api.md#when-a-write-may-have-been-saved).
