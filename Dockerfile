# bluebanquise-ui runtime image: the built SPA, served by the Node server of server/.
# One image for every environment: /config.json is rendered from BBUI_* variables, in memory.
#
#   docker build -t bluebanquise-ui .
#   docker run --rm --read-only --tmpfs /tmp -p 8080:8080 -e BBUI_CLUSTER_NAME=atlas bluebanquise-ui

# Build stage: the toolchain of docker/Dockerfile.dev (same base, same corepack), without the user remap.
FROM node:26-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9 AS build
RUN npm install -g corepack@0.36.0 \
 && corepack enable
USER node
WORKDIR /app
ENV COREPACK_HOME=/tmp/corepack CI=true
COPY --chown=node:node package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY --chown=node:node . .
RUN pnpm build

# Runtime stage: the same Node as the build, without npm. The server bundle needs no node_modules.
FROM node:26-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9

# GHCR links the package to the repository in `source`, and the release workflow can push
# only to a package linked to this one.
LABEL org.opencontainers.image.source=https://github.com/SckyzO/bluebanquise-ui \
      org.opencontainers.image.url=https://github.com/SckyzO/bluebanquise-ui \
      org.opencontainers.image.title=bluebanquise-ui \
      org.opencontainers.image.description="One pane over a BlueBanquise cluster, on a simulated cluster" \
      org.opencontainers.image.licenses=MIT

# The runtime needs `node` only.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx

# The server renders /config.json from these in memory: the root filesystem can stay read-only.
# BBUI_LISTEN is not here: it defaults to 0.0.0.0:8080, and `make run` maps that port itself.
ENV BBUI_CLUSTER_NAME=atlas \
    BBUI_GRAFANA_URL=http://mg1:3000/d/bb-node/node \
    BBUI_EXPLORE_URL=http://mg1:3000/explore \
    BBUI_ALERTMANAGER_URL=http://mg1:9093 \
    BBUI_PROMETHEUS_URL=http://mg1:9090 \
    BBUI_THANOS_URL=http://mg1:10902 \
    BBUI_SLURM_PARTITIONS_LAYOUT=auto \
    BBUI_SLURM_PARTITIONS_CARDS_MAX=4 \
    BBUI_HOST_VERDICT_COLOR=risk \
    BBUI_NODE_MAP_PRESET=bluebanquise \
    BBUI_BASE_PATH=/

COPY --from=build --chown=root:root /app/dist /app/dist
COPY --from=build --chown=root:root /app/dist-server /app/dist-server
COPY --chown=root:root docker/config.json.template /app/docker/config.json.template

USER node
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "/app/dist-server/bbui.js", "healthcheck"]
ENTRYPOINT ["node", "/app/dist-server/bbui.js"]
CMD ["serve"]
