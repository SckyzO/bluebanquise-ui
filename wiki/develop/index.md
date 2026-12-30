---
icon: lucide/git-branch
---

# Get started

Everything runs in containers. Your machine needs `docker` with its compose plugin, `make`, `git` and `flock`, which is part of util-linux on Linux. You do not install Node or pnpm.

```bash
git clone https://github.com/SckyzO/bluebanquise-ui
cd bluebanquise-ui
make build-image   # the development image, once
make install       # the packages
make dev           # the UI on http://localhost:5173
```

Open http://localhost:5173. You must see the Overview of a simulated cluster, whose numbers move. The page follows the code: save a file, and it changes. If the port is taken, run `DEV_PORT=5174 make dev` and open http://localhost:5174, whatever address the log gives. Ctrl-C stops the server.

[The demo's Director](../use/demo.md) plays an incident: http://localhost:5173/?director=1 opens it.

## Every day

| Command       | What it does                                                          |
| ------------- | --------------------------------------------------------------------- |
| `make dev`    | The UI, updated as you write                                          |
| `make test`   | The unit tests                                                        |
| `make format` | Formats the files                                                     |
| `make check`  | Everything a commit must pass                                         |
| `make run`    | Builds the image that users get, and runs it on http://localhost:8080 |
| `make help`   | The list of all the targets                                           |

For a command that has no target, `./devctl run <command>` runs it in the development image, and `./devctl shell` opens a shell there. One test file, for example:

```bash
./devctl run pnpm vitest run src/data/rules.test.ts
```

## Where things are

| Folder    | What it holds                                                                       |
| --------- | ----------------------------------------------------------------------------------- |
| `src/`    | The UI, with the simulator in `src/sim/`                                            |
| `server/` | The server of the image, and the `bbui` command                                     |
| `lab/`    | [A simulated site](lab.md), and the comparison with [the real packs](real-packs.md) |
| `tests/`  | The tests in a browser, and those of the build, the Makefile and this wiki          |
| `wiki/`   | These pages                                                                         |

[How it is built](architecture.md) says how they fit together, [The BlueBanquise rules](rules.md) what the states follow, and [Cosmos gaps](cosmos.md) what is missing in the design system.

## Send a change

1. Fork the repository, and make a branch from `main`.
2. Make the change. A bug fix comes with a test that fails without it.
3. Run `make check`, and [the other tests](tests.md) that your change calls for.
4. Commit with a [conventional](https://www.conventionalcommits.org/) message in English, such as `fix(hosts): keep the filter when the page changes`. The title of the pull request takes the same form.
5. Open a pull request to `main`. The CI must be green, then I review and merge it.

The [issues](https://github.com/SckyzO/bluebanquise-ui/issues) say what is planned.

## Change a dependency

`make install` installs what `pnpm-lock.yaml` records, and never changes that file. To change a version, run this and commit both `package.json` and `pnpm-lock.yaml`:

```bash
./devctl run pnpm up <package>@<version>
```

`pnpm add` instead of `pnpm up` brings in a new package.

pnpm refuses a version published less than a day ago, because most hijacked releases are found within hours. Only the Cosmos packages, which I publish, are not held back. For an urgent security fix, lift the wait for one command, then read the changes in the lockfile: what comes with the package is not held back either.

```bash
./devctl run pnpm up --config.minimum-release-age=0 <package>@<version>
```
