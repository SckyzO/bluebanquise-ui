# Security policy

## Which versions get a fix

The [latest release](https://github.com/SckyzO/bluebanquise-ui/releases/latest), and no other. A fix comes out as a new release, with its image on `ghcr.io/sckyzo/bluebanquise-ui`. BBUI is below 1.0 and has no maintained older versions: to get a fix, [upgrade](https://sckyzo.github.io/bluebanquise-ui/run/upgrade/).

## Report a vulnerability

Report it privately on GitHub: **[Report a vulnerability](https://github.com/SckyzO/bluebanquise-ui/security/advisories/new)**. Please do not open a public issue or pull request for it.

Say, as far as you know:

- the version of BBUI, and whether it runs the demo or a live site;
- what an attacker can do, and what they need first, such as an account and its role;
- the steps to see it. Replace the names, the addresses and the passwords of your site with made-up ones.

I maintain BBUI on my own, and answer as soon as I can, with no guaranteed delay. I tell you whether I can confirm the report, and prepare the fix in private. Then I publish it with a security advisory, which names the fixed version and credits you, unless you prefer not to be named.

## What to report here

- BBUI itself: its pages, its server and the `bbui` command, as the image ships them.
- The [documentation](https://sckyzo.github.io/bluebanquise-ui/), when following it exposes a site, and the [demo online](https://sckyzo.github.io/bluebanquise-ui/demo/).

A vulnerability in BlueBanquise, Prometheus, Alertmanager, Loki, Slurm or a dependency goes to that project. Tell me too if BBUI makes it easier to use.

Some limits are known and documented: read [what a session can ask the tools](https://sckyzo.github.io/bluebanquise-ui/run/logins/#what-a-session-can-ask-the-tools) first. A way to get more than that page says is a vulnerability.
