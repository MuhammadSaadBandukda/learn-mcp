import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

/**
 * Registers the server's tools on a fresh McpServer instance.
 */
function registerTools(server: McpServer): void {
  server.registerTool(
    "greet",
    {
      title: "Greet User",
      description:
        "Return a friendly greeting for a person by name. Use this when the user asks to be greeted or wants to say hello to someone.",
      inputSchema: z.object({
        name: z
          .string()
          .trim()
          .min(1, "Name cannot be empty")
          .max(100, "Name must be 100 characters or fewer")
          .describe("The name of the person to greet"),
      }),
      outputSchema: z.object({
        greeting: z.string(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to Stockroom's MCP server.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get Current Time",
      description:
        "Return the current date and time, formatted for an optional IANA timezone (defaults to UTC). Use this when the user asks for the current time or date.",
      inputSchema: z.object({
        timezone: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .optional()
          .describe(
            'Optional IANA timezone identifier, such as "UTC", "Asia/Karachi", or "America/New_York". Defaults to "UTC".',
          ),
      }),
      outputSchema: z.object({
        timezone: z.string(),
        iso: z.string(),
        formatted: z.string(),
      }),
      annotations: {
        readOnlyHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const tz = timezone ?? "UTC";
      const now = new Date();
      try {
        const formatted = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);
        const output = {
          timezone: tz,
          iso: now.toISOString(),
          formatted,
        };
        return {
          content: [{ type: "text", text: `${formatted} (${tz})` }],
          structuredContent: output,
        };
      } catch {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Invalid IANA timezone "${tz}". Try a valid identifier like "UTC", "Asia/Karachi", or "America/New_York".`,
            },
          ],
        };
      }
    },
  );
}

/**
 * Builds a fresh McpServer instance for each incoming request so no
 * per-request state is ever retained in module scope.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.1.0",
  });
  registerTools(server);
  return server;
}

const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
});

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(request, env, ctx);
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
