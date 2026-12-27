#!/bin/bash
# Each daemon as the user its systemd unit names. The probe daemon and the workers of Operation and of
# Slurm each wait for the runner's word: the first latches an error on a node that is not up yet, the
# others read every power state and every Slurm node as soon as they start. Apache waits for the federator
# and the three APIs: a request before that makes it answer 503 for a while. A daemon that ends stops the
# container.
set -euo pipefail
supervision=bluebanquise-supervision
operation=conman
# Left by a run that was killed: the three daemons would start before their word.
rm -f /faults/start-probes /faults/start-worker /faults/start-slurm
# The nodes of the stand-in Slurm (slurm/lab-slurm), idle.
cat > /var/lib/lab-slurm/nodes.json << 'EOF'
{
  "c001": {"cpus": 128, "partitions": ["cpu*", "debug", "preempt"], "drain": false, "down": false, "reason": "", "reason_time": 0, "answers_at": 0},
  "c002": {"cpus": 128, "partitions": ["cpu*", "debug", "preempt"], "drain": false, "down": false, "reason": "", "reason_time": 0, "answers_at": 0},
  "g001": {"cpus": 96, "partitions": ["gpu", "preempt"], "drain": false, "down": false, "reason": "", "reason_time": 0, "answers_at": 0}
}
EOF
chown slurm: /var/lib/lab-slurm/nodes.json
# /var/log/conman is a link to it. Open to the runner, which writes the console logs and is not root.
install -d -m 1777 /faults/console
install -m 644 /var/lib/bluebanquise-supervision/.ssh/id_ed25519.pub /faults/authorized_keys

# A program run by <user>, once <file> exists.
start_after() { # <file> <user> <program>
  until [ -e "$1" ]; do sleep 0.2; done
  exec runuser -u "$2" -- "$3"
}
listens() { (exec 3<> "/dev/tcp/127.0.0.1/$1") 2> /dev/null; }

runuser -u bluebanquise-federator -- /usr/sbin/bluebanquise-federator &
for daemon in api exporter; do runuser -u "$supervision" -- "/usr/sbin/bluebanquise-supervision-$daemon" & done
runuser -u "$operation" -- /usr/sbin/bluebanquise-operation-api &
runuser -u bluebanquise-slurm-api -- /usr/sbin/bluebanquise-slurm-api &
start_after /faults/start-probes "$supervision" /usr/sbin/bluebanquise-supervision-probe &
start_after /faults/start-worker "$operation" /usr/sbin/bluebanquise-operation-worker &
start_after /faults/start-slurm bluebanquise-slurm /usr/sbin/bluebanquise-slurm-worker &
{ until listens 8090 && listens 8091 && listens 8092 && listens 8095; do sleep 0.1; done; exec httpd -C 'ServerName mg1' -DFOREGROUND; } &
status=0
wait -n || status=$?
echo "packs: a daemon ended with status $status" >&2
exit 1
