# BuildKit is required for the npm download cache. Keep APT retries bounded
# across all three stages and refuse incomplete repository index updates.
FROM node:24-bookworm-slim AS base
RUN printf '%s\n' 'Acquire::Retries "3";' 'Acquire::http::Timeout "120";' \
    'Acquire::https::Timeout "120";' 'APT::Update::Error-Mode "any";' > /etc/apt/apt.conf.d/80usd-build

# Build-time only, checksum-verified voice assets; same immutable API image on LAN.
FROM base AS voice-assets
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY voice/install-assets.py /tmp/install-assets.py
RUN python3 /tmp/install-assets.py
COPY voice/recognize.py voice/resource_guard.py /opt/usd-voice/

# Compile with the complete pinned toolchain, but never publish that
# toolchain (Nest CLI, Jest, TypeScript, nested vulnerable dev packages) in
# the service image.
FROM base AS dependencies
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# Builder-only settings. maxsockets is per origin. Cache package bytes only,
# never node_modules, credentials, npm logs or the audit result.
ENV npm_config_maxsockets=5 \
    npm_config_fetch_timeout=600000 \
    npm_config_fetch_retries=2 \
    npm_config_fetch_retry_mintimeout=15000 \
    npm_config_fetch_retry_maxtimeout=90000
COPY docker/npm-retry.sh /tmp/npm-retry.sh
COPY package.json package-lock.json ./
# At most three full locked installs, with 10s and 20s backoff.
RUN --mount=type=cache,id=usd-backend-npm-v1,target=/root/.npm/_cacache,sharing=locked \
    bash /tmp/npm-retry.sh 3 npm ci --foreground-scripts --prefer-offline

FROM dependencies AS build
COPY . .
RUN rm -f docker/npm-retry.sh \
  && DATABASE_URL=postgresql://usd:usd@127.0.0.1:5432/usd?schema=public npm run build

# Existing supervised Ubuntu schema-migration scripts run
# `docker run --entrypoint npx <api-image> prisma migrate deploy`.
# Keep precisely the *pinned Prisma CLI and its runtime graph* as production
# dependencies inside the image, without exposing the rest of devDependencies.
# Root manifest is adjusted INSIDE the Docker builder only (not in Git), then
# npm prune recalculates the runtime graph from the committed lockfile.
RUN node -e 'const fs=require("node:fs");const pkg=JSON.parse(fs.readFileSync("package.json","utf8"));const lock=JSON.parse(fs.readFileSync("package-lock.json","utf8"));const version=pkg.devDependencies.prisma;if(!version||!lock.packages[""].devDependencies.prisma)throw Error("Prisma CLI pin missing");pkg.dependencies.prisma=version;delete pkg.devDependencies.prisma;lock.packages[""].dependencies.prisma=version;delete lock.packages[""].devDependencies.prisma;fs.writeFileSync("package.json",JSON.stringify(pkg)+"\n");fs.writeFileSync("package-lock.json",JSON.stringify(lock)+"\n")'
RUN --mount=type=cache,id=usd-backend-npm-v1,target=/root/.npm/_cacache,sharing=locked \
    bash /tmp/npm-retry.sh 3 npm prune --omit=dev --no-fund --no-audit \
  && test -x node_modules/.bin/prisma \
  && DATABASE_URL=postgresql://usd:usd@127.0.0.1:5432/usd ./node_modules/.bin/prisma --version \
  && node -e 'require.resolve("@prisma/client")' \
  && bash /tmp/npm-retry.sh 3 npm audit --omit=dev --audit-level=high
ARG USD_RELEASE_SHA=development
RUN node -e 'const fs=require("node:fs");const revision=process.env.USD_RELEASE_SHA;if(revision!=="development"&&!/^[a-f0-9]{40}$/.test(revision))process.exit(1);fs.writeFileSync("usd-release.json",JSON.stringify({revision})+"\n")'

# The published image has no build toolchain, no root process, and retains the
# CLI only because the reviewed migration/recovery path requires it.
FROM base AS runtime
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates python3 libgomp1 \
  && rm -rf /var/lib/apt/lists/* /etc/apt/apt.conf.d/80usd-build
COPY --from=build --chown=node:node /app /app
COPY --from=voice-assets /opt/usd-voice /opt/usd-voice
ARG USD_RELEASE_SHA=development
LABEL org.opencontainers.image.revision=${USD_RELEASE_SHA}
# Compatibility contract for stored, including withdrawn, V2 programmes.
LABEL org.usd.bassrace-writer-floor="2"
ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
