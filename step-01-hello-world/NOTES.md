Live MCP URL: `https://learn-mcp-step-01.saadbandukda.workers.dev/mcp`

# Step 01: Hello World — Notes

Minimal stateless remote MCP server on Cloudflare Workers (`learn-mcp-step-01`) exposing `/mcp` via `createMcpHandler` (`agents/mcp/server`) and `@modelcontextprotocol/server` v2, with two read-only tools: `greet` and `get_time`.

## Run Locally

```bash
cd step-01-hello-world
npm install
npm run dev
```

The server listens on `http://localhost:8787/mcp`. To inspect tools interactively, run the MCP Inspector in a second terminal:

```bash
npx @modelcontextprotocol/inspector
```

Connect using **Transport Type:** `Streamable HTTP` and **URL:** `http://localhost:8787/mcp`.

## Type-Check & Test

```bash
npm run typecheck   # generates worker-configuration.d.ts and runs tsc --noEmit
npm test            # runs Vitest (20 concurrent greet calls via Workers pool)
```

## Deploy

```bash
npx wrangler login
npm run deploy
```

Deployed endpoint: `https://learn-mcp-step-01.saadbandukda.workers.dev/mcp`.
