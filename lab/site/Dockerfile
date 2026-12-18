# The lab's site: the simulated world on the real clock, answering as the packs and slurmrestd.
# A local image for the lab, never published. The users files are mounted at /etc/bluebanquise/webui.
#
#   make lab-image

# Build stage: the toolchain of the root Dockerfile (same base, same corepack).
FROM node:26-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9 AS build
RUN npm install -g corepack@0.36.0 \
 && corepack enable
USER node
WORKDIR /app
ENV COREPACK_HOME=/tmp/corepack CI=true
COPY --chown=node:node package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY --chown=node:node . .
RUN pnpm exec vite build --config vite.lab.config.ts

# Runtime stage: the same Node as the build, without npm. The bundle needs no node_modules.
FROM node:26-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9

RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx

COPY --from=build --chown=root:root /app/dist-lab /app/dist-lab

USER node
# Supervision, Operation, Slurm, slurmrestd.
EXPOSE 8091 8092 8095 6820
HEALTHCHECK --interval=2s --timeout=3s --start-period=10s --retries=15 \
  CMD ["node", "/app/dist-lab/main.js", "healthcheck"]
ENTRYPOINT ["node", "/app/dist-lab/main.js"]
CMD ["serve"]
