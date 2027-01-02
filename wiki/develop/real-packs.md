---
icon: lucide/boxes
---

# The real packs

[The lab](lab.md) plays the packs itself, and BBUI is written against it. `make lab-packs` checks that the lab answers as the real packs do:

```bash
make build-image   # once
make lab-packs
```

It installs the real packs in containers, with three small nodes, and sends the same requests to them and to the lab, for both repositories below. Each difference is either fixed in the lab or written down with its reason. A new one fails the run. It takes several minutes, and prints nothing while it asks.

The packs come from two repositories, each at a pinned commit, and BBUI has to work with both:

- [`bluebanquise`](https://github.com/bluebanquise/bluebanquise), which the sites install;
- [`user_interface`](https://github.com/bluebanquise/user_interface), where the packs are developed.

`make lab-packs PACKS_FROM=user_interface` compares with one of them. Run the comparison when a change to `lab/site/` or `src/sim/` touches what a pack answers. The CI does not. It opens no port, removes its containers at the end, and can use up to 3.75 GiB of memory.

The packs' own code runs: their daemons, their Apache configuration, the files their roles write and their probe scripts. The build fetches it: `lab/packs/` holds no copy of it. Slurm, the BMCs and the commands of the nodes are stand-ins, in `lab/packs/`.

The real packs only check the lab. `make lab-packs` does not start BBUI on them, because three nodes cannot give the 488 hosts and the scenarios of the simulator.

## Reading the report

There is one report for each pack, and its first line names the repository and the commit. The federator is called `cluster`, as in its address. A new difference looks like this:

```text
gpu-xid/host, gpu-lost/host
  answer body.probes.probes.ssh_check_gpu_nvidia.exit_code
    real: 2
    lab:  1
```

- The first line gives the cases, each a situation and a request. They are in `lab/packs/cases/`.
- The second says what was compared, then the field. It is an `answer`, the end of a `job`, the `events` of a host, the `series` of the exporter or the `audit` lines.

The two sides have different hosts and different clocks. A value is compared only when the request or the state of the host sets it, and otherwise its type. The text of the consoles is not compared.

The last line counts the differences and the problems. A problem is a case that did not run as it says, or a side that stopped. An exception that matches nothing any more fails the run too: remove it.

The run ends with the calls that the stand-ins refused, if there are any. They fail nothing, but the packs may ask for something new.

Everything each side answered is in `dist-lab/packs/<repository>/`.

## Settling a difference

- **BBUI reads the field, or will:** fix the lab, with a unit test.
- **BBUI does not, or the lab differs on purpose:** add an exception to the list of the pack in `lab/packs/exceptions.ts`, with its reason. What only `user_interface` answers goes in `USER_INTERFACE`, in the same file.
- **The case is `page/rule`:** the rule that colors a host has changed in the federator's page. Change BBUI's copy in `src/data/rules.ts`, then `BBUI_ANSWERS` in `lab/packs/rule.ts`.

An exception covers one difference, with the value of each side. In its cases and its path, `*` stands for one segment.

`make check` compares a recorded run, without a container. After a change to the cases or the exceptions, record it again from a run of `make lab-packs`:

```bash
from=dist-lab/packs/bluebanquise to=lab/packs/recorded
cp $from/*.json $to/
grep '^AUDIT ' $from/packs.log > $to/packs.log
grep '^AUDIT ' $from/site.log > $to/site.log
make format
```

## Moving a pinned commit

1. Change `PACKS_COMMIT`, for `bluebanquise`, or `USER_INTERFACE_COMMIT` in `lab/packs/packs.sh`. They are nowhere else.
2. Run `make lab-packs`.
3. Settle what the new version changes. When `bluebanquise` takes in what `user_interface` had first, move the exceptions from `USER_INTERFACE` to the list of the pack.

## Calling the packs by hand

`make lab-packs-up` starts the real packs, those of `bluebanquise` or of `PACKS_FROM=user_interface`, on http://127.0.0.1:18180/webui/cluster/, with [the accounts of the lab](lab.md#accounts). It prints the other addresses, and the commands that break a node, stop its BMC or start a job. `make lab-packs-down` stops them.

Each fault is a file in `/faults/` of the packs' container. A host is `c001`, `c002` or `g001`, and most faults end when their file goes. Make the folder of the host first, with `mkdir -p /faults/c001`:

| File                 | What it holds                                           | What it does                                                                                 |
| -------------------- | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `<host>/dmesg`       | One line of the log per line, its level first, as below | Adds these lines to the kernel log of the node                                               |
| `<host>/gpus`        | One temperature per line, on `g001`                     | Gives the node one GPU per line. Without the file, it has four at 52 °C                      |
| `<host>/stopped`     | One service per line                                    | Makes `systemctl` say that these services are inactive                                       |
| `<host>/no-ssh`      | Nothing                                                 | Makes the node refuse the key of the packs                                                   |
| `<host>/bmc`         | `dead` or `slow`                                        | `dead`: the BMC closes the connection. `slow`: it holds each request until the file goes     |
| `<host>/slurm`       | `job` or `down`, one per line                           | `job`: a job runs on the node. `down`: Slurm loses the node, which stays down until a resume |
| `slurm-ctld`         | `slow` or `dead`                                        | `slow`: Slurm's commands wait until the file goes. `dead`: they fail                         |
| `console/<host>.log` | The lines of the console                                | Operation serves them. Without the file, the host has no console log                         |

A line of `dmesg` is the level, a vertical bar, then the text:

```text
crit|EXT4-fs error
```

To try a change to a pack or to a probe, build from your own clone of either repository:

```bash
make lab-packs-up PACKS_DIR=../bluebanquise
```

An edited probe script is used at the next pass, without a new build. `make lab-packs PACKS_DIR=../bluebanquise` compares the lab with that clone.
