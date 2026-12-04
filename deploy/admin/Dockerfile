FROM node:24-bookworm

ARG FIREFLY_UID=1000
ARG FIREFLY_GID=1000

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libheif-examples \
    && rm -rf /var/lib/apt/lists/*

RUN if [ "$FIREFLY_GID" != "1000" ]; then groupmod -g "$FIREFLY_GID" node; fi \
    && if [ "$FIREFLY_UID" != "1000" ]; then usermod -u "$FIREFLY_UID" node; fi \
    && corepack enable \
    && mkdir -p /workspace/node_modules /srv/pnpm /srv/firefly \
    && chown node:node /home/node /workspace /workspace/node_modules /srv/pnpm /srv/firefly

USER node
WORKDIR /workspace
