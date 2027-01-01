# AegisHarness v10.0 — Zero-Trust, Zero-Dependency Enterprise AI Agent OS Container
FROM node:24-alpine

LABEL org.opencontainers.image.title="AegisHarness" \
      org.opencontainers.image.description="Zero-Trust, Research-Grade Operating System for AI Agents (Tarjan/Ochiai SBFL, DeMillo Mutation Gate, RFC-6962 Merkle Proofs, Lamport Vector Clocks, Zeller ddmin, Ed25519 CI Attestations)" \
      org.opencontainers.image.source="https://github.com/shivansh189/aegis-harness" \
      org.opencontainers.image.url="https://github.com/shivansh189/aegis-harness" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="10.0.0"

RUN apk add --no-cache git ca-certificates python3 && \
    ln -sf /usr/bin/python3 /usr/bin/python && \
    addgroup -S aegis && adduser -S aegis -G aegis

WORKDIR /app

COPY --chown=aegis:aegis package.json tsconfig.json README.md LICENSE SECURITY.md ./
COPY --chown=aegis:aegis src ./src
COPY --chown=aegis:aegis sdk ./sdk
COPY --chown=aegis:aegis knowledge ./knowledge
COPY --chown=aegis:aegis sample-repo ./sample-repo
COPY --chown=aegis:aegis sample-repos ./sample-repos

RUN mkdir -p /app/.aegis-runs && chown -R aegis:aegis /app/.aegis-runs

USER aegis

ENV PORT=4310 \
    HOST=0.0.0.0 \
    NODE_ENV=production \
    AEGIS_SANDBOX_BACKEND=worktree

EXPOSE 4310

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4310/healthz || exit 1

CMD ["node", "src/cli.ts", "serve"]
