# A node of the real packs, for make lab-packs: sshd, the real bash, and stand-ins for the commands
# the probes call. One image for the three nodes, whose host name tells them apart, and for their
# BMCs, which bmc.py plays. A local image, never pushed: it holds the BMCs' key, made during the build.
FROM rockylinux/rockylinux:9@sha256:bb5755f96bec05ff26165e779ec843d7167544be9e50770508f307019a6d05c4

RUN dnf -y install \
      openssh-server-9.9p1-17.el9_9.rocky.0.1 \
      openssl-3.5.9-1.el9_9 \
      sudo-1.9.17p2-4.el9_9.3 \
 && dnf clean all \
 && ssh-keygen -A \
 && useradd bluebanquise \
 && printf 'bluebanquise ALL=(ALL) NOPASSWD: ALL\nDefaults secure_path=/usr/local/bin:/usr/sbin:/usr/bin\n' > /etc/sudoers.d/lab \
 && printf 'AuthorizedKeysFile none\nAuthorizedKeysCommand /usr/sbin/lab-authorized-keys\nAuthorizedKeysCommandUser nobody\n' > /etc/ssh/sshd_config.d/01-lab.conf \
 && rm -f /run/nologin

RUN mkdir /etc/lab-bmc \
 && openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj /CN=lab-bmc \
      -keyout /etc/lab-bmc/key.pem -out /etc/lab-bmc/cert.pem

COPY --chmod=755 bmc.py /usr/sbin/lab-bmc
COPY --chmod=755 authorized-keys /usr/sbin/lab-authorized-keys
COPY --chmod=755 bin/ /usr/local/bin/
CMD ["/usr/sbin/sshd", "-D", "-e"]
