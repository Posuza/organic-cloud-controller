# Organic Cloud Controller

Lightweight Cloudflare Worker control plane for future multi-cloud Docker agents. Version 0.1 is a deployment bootstrap: dashboard and public health endpoint only. No cloud credentials, remote execution, or server connections are configured.

Cloudflare Workers Builds: select main, leave build command empty, use `npx wrangler deploy` as deploy command, root directory `/`. Requires Node.js 22 or newer for current Wrangler. Local: `npm install`, `npm run dev`, `npm test`, `npm run deploy`. Do not commit secrets.

Next: authenticated agent enrollment, Turso command queue, provider adapters and safe container migration.
