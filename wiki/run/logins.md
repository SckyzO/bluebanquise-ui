---
icon: lucide/key-round
---

# Accounts and failed logins

BBUI has no accounts of its own. People log in with the account they use for the packs, and its role decides what they see.

On these pages, the container is called `bbui` (`docker ps` gives the name of yours) and the image `bluebanquise-ui:latest`. If you run the released image, write its name instead, such as `ghcr.io/sckyzo/bluebanquise-ui:v0.4.0`.

## Add an account or change a password

1. Make the hash of the password. The command asks for it twice and shows nothing of it:

    ```bash
    docker run --rm -it bluebanquise-ui:latest hash-password
    ```

2. Put the hash in `/etc/bluebanquise/webui/users.yml`, on the machine that runs BBUI:

    ```yaml
    users:
      alice:
        password_hash: 'scrypt:32768:8:1$...'
        role: operator
    ```

The person can log in at once, without a restart. If BBUI does not see the change, check that the container mounts the directory and not the file alone.

The packs use this file too, so keep its owner and its mode. If a tool such as Ansible writes the file on your site, make the change there.

| Role       | What it opens                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `viewer`   | Overview, Operations, Hosts and Alerts, without the text of the notes, nor the comment and the author of a silence                          |
| `operator` | Also the Slurm and Logs pages, the page of each host and the journal. Writes notes, assignments and logbook entries, and plans maintenances |
| `admin`    | Also Settings, and [removing a text](remove-a-secret.md)                                                                                    |

[Roles](../use/roles.md) has the details.

Accounts can also be in `.yml` files under `/etc/bluebanquise/webui/users.d/`. When a name is there twice, the first one counts: `users.yml`, then the others in alphabetical order. The name `logout` is reserved, and `bbui` is for [BBUI's own account](../install/packs.md#let-bbui-end-the-claims).

BBUI skips an entry it cannot use and says why in its log (`docker logs bbui`).

In a script, send the password through a pipe, with `-i` alone:

```bash
printf '%s\n' "$password" | docker run --rm -i bluebanquise-ui:latest hash-password
```

## What a session can ask the tools

The pages show what the role allows. Behind them, BBUI's server passes their questions on to the tools. It checks the role and the path, not what the question is about:

| Role       | What its session can read                                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `viewer`   | The alerts and the silences of Alertmanager, without the comment and the author of a silence. In Prometheus, anything                  |
| `operator` | Also the comments and the authors of the silences, anything in Loki, and the running and pending jobs of slurmrestd, with a few fields |

So [`logs.selector`](../configure/names.md#logs) and [`alerts.ignore`](../configure/names.md#alerts) choose what the pages show, and protect nothing. If your Prometheus holds data that a viewer must not read, or your Loki logs that an operator must not, give that person no account, which also closes the packs to them. Or give BBUI the address of a server that does not have these data.

Nobody can write through this way: no silence, no deletion.

## The limit of failed logins

After 10 failed logins within 300 seconds, BBUI refuses every login from that address, even a good one:

```text
Too many failed logins from 192.0.2.10, try again in 240 seconds
```

An open page keeps its data and tries again by itself. BBUI never locks a user name, since anyone could then lock an administrator out.

To change the limit, add this to `users.yml`. BBUI does not read it in `users.d`:

```yaml
login:
  max_failures: 10
  failure_window: 300
```

People behind the same address, such as a NAT, share the limit. So does everybody behind [a load balancer](#with-a-load-balancer).

## Tell BBUI which proxy to trust

Behind a proxy, every request comes from the proxy's address. BBUI finds the person's in the `X-Forwarded-For` header, but only if it trusts the proxy.

- **BBUI listens on `127.0.0.1`:** you have nothing to set. BBUI trusts the proxy of its own machine.
- **BBUI listens on another address:** set `BBUI_TRUSTED_PROXY` to the address of your proxy, as in `-e BBUI_TRUSTED_PROXY=192.0.2.1`. It takes several addresses or ranges, separated by commas. Until you set it, BBUI limits nothing and says `failed logins are not limited` when it starts.
- **BBUI runs in a container without `--network host`, with Apache on the host:** the proxy's address is the gateway of the container's network. For Docker's default network, this prints it:

    ```bash
    docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}'
    ```

BBUI reads the last address of the header, so the proxy must add the client's at the end, or replace the header. Apache adds it unless `ProxyAddHeaders` is `Off`.

To check, log in through the proxy, once with a wrong password, then look in `docker logs bbui`. The proxy is set if it sends the header and you see neither of these lines, nor `failed logins are not limited`:

- `X-Forwarded-For of 172.17.0.1 ignored: BBUI_TRUSTED_PROXY does not have this address.` If the address is your proxy's, put it in `BBUI_TRUSTED_PROXY`. Until then, ten failures by anyone keep everyone out.
- `A login failed with no client address in X-Forwarded-For`: BBUI trusts the proxy, but the proxy does not send the header. BBUI does not limit these logins.

### With a load balancer

With a load balancer in front of Apache, the last address of the header is that of the load balancer. BBUI then takes everybody for one client, even when it listens on `127.0.0.1`: ten failures by anyone keep everyone out. A refused login shows it, with the address of the load balancer after `Too many failed logins from`.

If the load balancer sends `X-Forwarded-For` itself, have Apache read the person's address there. Load `mod_remoteip` and add this to the virtual host, with the address of your load balancer:

```apache
RemoteIPHeader X-Forwarded-For
RemoteIPInternalProxy 192.0.2.9
```

Apache then uses the person's address everywhere, in its own log and in `Require ip` too. If the load balancer cannot send the header, raise `max_failures`.

### Close BBUI's port

Let nothing but the proxy reach BBUI's own port. Whoever reaches it from a trusted address can write any address in the header, and so escape the limit or block someone else.
