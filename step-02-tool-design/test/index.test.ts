import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

interface JsonRpcToolResult {
  id: number;
  result?: {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
    structuredContent?: Record<string, unknown>;
  };
}

function parseSseOrJson(body: string): JsonRpcToolResult {
  const dataLine = body
    .split("\n")
    .find((line) => line.startsWith("data: "));
  const jsonText = dataLine ? dataLine.slice("data: ".length) : body;
  return JSON.parse(jsonText) as JsonRpcToolResult;
}

async function callTool(
  id: number,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcToolResult> {
  const response = await SELF.fetch("http://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  expect(response.status).toBe(200);
  return parseSseOrJson(await response.text());
}

describe("learn-mcp-step-02 notes toolset", () => {
  it("creates, lists, gets, and deletes a note in Workers KV", async () => {
    const created = await callTool(1, "create_note", {
      title: "Karachi Foods pricing",
      body: "Called Ali at Karachi Foods, wants a price list on Friday.",
      category: "pricing",
      account: "Karachi Foods",
    });

    const createdNote = created.result?.structuredContent as {
      id: string;
      title: string;
      category: string;
    };
    expect(createdNote.id).toBeTruthy();
    expect(createdNote.title).toBe("Karachi Foods pricing");

    const listed = await callTool(2, "list_notes", { category: "pricing" });
    const listedData = listed.result?.structuredContent as {
      notes: Array<{ id: string }>;
      count: number;
    };
    expect(listedData.count).toBeGreaterThanOrEqual(1);
    expect(listedData.notes.some((n) => n.id === createdNote.id)).toBe(true);

    const fetched = await callTool(3, "get_note", { id: createdNote.id });
    const fetchedData = fetched.result?.structuredContent as {
      id: string;
      body: string;
    };
    expect(fetchedData.body).toContain("Karachi Foods");

    const deleted = await callTool(4, "delete_note", { id: createdNote.id });
    expect(deleted.result?.structuredContent).toEqual({
      deleted: true,
      id: createdNote.id,
    });

    const missing = await callTool(5, "get_note", { id: createdNote.id });
    expect(missing.result?.isError).toBe(true);
    expect(missing.result?.content[0]?.text).toContain("list_notes");
  });
});
