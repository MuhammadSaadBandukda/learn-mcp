import {
  SELF,
  createExecutionContext,
  env,
  waitOnExecutionContext,
} from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index";

const MODERN_ENVELOPE_META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": {
    name: "vitest-client",
    version: "1.0.0",
  },
  "io.modelcontextprotocol/clientCapabilities": {},
};

interface JsonRpcResponse<T = Record<string, unknown>> {
  id?: number;
  method?: string;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

interface ToolResultPayload {
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
  structuredContent?: Record<string, unknown>;
}

function parseSseOrJson<T = Record<string, unknown>>(
  body: string,
): JsonRpcResponse<T> {
  const dataLine = body
    .split("\n")
    .find((line) => line.startsWith("data: "));
  const jsonText = dataLine ? dataLine.slice("data: ".length) : body;
  return JSON.parse(jsonText) as JsonRpcResponse<T>;
}

async function callMcp<T = Record<string, unknown>>(
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Promise<JsonRpcResponse<T>> {
  const mcpName =
    method === "tools/call" || method === "prompts/get"
      ? (params.name as string | undefined)
      : method === "resources/read"
        ? (params.uri as string | undefined)
        : undefined;

  const response = await SELF.fetch("http://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": method,
      ...(mcpName ? { "Mcp-Name": mcpName } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        _meta: MODERN_ENVELOPE_META,
        ...params,
      },
    }),
  });

  expect(response.status).toBe(200);
  return parseSseOrJson<T>(await response.text());
}

async function callTool(
  id: number,
  name: string,
  args: Record<string, unknown>,
): Promise<JsonRpcResponse<ToolResultPayload>> {
  return callMcp<ToolResultPayload>(id, "tools/call", {
    name,
    arguments: args,
  });
}

async function readNextSseMessage(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  state: { buffer: string },
): Promise<JsonRpcResponse> {
  while (true) {
    const normalized = state.buffer.replace(/\r\n/g, "\n");
    const separatorIndex = normalized.indexOf("\n\n");
    if (separatorIndex !== -1) {
      const rawEvent = normalized.slice(0, separatorIndex);
      state.buffer = normalized.slice(separatorIndex + 2);
      const dataLines = rawEvent
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice("data:".length).trimStart());
      if (dataLines.length > 0) {
        return JSON.parse(dataLines.join("\n")) as JsonRpcResponse;
      }
      continue;
    }

    const { value, done } = await reader.read();
    if (done) {
      throw new Error("SSE stream closed before expected message arrived");
    }
    state.buffer += decoder.decode(value, { stream: true });
  }
}

