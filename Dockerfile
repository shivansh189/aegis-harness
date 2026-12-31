# AegisHarness v3.0 — Production VPC Container Image (Zero third-party npm deps)
FROM node:22-alpine

RUN apk add --no-cache git ca-certificates && \
    addgroup -S aegis && adduser -S aegis -G aegis

WORKDIR /app

COPY --chown=aegis:aegis package.json tsconfig.json ./
COPY --chown=aegis:aegis src ./src
COPY --chown=aegis:aegis sdk ./sdk
COPY --chown=aegis:aegis sample-repo ./sample-repo
COPY --chown=aegis:aegis sample-repos ./sample-repos

RUN mkdir -p /app/.aegis-runs && chown -R aegis:aegis /app/.aegis-runs

USER aegis

ENV PORT=4310 \
    NODE_ENV=production

EXPOSE 4310

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4310/v1/health || exit 1

CMD ["node", "src/cli.ts", "serve"]
