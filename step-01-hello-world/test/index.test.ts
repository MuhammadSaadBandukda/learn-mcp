import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

interface JsonRpcToolResult {
  id: number;
  result?: {
    content: Array<{ type: string; text: string }>;
    structuredContent?: { greeting: string };
  };
}

function parseSseOrJson(body: string): JsonRpcToolResult {
  const dataLine = body
    .split("\n")
    .find((line) => line.startsWith("data: "));
  const jsonText = dataLine ? dataLine.slice("data: ".length) : body;
  return JSON.parse(jsonText) as JsonRpcToolResult;
}

describe("learn-mcp-step-01 stateless MCP server", () => {
  it("handles 20 concurrent greet calls without leaking state between requests", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `User-${i + 1}`);

    const results = await Promise.all(
      names.map(async (name, index) => {
        const response = await SELF.fetch("http://example.com/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: index + 1,
            method: "tools/call",
            params: {
              name: "greet",
              arguments: { name },
            },
          }),
        });

        expect(response.status).toBe(200);
        const raw = await response.text();
        return { name, index, payload: parseSseOrJson(raw) };
      }),
    );

    for (const { name, index, payload } of results) {
      expect(payload.id).toBe(index + 1);
      const text = payload.result?.content[0]?.text ?? "";
      expect(text).toContain(`Hello, ${name}!`);
      expect(payload.result?.structuredContent?.greeting).toContain(
        `Hello, ${name}!`,
      );
    }
  });
});
