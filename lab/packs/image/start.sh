#!/bin/bash
# Each daemon as the user its systemd unit names. The probe daemon waits for the runner's word, since
# it latches an error on a node that is not up yet. Apache waits for the API: a request before that
# makes it answer 503 for a while. A daemon that ends stops the container.
set -euo pipefail
user=bluebanquise-supervision
# Left by a run that was killed: the daemon would start before the nodes answer.
rm -f /faults/start-probes
install -m 644 /var/lib/bluebanquise-supervision/.ssh/id_ed25519.pub /faults/authorized_keys
for daemon in api exporter; do runuser -u "$user" -- "/usr/sbin/bluebanquise-supervision-$daemon" & done
{ until [ -e /faults/start-probes ]; do sleep 0.2; done; exec runuser -u "$user" -- /usr/sbin/bluebanquise-supervision-probe; } &
{ until (exec 3<> /dev/tcp/127.0.0.1/8091) 2> /dev/null; do sleep 0.1; done; exec httpd -C 'ServerName mg1' -DFOREGROUND; } &
status=0
wait -n || status=$?
echo "packs: a daemon ended with status $status" >&2
exit 1
