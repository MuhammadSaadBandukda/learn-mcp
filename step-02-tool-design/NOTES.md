Live MCP URL: `https://learn-mcp-step-02.saadbandukda.workers.dev/mcp`

# Step 02: Designing Good Tools — Notes

Remote MCP server on Cloudflare Workers (`learn-mcp-step-02`) exposing `/mcp` via `createMcpHandler` (`agents/mcp/server`) and `@modelcontextprotocol/server` v2, with a four-tool Stockroom account-notes workflow backed by Cloudflare Workers KV (`NOTES`).

## What I Built & Design Choices

- **Workers KV instead of in-memory state:** Notes are stored in the `NOTES` KV namespace (`note:<id>`) rather than a module-level `Map` or array, because Cloudflare Workers run across ephemeral isolates where in-memory data is lost between requests or across edge locations.
- **Four focused tools:** `list_notes` (metadata + optional category filter), `get_note` (full note by ID), `create_note` (validated title, body, category enum `call | follow_up | pricing | general`, optional account), and `delete_note`.
- **Tight schemas, annotations, and structured output:** Each tool validates inputs with Zod, returns `structuredContent` alongside a human-readable summary, and sets MCP annotations (`readOnlyHint: true` on read tools, `destructiveHint: true` on `delete_note`). Missing notes or invalid IDs return recoverable `{ isError: true }` messages instead of throwing.
- **Bad vs. good tool comparison:** Documented in `TOOL-COMPARISON.md` (with `src/bad-tool-example.ts` kept separate and unregistered in production).

## Run Locally

```bash
cd step-02-tool-design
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
npm test            # runs Vitest (Workers pool)
```

## Deploy

```bash
npx wrangler login
npm run deploy
```

Deployed endpoint: `https://learn-mcp-step-02.saadbandukda.workers.dev/mcp`.

## Screenshots

![Claude testing](claude.png)

![ChatGPT testing](chatgpt.png)
