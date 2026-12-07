# Organic Cloud Controller v0.2.0
Cloudflare Worker dashboard and control API, Turso-backed nodes/jobs, Rust Docker agent, manual two-stage stateless migration, account/budget metadata and audit events. No real cloud credentials included.

## Cloudflare deployment
Workers Builds: main, root /, build command empty, deploy command npx wrangler deploy. Node 22 recommended. No mandatory build-time secrets. Configure runtime secrets ADMIN_TOKEN (strong random), TURSO_DATABASE_URL (libsql://...), TURSO_AUTH_TOKEN in Worker Settings. Apply schema.sql to a dedicated Turso database using Turso CLI or console before using authenticated features. Public /health works without credentials.

## Agent
On dedicated Linux Docker host, enroll via dashboard. Build using cargo build --release in agent/. Install binary to /usr/local/bin/organic-agent. Create dedicated organic-agent account, allow Docker access, install service file and root-readable /etc/organic-agent.env containing ORGANIC_URL, ORGANIC_NODE_ID, ORGANIC_NODE_TOKEN. Enable service. Docker access is root-equivalent: use dedicated trusted hosts only. No arbitrary shell API, privileged containers or host mounts. Deploy only trusted images. Port mapping is loopback only; configure reverse proxy separately.

## Migration
Deploy destination with compatible image, independently verify application health and change external routing, then explicitly finish to queue source stop. No live memory or volume transfer. Docker state is checked but not application health. Jobs stranded by agent crash require manual reconciliation; no automatic retry of destructive work. No automatic failover, routing, remote provider deployments, billing enforcement or MCP yet. Provider records are metadata only. Dashboard is plain JS served by Worker to avoid a second deployment. No tests executed for this release.
