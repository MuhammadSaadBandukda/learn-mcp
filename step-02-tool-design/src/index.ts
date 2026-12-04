import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

const NOTE_CATEGORIES = ["call", "follow_up", "pricing", "general"] as const;
const NOTE_KEY_PREFIX = "note:";

const NoteCategorySchema = z.enum(NOTE_CATEGORIES);

const NoteIdSchema = z
  .string()
  .trim()
  .min(1, "Note ID cannot be empty")
  .max(64, "Note ID must be 64 characters or fewer")
  .regex(
    /^[a-zA-Z0-9_-]+$/,
    "Note ID may only contain letters, numbers, hyphens, and underscores",
  )
  .describe("The unique note ID returned by create_note or list_notes.");

interface NoteRecord {
  id: string;
  title: string;
  body: string;
  category: (typeof NOTE_CATEGORIES)[number];
  account?: string;
  createdAt: string;
}

interface NoteMetadata {
  id: string;
  title: string;
  category: (typeof NOTE_CATEGORIES)[number];
  account?: string;
  createdAt: string;
}

function noteKey(id: string): string {
  return `${NOTE_KEY_PREFIX}${id}`;
}

function errorResult(message: string) {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: message }],
  };
}

/**
 * Reads and parses a single note from KV without throwing on malformed JSON.
 */
async function readNoteByKey(
  notesKv: KVNamespace,
  key: string,
): Promise<NoteRecord | null> {
  const raw = await notesKv.get(key, "text");
  if (raw === null) {
    return null;
  }
  try {
    return JSON.parse(raw) as NoteRecord;
  } catch {
    return null;
  }
}

/**
 * Registers the Stockroom account notes tools on a fresh McpServer instance.
 */
