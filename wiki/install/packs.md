# Connect the packs

BBUI meets the packs in two ways:

- **The browser** asks them for what the pages show, at `/webui/<pack>/api/` on the address of the page. There is nothing to set, as long as Apache serves BBUI and the packs under the same name.
- **BBUI's server** asks for the cluster's host list when somebody writes a note, a claim or a repair, to check that the host exists. It needs an address, `BBUI_PACKS_URL`.

```bash
-e BBUI_PACKS_URL=https://mgmt1.example.org/webui
```

Add this option to the `docker run` command of [your installation](start.md). To change it on a container that runs, remove the container with `docker stop bbui && docker rm bbui` and give the command again: the data stays.

## Which address

- **In https, give the name that is in the certificate.** An IP address or `127.0.0.1` fails the check of the certificate.
- **Do not count on a redirect.** The default is `http://127.0.0.1/webui`. If your Apache sends it to https, set the https address: BBUI does not follow a redirect, which could take the login somewhere else.
- **Use http only when Apache is on the same machine.** BBUI sends the login of the person who writes, and anyone on the way could read it.
- **The container must reach it.** Without `--network host`, `127.0.0.1` is the container itself.

## With a private authority

BBUI does not read the machine's list of authorities. If a private one signed the certificate of your site, give BBUI the authority's own certificate, in PEM:

```bash
install -m 0644 ca.pem /etc/bluebanquise-ui/ca.pem
```

Then add this option:

```bash
-e NODE_EXTRA_CA_CERTS=/etc/bluebanquise-ui/ca.pem
```

BBUI reads the file when it starts, and uses it for every tool it calls in https. When the certificate of the authority changes, restart BBUI.

## Check it

On the management node, ask for the list as BBUI does, with your account:

```bash
curl -u alice https://mgmt1.example.org/webui/cluster/api/hosts
```

The answer has the list of your hosts under `"hosts"`. With a private authority, this check proves less: `curl` uses the machine's list of authorities and BBUI does not, so `curl` can pass where BBUI fails.

Then log in to BBUI as an operator, open Operations, choose **Add a note** and write one on a host. When the note is saved, the address is right.

If the page says "Not saved" and `BBUI cannot read the cluster's host list. Try again later.`, look at `docker logs bbui`:

| Log                                                                                                                | What to do                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `the packs answered 302: check BBUI_PACKS_URL`                                                                     | Apache redirects to https: set the https address                                                                   |
| `the packs do not answer: ECONNREFUSED: check BBUI_PACKS_URL`                                                      | Nothing listens there, seen from the container                                                                     |
| `the packs do not answer: UNABLE_TO_VERIFY_LEAF_SIGNATURE: set NODE_EXTRA_CA_CERTS to their certificate authority` | [A private authority](#with-a-private-authority) signed the certificate. The code in the middle can be another one |
| `the packs do not answer: ERR_TLS_CERT_ALTNAME_INVALID: check BBUI_PACKS_URL`                                      | The certificate was made for another name                                                                          |
| `the packs do not answer: CERT_HAS_EXPIRED: renew their certificate`                                               | The certificate of your site is out of date                                                                        |
| `the packs did not answer in 5 seconds: check BBUI_PACKS_URL`                                                      | The address leads nowhere, a firewall drops the request, or the packs are too slow                                 |
| `the packs did not answer with a host list: check BBUI_PACKS_URL`                                                  | Something else answers at this address. It must end in `/webui`, as the packs' own does                            |
| `the packs gave an empty host list`                                                                                | The address is right, and the list has no host. Look at the inventory of the cluster                               |
| `the packs answered 401: they refused the writer's login`                                                          | The packs do not know this account                                                                                 |

BBUI waits 30 seconds before it asks again.

Once it has the list, BBUI keeps it for 10 minutes, and longer when the packs stop answering: notes still work while they are down. A host added to the inventory is found at once, or 30 seconds after the last read.
