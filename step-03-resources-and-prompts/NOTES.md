# Step 03: Resources and Prompts — Notes

- **Live MCP URL:** `https://learn-mcp-step-03.saadbandukda.workers.dev/mcp`

---

## Why MCP Prompts Are Rarely Used Today (and How Skills Over MCP Differ)

### Why MCP prompts have mostly fallen out of use
MCP prompts are still part of the `2026-07-28` specification (not deprecated), so learning them matters for understanding the protocol. In practice, however, very few production MCP servers rely on them today:

1. **Discoverability friction:** Because prompts are **user-controlled**, a human has to remember that a prompt exists, know which slash command or menu to open, and manually fill in string-only arguments. Most users simply type what they want in plain language instead.
2. **Uneven client UI support:** Every MCP host decides whether and how to render a prompt picker. Some clients expose slash menus, while others hide prompts completely or show them inconsistently.
3. **Static templates, not reusable procedures:** A prompt only injects a starter message at the moment the user clicks it. It does not travel cleanly as a modular multi-step playbook that an agent can consult mid-task.

### How a Skill served over MCP (Step 10) differs

| Dimension | MCP Prompt (Step 3) | Skill over MCP (Step 10) |
| --- | --- | --- |
| **Who picks it?** | **The user** picks it manually from a menu or slash command. | **The model** picks it automatically when the user's request matches the skill's description (or the user can still ask for it by name). |
| **When does it load?** | Only at the exact moment a user clicks it to start a turn. | **On demand (progressive disclosure):** the model sees short skill names and descriptions up front, and reads the full `skill://` resource (`resources/read`) only when the task actually needs that procedure. |
| **Why does it work better across clients?** | Depends on each host app building and surfacing a prompt-picker UI. | Built on standard MCP **resources** (`skill://`) and the model's normal tool/resource loop, so it works consistently across clients and supports shared + per-company playbooks without needing custom prompt UI. |

---

## Server Review: Tool, Resource, or Prompt?

Below is every feature currently exposed by `learn-mcp-step-03` (`src/index.ts`), why it uses its current MCP primitive, and what should move as the server evolves.

| Feature | Current Primitive | Who Controls It | Why It Fits Here |
| --- | --- | --- | --- |
| `list_notes` | **Tool** | Model | Accepts filter/pagination parameters (`category`, `limit`) that the model chooses dynamically during a conversation, and guarantees notes can be discovered even in clients that do not surface resources. |
| `get_note` | **Tool** | Model | Lets the model fetch a single note's full body and structured fields on demand (typically after `list_notes`) when the user did not manually attach a resource—essential for cross-client portability. |
| `create_note` | **Tool** | Model | Mutates state (writes a new note to Workers KV and emits `notifications/resources/list_changed`). Side effects belong exclusively in tools. |
| `delete_note` | **Tool** | Model | Destructive state mutation (`destructiveHint: true`; deletes from Workers KV and emits `notifications/resources/list_changed`). Must be a tool so the host can confirm/guard it. |
| `note://{id}` (`resources/list`, `resources/read`) | **Resource** (via template) | Host app / User | Read-only account notes with stable addresses (`note://{id}`) that a sales rep or host UI can browse and attach directly to a chat as context, without waiting for the model to call a tool. |
| `summarize_notes` | **Prompt** | User | Pure, side-effect-free message template with an optional string `tag` argument that a manager picks from a menu/slash command to kick off a repeatable weekly summary. |

### What Should Move (and What Should Stay)

1. **Move `summarize_notes` from a Prompt → a Skill over MCP (Step 10):**
   - Today a manager must know the `summarize_notes` prompt exists and trigger it manually, and host support for prompt menus is uneven across Claude and ChatGPT.
   - Moving this summary workflow into a `skill://` resource in Step 10 lets the model load Stockroom's reporting playbook automatically whenever someone asks *"summarize this week's pricing notes"* in natural language, working reliably across clients.
2. **Keep `list_notes` and `get_note` alongside `note://{id}` (do not remove the overlap):**
   - `get_note` and `note://{id}` expose the same underlying note, but for **different controllers**: `note://{id}` gives the **user/app** direct attachment control, while `list_notes` + `get_note` give the **model** filtered lookup and serve as the portable fallback in clients where resources are hidden or unsupported.
3. **Optional cleanup (`src/bad-tool-example.ts`):**
   - `src/bad-tool-example.ts` was carried over from Step 2's good-vs-bad tool comparison and is not registered by `src/index.ts`. It does not affect the live server, and can be removed whenever you want to trim Step 2 leftovers.

---

## Cross-Client Testing Notes

- **claude.ai (Free plan):** All three MCP primitives worked against `https://learn-mcp-step-03.saadbandukda.workers.dev/mcp` — tools (`create_note`), attaching a saved note as a `note://{id}` resource from `+ → Add from learn-mcp-step-03` (`claude.png`), and invoking the `summarize_notes` prompt with `tag = "pricing"` (`claude-prompt.jpg`).
- **ChatGPT (custom MCP server):** Only the **tools** surface is exposed in ChatGPT's UI today; MCP **resources** (`note://{id}`) and **prompts** (`summarize_notes`) do not appear in the composer menu. Keeping `list_notes` and `get_note` as tools lets users reach the same notes in ChatGPT.

---

## Practice Questions

Practice: 1 D, 2 A, 3 C, 4 C, 5 D, 6 D, 7 B, 8 C, 9 D, 10 B (Score: 8/10 — missed 3, 6)

---

## Reflection

- **Learned:** I learned what MCP resources are. I had no idea before, and they are a great way to expose repeatedly used lists or files and attach them to Claude in just a few clicks. I also learned that a prompt is a reusable fill-in-the-blanks message template, though skills over MCP have largely taken over that role in modern servers.
- **Hard:** Understanding resources from text alone took a long time, so I built and tested them live first to see what a resource actually looks like in action. Reading the code was also tricky when tracing the list-changed signal: I found the `onNotesChanged` callback parameter in `registerTools`, and it took time to trace where it actually fires inside `create_note` and `delete_note`.
- **Next on my own:** I will explore practical real-world use cases where MCP resources are the best fit, using the MCP Resources docs and real MCP server examples, because resources seem genuinely interesting to me.