function registerTools(server: McpServer, notesKv: KVNamespace): void {
  server.registerTool(
    "list_notes",
    {
      title: "List Account Notes",
      description:
        "List saved sales account notes from Workers KV, optionally filtered by category. Returns note IDs, titles, categories, account names, and timestamps (not full bodies). Use get_note with an ID to read the full body. Does NOT search inside note body text.",
      inputSchema: z.object({
        category: z
          .enum(["all", ...NOTE_CATEGORIES])
          .default("all")
          .describe(
            'Filter notes by category ("all", "call", "follow_up", "pricing", or "general"). Defaults to "all".',
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("Maximum number of notes to return (1-50). Defaults to 20."),
      }),
      outputSchema: z.object({
        notes: z.array(
          z.object({
            id: z.string(),
            title: z.string(),
            category: NoteCategorySchema,
            account: z.string().optional(),
            createdAt: z.string(),
          }),
        ),
        count: z.number().int(),
        truncated: z.boolean(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ category, limit }) => {
      try {
        const listed = await notesKv.list<NoteMetadata>({
          prefix: NOTE_KEY_PREFIX,
          limit: 100,
        });

        const allSummaries: NoteMetadata[] = [];
        for (const entry of listed.keys) {
          if (entry.metadata) {
            allSummaries.push(entry.metadata);
            continue;
          }
          const raw = await readNoteByKey(notesKv, entry.name);
          if (raw) {
            allSummaries.push({
              id: raw.id,
              title: raw.title,
              category: raw.category,
              account: raw.account,
              createdAt: raw.createdAt,
            });
          }
        }

        const filtered =
          category === "all"
            ? allSummaries
            : allSummaries.filter((note) => note.category === category);

        filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const notes = filtered.slice(0, limit);
        const truncated = filtered.length > limit || !listed.list_complete;

        const summaryText =
          notes.length === 0
            ? category === "all"
              ? "No notes found. Use create_note to save one."
              : `No notes found in category "${category}".`
            : `Found ${notes.length} note(s)${truncated ? " (truncated)" : ""}: ${notes
                .map((n) => `${n.title} [${n.id}]`)
                .join(", ")}.`;

        return {
          content: [{ type: "text", text: summaryText }],
          structuredContent: {
            notes,
            count: notes.length,
            truncated,
          },
        };
      } catch {
        return errorResult(
          "Could not list notes from Workers KV right now. Please try again in a moment.",
        );
      }
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get Account Note",
      description:
        "Fetch the full details and body of a single account note by its ID from Workers KV. Use list_notes first if you do not already know the note ID.",
      inputSchema: z.object({
        id: NoteIdSchema,
      }),
      outputSchema: z.object({
        id: z.string(),
        title: z.string(),
        body: z.string(),
        category: NoteCategorySchema,
        account: z.string().optional(),
        createdAt: z.string(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const note = await readNoteByKey(notesKv, noteKey(id));
        if (!note) {
          return errorResult(
            `Note "${id}" was not found. Use list_notes to see available note IDs.`,
          );
        }

        const accountLabel = note.account ? ` for ${note.account}` : "";
        return {
          content: [
            {
              type: "text",
              text: `${note.title}${accountLabel} [${note.category}] (${note.id}): ${note.body}`,
            },
          ],
          structuredContent: {
            id: note.id,
            title: note.title,
            body: note.body,
            category: note.category,
            account: note.account,
            createdAt: note.createdAt,
          },
        };
      } catch {
        return errorResult(
          `Could not read note "${id}" from Workers KV right now. Please try again or call list_notes.`,
        );
      }
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Account Note",
      description:
        "Create and save a new sales account note in Workers KV. Returns the generated note ID and saved fields. Use this when the user wants to record a call note, follow-up, or pricing request.",
      inputSchema: z.object({
        title: z
          .string()
          .trim()
          .min(1, "Title cannot be empty")
          .max(120, "Title must be 120 characters or fewer")
          .describe("Short summary title for the note (1-120 characters)."),
        body: z
          .string()
          .trim()
          .min(1, "Body cannot be empty")
          .max(4000, "Body must be 4000 characters or fewer")
          .describe("Full note text (1-4000 characters)."),
        category: NoteCategorySchema.default("general").describe(
          'Note category: "call", "follow_up", "pricing", or "general". Defaults to "general".',
        ),
        account: z
          .string()
          .trim()
          .min(1, "Account name cannot be empty when provided")
          .max(120, "Account name must be 120 characters or fewer")
          .optional()
          .describe(
            'Optional customer or distributor account name (for example "Karachi Foods").',
          ),
      }),
      outputSchema: z.object({
        id: z.string(),
        title: z.string(),
        body: z.string(),
        category: NoteCategorySchema,
        account: z.string().optional(),
        createdAt: z.string(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, body, category, account }) => {
      const note: NoteRecord = {
        id: crypto.randomUUID(),
        title,
        body,
        category,
        ...(account ? { account } : {}),
        createdAt: new Date().toISOString(),
      };

      const metadata: NoteMetadata = {
        id: note.id,
        title: note.title,
        category: note.category,
        ...(note.account ? { account: note.account } : {}),
        createdAt: note.createdAt,
      };

      try {
        await notesKv.put(noteKey(note.id), JSON.stringify(note), {
          metadata,
        });
      } catch {
        return errorResult(
          "Could not save the note to Workers KV right now. Please try create_note again.",
        );
      }

      const accountSuffix = note.account ? ` for ${note.account}` : "";
      return {
        content: [
          {
            type: "text",
            text: `Created note "${note.title}"${accountSuffix} [${note.category}] with ID ${note.id}.`,
          },
        ],
        structuredContent: {
          id: note.id,
          title: note.title,
          body: note.body,
          category: note.category,
          account: note.account,
          createdAt: note.createdAt,
        },
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete Account Note",
      description:
        "Permanently delete an account note from Workers KV by its ID. Use list_notes first if you need to look up or verify the note ID.",
      inputSchema: z.object({
        id: NoteIdSchema,
      }),
      outputSchema: z.object({
        deleted: z.boolean(),
        id: z.string(),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const existing = await readNoteByKey(notesKv, noteKey(id));
        if (!existing) {
          return errorResult(
            `Note "${id}" was not found, so nothing was deleted. Use list_notes to find valid note IDs.`,
          );
        }

        await notesKv.delete(noteKey(id));
        return {
          content: [
            {
              type: "text",
              text: `Deleted note "${existing.title}" (${id}).`,
            },
          ],
          structuredContent: {
            deleted: true,
            id,
          },
        };
      } catch {
        return errorResult(
          `Could not delete note "${id}" from Workers KV right now. Please try again or call list_notes to check its status.`,
        );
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
    name: "learn-mcp-step-02",
    version: "0.1.0",
  });
  registerTools(server, env.NOTES);
  return server;
}

const mcpHandler = createMcpHandler(createServer, {
  route: "/mcp",
});

export default {
  async fetch(
    request: Request,
    workerEnv: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp") {
      return mcpHandler(request, workerEnv, ctx);
    }
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
