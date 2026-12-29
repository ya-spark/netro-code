# C17. Connection for other programs

Editors and NetroBot start Netro Code and talk to it, over the Agent Client Protocol.

- **Step:** 3. Editors
- **Repo:** `netro-code`
- **Needs:** C08, C09

## What it does

- `netro code --acp` talks to the program that started it, instead of showing a screen.
- The editor shows the answer as it comes, each step, and each change to a file as a diff. It asks you what the terminal would ask, with the same answers.
- Each chat has its own mode: Ask, Plan or Auto. The AI model can be changed too, for all chats of the project.
- Earlier chats are listed and can be opened again. They are the same as in the terminal.
- `/review`, `/changes`, `/undo` and some other commands work in the chat.
- In a folder that it does not know yet, it asks first whether you trust it, before anything in it is read.
- When a task reaches its limit, it asks whether to carry on.

## Done when

- [x] What needs a yes in the terminal needs one here, and a question that is cancelled allows nothing.
- [x] Cancelling stops the work.
- [x] A chat can be opened again with what was said and done.
- [x] Nothing but the protocol is written to the output.
- [ ] It works in Zed.
- [ ] It works in a JetBrains editor.

## How it is built

- `src/code/acp.ts` uses version 1 of the protocol, with the official library. It stands on the same `Conversation` as the terminal, so both do the same.
- Without an AI model, it says that signing in is needed, and offers `netro code --setup` for that.
- A project can be open in one place at a time, the terminal or one editor, because each has its own data that only one program may write. The second one says so.

## Not in this item

- Changes in the editor that are not saved are not seen. Save the file first.
- MCP servers that the editor passes on are not used. Netro's own gateway is for that.
- Images.
