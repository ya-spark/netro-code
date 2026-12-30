# C19. Shared data

Netro Code uses the keys and tools that you have already set up for the rest of Netro.

- **Step:** 4. With the rest of Netro
- **Repo:** `netro-code`
- **Needs:** C05

## What it does

- The setup offers to copy the AI keys of NetroBot (C11). NetroBot's data is only read, and only after you say yes.
- `/servers add <name> <address or command>` adds an MCP server, for all of your projects. That can be a gateway of Netro, or any other server. If it needs a key, it asks for one and keeps it encrypted.
- `/servers` lists them, and removes one.
- You are asked before each use of a tool, also in Auto mode. "Always" is for one tool in one project.

## Done when

- [x] A server that was added in one project has its tools in the others.
- [x] What a server gives back is read without any tools first, because others may have written it.
- [x] A project's own files cannot add a server.
- [x] A server cannot take the name of one of Netro Code's own tools.
- [x] A server that does not answer does not stop the work.
- [x] A key goes only to its server, and removing the server forgets it.

## Decided while building

- NetroBot and Netro Code keep their own databases. Two programs that run tasks from one database would both pick up the same task.
- NetroBot does not offer its gateway to other programs yet. `netro-gateway` can (G11), and NetroBot needs a screen for the keys. Until then, add the same servers here.
- `netro code --projects` prints the list of projects for other programs. It came with C21, the first to need it.

## Not in this item

- Servers with a sign-in page of their own. They need a key for now.
- Questions that a server asks in the middle of a call. The answer is no.
