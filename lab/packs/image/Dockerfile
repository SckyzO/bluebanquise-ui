# The real BlueBanquise packs on mg1, for make lab-packs: their daemons and their Apache, installed by
# their own roles. A local image, never pushed: it holds an SSH key made during the build. The commit
# comes from lab/packs/packs.sh, as the named context `management`.
#
# The versions are fixed, but for what pip and dnf bring as dependencies. A package that leaves its repository fails the build with its name: move
# the pin. The BlueBanquise repository serves its latest release only.
FROM rockylinux/rockylinux:9@sha256:bb5755f96bec05ff26165e779ec843d7167544be9e50770508f307019a6d05c4

RUN curl -sSf -o /etc/yum.repos.d/bluebanquise.repo https://bluebanquise.com/repository/releases/latest/el9/x86_64/bluebanquise/bluebanquise.repo \
 && dnf -y install \
      bluebanquise-venv-1.2.2-1.el9 \
      httpd-2.4.62-18.el9_9.1 \
      ipmitool-1.8.18-27.el9 \
      openssh-clients-9.9p1-17.el9_9.rocky.0.1 \
      procps-ng-3.3.17-15.el9 \
      python3.12-3.12.16-2.el9_9 \
      sudo-1.9.17p2-4.el9_9.3 \
 && dnf clean all

RUN python3.12 -m venv /opt/ansible \
 && /opt/ansible/bin/pip install --no-cache-dir --quiet ansible-core==2.21.7

COPY --from=management . /src/management
RUN /opt/ansible/bin/ansible-galaxy collection install community.general:==14.1.0 \
 && /opt/ansible/bin/ansible-galaxy collection install --no-deps /src/management

COPY inventory.yml playbook.yml /src/
RUN cd /src && /opt/ansible/bin/ansible-playbook -i inventory.yml playbook.yml --skip-tags service

COPY start.sh /start.sh
CMD ["/bin/bash", "/start.sh"]
