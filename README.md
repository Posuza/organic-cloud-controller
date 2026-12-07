# Organic Cloud Controller

Version 0.1.0 deployment bootstrap: dashboard and public health endpoint, no remote execution or configured agents. Cloudflare Workers Builds: main branch, root /, build command empty, deploy command `npx wrangler deploy`. Node.js 22 recommended. Local: `npm install`, `npm test`, `npm run dev`. Never commit secrets. Next: authenticated Rust agents, Turso queue, provider adapters and migration.
