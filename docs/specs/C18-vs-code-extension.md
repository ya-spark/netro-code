# C18. VS Code extension

Chat, approvals and reviewing changes in VS Code.

- **Step:** 3. Editors
- **Repo:** `netro-code`, in `editors/vscode`
- **Needs:** C17

## What it does

- Netro Code has its own place in the bar at the side, with the chat in it. The answer and each step show as they come.
- Before a file is changed, the change opens next to the code, as VS Code shows any other change. The chat asks with the same answers as the terminal. After the answer it closes.
- Each step that changed a file can be opened again as a change.
- `/review` goes through what the chat changed, file by file, to keep it or put it back.
- "Add to Netro Code Chat", in the menu of the right mouse button, puts a file or the selected lines with the next message.
- The mode and the AI model are chosen under the message. Earlier chats can be opened again.
- Without an AI model, a button opens the setup in a terminal of VS Code. A key is never typed into the chat.
- It says when files are not saved, because Netro Code reads them from the disk.

## Done when

- [x] A change waits for a yes, and a no or a stop changes nothing.
- [x] A change is shown in VS Code before and after the yes.
- [x] An earlier chat opens again, also after VS Code was closed.
- [x] It says what to do when the program or the AI model is missing.
- [x] An answer cannot load pictures or run anything in the view.
- [x] It works in VS Code on Linux.
- [ ] It works in VS Code on a Mac and on Windows.

## How it is built

- It starts `netro code --acp` and talks to it as any other editor does (C17). What is allowed is decided in that program, not in the extension.
- `talk.ts` and `chat.ts` know nothing of VS Code, so tests run them against the real program. `extension.ts` is the part for VS Code. `web/` is the view, which only shows what it is sent.
- `node scripts/vscode.mjs <folder>` puts it into one file of about 100 KB, `netro-code.vsix`.

## Not in this item

- Putting it on the marketplace of VS Code. That needs an account of the publisher, and is hard to undo.
- Bringing the `netro` program along. It is installed on its own.
- Accepting a part of a change. The terminal can do that.
