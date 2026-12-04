import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Deliberately badly designed tool for Step 02 comparison.
 * Do NOT register this on the production server.
 */
export function registerBadTool(
  server: McpServer,
  notesKv: KVNamespace,
): void {
  server.registerTool(
    "handle_note",
    {
      // Anti-pattern 1: Vague name, no title, empty description.
      description: "",
      // Anti-pattern 2: Loose schema — optional strings, no enums, no limits, no .describe().
      inputSchema: z.object({
        mode: z.string().optional(),
        id: z.string().optional(),
        text: z.string().optional(),
        extra: z.record(z.string(), z.unknown()).optional(),
      }),
      // Anti-pattern 3: No outputSchema and no annotations (hosts assume worst case).
    },
    async (args) => {
      // Anti-pattern 4: Mixes read, create, and delete in one tool.
      if (args.mode === "get") {
        const val = await notesKv.get(args.id ?? "");
        if (!val) {
          // Anti-pattern 5: Throws an opaque exception instead of a recoverable isError result.
          throw new Error("missing");
        }
        return { content: [{ type: "text", text: val }] };
      }

      if (args.mode === "del") {
        await notesKv.delete(args.id ?? "");
        // Anti-pattern 6: Bare "ok" with no ID or confirmation details.
        return { content: [{ type: "text", text: "ok" }] };
      }

      const id = String(Date.now());
      await notesKv.put(id, args.text ?? "");
      // Anti-pattern 7: Doesn't return the new ID or structuredContent.
      return { content: [{ type: "text", text: "done" }] };
    },
  );
}