describe("learn-mcp-step-03 notes toolset and resources", () => {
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

  it("exposes notes via note://{id} resource template, resources/list, and resources/read", async () => {
    const templates = await callMcp<{
      resourceTemplates: Array<{ uriTemplate: string; name: string }>;
    }>(10, "resources/templates/list");
    expect(
      templates.result?.resourceTemplates.some(
        (t) => t.uriTemplate === "note://{id}",
      ),
    ).toBe(true);

    const created = await callTool(11, "create_note", {
      title: "Lahore Traders follow-up",
      body: "Send updated wholesale carton discounts by Monday.",
      category: "follow_up",
      account: "Lahore Traders",
    });
    const createdNote = created.result?.structuredContent as { id: string };
    const uri = `note://${createdNote.id}`;

    const listed = await callMcp<{
      resources: Array<{ uri: string; title?: string; mimeType?: string }>;
    }>(12, "resources/list");
    const match = listed.result?.resources.find((r) => r.uri === uri);
    expect(match).toBeDefined();
    expect(match?.title).toBe("Lahore Traders follow-up");
    expect(match?.mimeType).toBe("text/plain");

    const read = await callMcp<{
      contents: Array<{ uri: string; mimeType?: string; text?: string }>;
    }>(13, "resources/read", { uri });
    expect(read.result?.contents).toHaveLength(1);
    expect(read.result?.contents[0]?.uri).toBe(uri);
    expect(read.result?.contents[0]?.mimeType).toBe("text/plain");
    expect(read.result?.contents[0]?.text).toContain("Lahore Traders follow-up");
    expect(read.result?.contents[0]?.text).toContain(
      "Send updated wholesale carton discounts by Monday.",
    );

    await callTool(14, "delete_note", { id: createdNote.id });

    const missing = await callMcp(15, "resources/read", { uri });
    expect(missing.error?.code).toBe(-32602);
    expect(missing.error?.message).toContain("Resource not found");
    expect((missing.error?.data as { uri?: string } | undefined)?.uri).toBe(
      uri,
    );
  });

  it("sends notifications/resources/list_changed over subscriptions/listen on create and delete", async () => {
    const listenCtx = createExecutionContext();
    const listenResponse = await worker.fetch(
      new Request("http://example.com/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "subscriptions/listen",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 20,
          method: "subscriptions/listen",
          params: {
            _meta: MODERN_ENVELOPE_META,
            notifications: {
              resourcesListChanged: true,
            },
          },
        }),
      }),
      env,
      listenCtx,
    );

    expect(listenResponse.status).toBe(200);
    expect(listenResponse.headers.get("content-type")).toContain(
      "text/event-stream",
    );

    const reader = listenResponse.body!.getReader();
    const decoder = new TextDecoder();
    const state = { buffer: "" };

    async function callDirectTool(
      id: number,
      name: string,
      args: Record<string, unknown>,
    ): Promise<JsonRpcResponse<ToolResultPayload>> {
      const ctx = createExecutionContext();
      const response = await worker.fetch(
        new Request("http://example.com/mcp", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            "MCP-Protocol-Version": "2026-07-28",
            "Mcp-Method": "tools/call",
            "Mcp-Name": name,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id,
            method: "tools/call",
            params: {
              _meta: MODERN_ENVELOPE_META,
              name,
              arguments: args,
            },
          }),
        }),
        env,
        ctx,
      );
      await waitOnExecutionContext(ctx);
      expect(response.status).toBe(200);
      return parseSseOrJson<ToolResultPayload>(await response.text());
    }

    try {
      const ack = await readNextSseMessage(reader, decoder, state);
      expect(ack.method).toBe("notifications/subscriptions/acknowledged");

      const created = await callDirectTool(21, "create_note", {
        title: "Multan Mart call",
        body: "Requested sample pack for new store opening.",
        category: "call",
        account: "Multan Mart",
      });
      const createdNote = created.result?.structuredContent as { id: string };

      const afterCreate = await readNextSseMessage(reader, decoder, state);
      expect(afterCreate.method).toBe("notifications/resources/list_changed");

      await callDirectTool(22, "delete_note", { id: createdNote.id });

      const afterDelete = await readNextSseMessage(reader, decoder, state);
      expect(afterDelete.method).toBe("notifications/resources/list_changed");
    } finally {
      await reader.cancel();
      await waitOnExecutionContext(listenCtx);
    }
  });

  it("lists summarize_notes prompt and builds messages with and without tag", async () => {
    const listed = await callMcp<{
      prompts: Array<{
        name: string;
        title?: string;
        arguments?: Array<{ name: string; required?: boolean }>;
      }>;
    }>(30, "prompts/list");

    const prompt = listed.result?.prompts.find(
      (p) => p.name === "summarize_notes",
    );
    expect(prompt).toBeDefined();
    expect(prompt?.arguments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "tag", required: false }),
      ]),
    );

    const allNotesPrompt = await callMcp<{
      messages: Array<{ role: string; content: { type: string; text: string } }>;
    }>(31, "prompts/get", {
      name: "summarize_notes",
    });
    expect(allNotesPrompt.result?.messages).toHaveLength(1);
    const allText = allNotesPrompt.result?.messages[0]?.content.text ?? "";
    expect(allNotesPrompt.result?.messages[0]?.role).toBe("user");
    expect(allText).toContain("list_notes");
    expect(allText).toContain("get_note");
    expect(allText).toContain("note://{id}");

    const taggedPrompt = await callMcp<{
      messages: Array<{ role: string; content: { type: string; text: string } }>;
    }>(32, "prompts/get", {
      name: "summarize_notes",
      arguments: { tag: "pricing" },
    });
    const taggedText = taggedPrompt.result?.messages[0]?.content.text ?? "";
    expect(taggedText).toContain('tag "pricing"');
    expect(taggedText).toContain("list_notes");
    expect(taggedText).toContain("note://{id}");
  });
});
