# C21. Code section in the app

Work with Netro Code inside the NetroBot app, instead of in a terminal.

- **Step:** 4. With the rest of Netro
- **Repo:** both. The screen is in `netrobot`, the list of projects here
- **Needs:** C08, C19

## What it does

- **Code** in the menu of NetroBot shows your projects, the last used first, and opens a new folder.
- In a project you ask for a change, see each step and its diff, and allow it or not.
- You can go through the changes, undo a step, choose the mode and the AI model, stop the work, and go on in a past chat.
- The menu counts the questions that wait for you. **Pause everything** in NetroBot stops this work too.
- If Netro Code is not installed, the page says how to install it.

## Done when

- [x] It works with the installed Netro Code, over the Agent Client Protocol.
- [x] A folder that Netro Code has not seen gets the same question about trust as in the terminal.
- [x] `netro code --projects` prints the trusted projects as JSON, for NetroBot and other programs.
- [x] It was tried in a real browser, in light and dark and at phone width, with a pretend AI model.

## Decided while building

- Chats, rules and keys stay with Netro Code. NetroBot keeps no copy, so a chat from the terminal goes on in the app.
- A project is open in one place at a time. If it is open in a terminal, the app says so.
- NetroBot ends the program after two minutes without use, so that the project is free for the terminal again.
