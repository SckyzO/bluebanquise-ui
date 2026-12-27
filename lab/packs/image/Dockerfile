# The real BlueBanquise packs on mg1, for make lab-packs: their daemons and their Apache, installed by
# their own roles. A local image, never pushed: it holds an SSH key made during the build. The commit
# of each collection comes from lab/packs/packs.sh, as the named contexts `ansible-posix`,
# `community-general`, `infrastructure` and `management`.
#
# The versions are fixed, but for what pip and dnf bring as dependencies. A package that leaves its
# repository fails the build with its name: move the pin. The BlueBanquise
# repository serves its latest release only.
FROM rockylinux/rockylinux:9@sha256:bb5755f96bec05ff26165e779ec843d7167544be9e50770508f307019a6d05c4

RUN curl -sSf -o /etc/yum.repos.d/bluebanquise.repo https://bluebanquise.com/repository/releases/latest/el9/x86_64/bluebanquise/bluebanquise.repo \
 && dnf -y install \
      bluebanquise-venv-1.2.2-1.el9 \
      conman-0.3.1-7.el9 \
      httpd-2.4.62-18.el9_9.1 \
      ipmitool-1.8.18-27.el9 \
      openssh-clients-9.9p1-17.el9_9.rocky.0.1 \
      procps-ng-3.3.17-15.el9 \
      python3.12-3.12.16-2.el9_9 \
      sudo-1.9.17p2-4.el9_9.3 \
 && dnf clean all

RUN python3.12 -m venv /opt/ansible \
 && /opt/ansible/bin/pip install --no-cache-dir --quiet ansible-core==2.21.7

# The two public collections are those the roles use: infrastructure's others are left out. Before the
# packs, so that another version of those does not install them again. --no-deps, here and below, keeps
# ansible-galaxy off its server. It leaves out community.library_inventory_filtering_v1, which
# only an inventory plugin of community.general uses.
COPY --from=ansible-posix . /src/ansible.posix
COPY --from=community-general . /src/community.general
RUN /opt/ansible/bin/ansible-galaxy collection install --no-deps /src/ansible.posix /src/community.general
COPY --from=infrastructure . /src/infrastructure
COPY --from=management . /src/management
RUN /opt/ansible/bin/ansible-galaxy collection install --no-deps /src/infrastructure /src/management

# The user that Slurm's role asks for, and stand-ins for the three commands its pack runs.
RUN useradd --system --shell /sbin/nologin slurm
COPY --chmod=755 slurm/lab-slurm /usr/libexec/lab-slurm
RUN for tool in sinfo squeue scontrol; do ln -s /usr/libexec/lab-slurm /usr/bin/$tool; done \
 && install -d -o slurm -g slurm /var/lib/lab-slurm

COPY inventory.yml playbook.yml /src/
RUN cd /src && /opt/ansible/bin/ansible-playbook -i inventory.yml playbook.yml --skip-tags service

# conmand does not run: the console logs are files of the shared volume, which the runner writes. rmdir
# fails on a folder that holds something.
RUN rmdir /var/log/conman && ln -s /faults/console /var/log/conman

COPY start.sh /start.sh
CMD ["/bin/bash", "/start.sh"]
