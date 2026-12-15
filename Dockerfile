# bluebanquise-ui runtime image: the built SPA behind an unprivileged nginx.
# One image for every environment: /config.json is rendered from BBUI_* variables at start.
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

# Runtime stage: nginx 1.30 on Alpine, runs as uid 101 and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03

# The base image labels itself as nginx's. GHCR links the package to the repository in `source`,
# and the release workflow can push only to a package linked to this one.
LABEL org.opencontainers.image.source=https://github.com/SckyzO/bluebanquise-ui \
      org.opencontainers.image.url=https://github.com/SckyzO/bluebanquise-ui \
      org.opencontainers.image.title=bluebanquise-ui \
      org.opencontainers.image.description="One pane over a BlueBanquise cluster, on a simulated cluster" \
      org.opencontainers.image.licenses=MIT

# The entrypoint renders /etc/nginx/templates/*.template into /tmp at start, substituting
# only BBUI_* variables: the root filesystem stays read-only, /tmp is the one writable path.
ENV NGINX_ENVSUBST_OUTPUT_DIR=/tmp \
    NGINX_ENVSUBST_FILTER='^BBUI_' \
    BBUI_CLUSTER_NAME=atlas \
    BBUI_GRAFANA_URL=http://mg1:3000/d/bb-node/node \
    BBUI_EXPLORE_URL=http://mg1:3000/explore \
    BBUI_ALERTMANAGER_URL=http://mg1:9093 \
    BBUI_PROMETHEUS_URL=http://mg1:9090 \
    BBUI_THANOS_URL=http://mg1:10902 \
    BBUI_SLURM_PARTITIONS_LAYOUT=auto \
    BBUI_SLURM_PARTITIONS_CARDS_MAX=4 \
    BBUI_NODE_MAP_PRESET=bluebanquise

# default.conf listens on 8080 with the stock page: replaced by bbui.conf.
RUN rm /etc/nginx/conf.d/default.conf
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/bbui.conf /etc/nginx/conf.d/bbui.conf
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY docker/config.json.template /etc/nginx/templates/config.json.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
