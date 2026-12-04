# Good vs. Bad MCP Tool Design

This compares our production notes tools in [`src/index.ts`](src/index.ts) against the deliberately bad `handle_note` tool in [`src/bad-tool-example.ts`](src/bad-tool-example.ts).

## Side-by-side comparison

| Aspect | Bad (`handle_note`) | Good (`create_note`, `get_note`, `list_notes`, `delete_note`) |
|---|---|---|
| **Name & title** | Vague `handle_note`, no `title`. | Specific verb+noun names (`create_note`, `delete_note`) and clear `title`s. |
| **Description** | Empty string `""` — the model has to guess what it does. | Explains what it does, what it returns, and when to use a sibling tool (e.g., *"Use `list_notes` first if you do not know the ID"*). |
| **Input schema** | Optional `z.string()` fields, no enums, no length limits, no `.describe()`. | Required fields, `z.enum(["call", "follow_up", "pricing", "general"])`, `.trim().min().max()`, ID regex, and `.describe()` on every parameter. |
| **Read/write split** | Mixes read, create, and delete into one tool via `mode`. | Separate tools for reading (`list_notes`, `get_note`), creating (`create_note`), and deleting (`delete_note`). |
| **Annotations** | None — hosts assume every call is destructive. | `readOnlyHint: true` on reads (safe to auto-approve) and `destructiveHint: true` on `delete_note` (triggers confirmation). |
| **Output** | Returns bare `"done"` or `"ok"` with no ID and no `structuredContent`. | Returns `outputSchema` + `structuredContent` alongside a human-readable summary containing the note ID. |
| **Errors** | Throws `new Error("missing")`, giving the model no next step. | Returns `{ isError: true, content: [...] }` telling the model to call `list_notes` to find valid IDs. |

## Why the good version gets called correctly more often

1. **Tool selection relies on names and descriptions.** Models never read your TypeScript code. When `description` is empty and the name is `handle_note`, the model doesn't know whether it reads, creates, searches, or deletes—so it either skips the tool or passes the wrong `mode`.
2. **Tight schemas prevent bad arguments.** With `z.enum(...)` for `category` and `.describe()` on every field, the model knows the exact valid values before making the call, instead of guessing `"del"` vs `"delete"` vs `"remove"`.
3. **Returning IDs and recoverable errors keeps multi-step flows working.** Returning `"done"` without the created `id` leaves the model unable to fetch or delete the note later. Returning a helpful `isError: true` message lets the model self-correct by calling `list_notes`.
4. **Annotations enable safe UX.** Splitting reads from `delete_note` lets Claude and ChatGPT auto-approve safe lookups while still prompting the user before deleting data.
