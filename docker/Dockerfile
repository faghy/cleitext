# Cleitext from its published release (Linux x64), for trying it out with Docker.
# Built by ../docker-compose.yml; see docs/DOCKER.md.
FROM node:24-bookworm-slim

ARG CLEITEXT_VERSION=latest
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl postgresql-client \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /opt
RUN set -eu; \
    v="$CLEITEXT_VERSION"; \
    if [ "$v" = latest ]; then \
      v="$(curl -fsSL https://api.github.com/repos/faghy/cleitext/releases/latest | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p' | head -n 1)"; \
    fi; \
    test -n "$v"; \
    curl -fsSL "https://github.com/faghy/cleitext/releases/download/v$v/cleitext-$v.tar.gz" | tar xz; \
    echo "$v" > /opt/cleitext/VERSION

COPY entrypoint.sh /usr/local/bin/cleitext-entrypoint
RUN chmod 755 /usr/local/bin/cleitext-entrypoint \
 && mkdir -p /data && chown node:node /data /opt/cleitext/tmp

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    MEDIA_PATH=/data/media \
    PLUGINS_PATH=/data/plugins \
    THEMES_PATH=/data/themes

USER node
WORKDIR /opt/cleitext
VOLUME /data
EXPOSE 3000
ENTRYPOINT ["cleitext-entrypoint"]
