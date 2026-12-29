# C06. Terminal screen

You can have a conversation with Netro Code in the terminal, and see what it is doing.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C01

## What it does

- `netro code` opens a chat in the terminal. Answers appear as they are written.
- Each step is one line, such as "Read 3 files" or "Ran the tests", and can be opened to see more.
- When it needs a yes, it shows exactly what will happen, and offers Allow once, Allow always, Deny once and Deny always.
- You can stop it at any time, or type a message while it works to change its direction.
- It always shows the mode, the AI model and what the chat has cost.
- Closing the terminal in the middle of a task loses nothing. The next time, it offers to carry on.
- It can be used with the keyboard alone, and does not rely on colour to tell things apart.

## Done when

- [x] Stop ends the work before the next action.
- [x] A request that waits for a yes is still there after the terminal is closed and opened again.
- [x] It is readable in a window 80 characters wide, on a light and a dark background.
- [ ] It works in Windows Terminal, the Mac terminal and over SSH.

## How it is built

- `src/code/conversation.ts` holds one chat and what goes on in it, without knowing about a screen, so an editor can use it too. `src/code/screen/` draws it with Ink.
- What is over is written once and scrolls away with the terminal. Only what goes on now is drawn again.
- Enter sends. Alt and Enter, or `\` before Enter, starts a new line. Esc stops, Shift and Tab changes the mode, Ctrl and O opens the steps, Ctrl and C closes. `/help` shows the commands.
- What you type when a question comes up is kept, and is not taken as an answer to it.
- Signs in files and commands that would steer the terminal, or that nobody sees, are shown as codes.
- Tried by hand in a Linux terminal, 80 characters wide. Windows Terminal, the Mac terminal and SSH still have to be tried.

## Not in this item

Using it without a screen, such as in a script, is C16.
