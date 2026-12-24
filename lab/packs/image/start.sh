#!/bin/bash
# Each daemon as the user its systemd unit names. The probe daemon and Operation's worker each wait for
# the runner's word: the first latches an error on a node that is not up yet, the second reads every
# power state as soon as it starts. Apache waits for both APIs: a request before that makes it answer
# 503 for a while. A daemon that ends stops the container.
set -euo pipefail
supervision=bluebanquise-supervision
operation=conman
# Left by a run that was killed: the two daemons would start before their word.
rm -f /faults/start-probes /faults/start-worker
# /var/log/conman is a link to it. Open to the runner, which writes the console logs and is not root.
install -d -m 1777 /faults/console
install -m 644 /var/lib/bluebanquise-supervision/.ssh/id_ed25519.pub /faults/authorized_keys

# A program run by <user>, once <file> exists.
start_after() { # <file> <user> <program>
  until [ -e "$1" ]; do sleep 0.2; done
  exec runuser -u "$2" -- "$3"
}
listens() { (exec 3<> "/dev/tcp/127.0.0.1/$1") 2> /dev/null; }

for daemon in api exporter; do runuser -u "$supervision" -- "/usr/sbin/bluebanquise-supervision-$daemon" & done
runuser -u "$operation" -- /usr/sbin/bluebanquise-operation-api &
start_after /faults/start-probes "$supervision" /usr/sbin/bluebanquise-supervision-probe &
start_after /faults/start-worker "$operation" /usr/sbin/bluebanquise-operation-worker &
{ until listens 8091 && listens 8092; do sleep 0.1; done; exec httpd -C 'ServerName mg1' -DFOREGROUND; } &
status=0
wait -n || status=$?
echo "packs: a daemon ended with status $status" >&2
exit 1
