# C05. Projects

A folder becomes a project, with its own rules, memory and chats.

- **Step:** 1. First version
- **Repo:** `netro-code`, with project memory in `netro-runtime`
- **Needs:** C01, and R14 in the [runtime queue](https://github.com/ya-spark/netro-runtime/blob/main/QUEUE.md)

## What it does

- Running `netro code` in a folder opens it as a project. Inside a git repo, the project is the whole repo.
- The first time, it asks whether you trust the folder. Until you say yes, nothing in the folder is read by the AI model or run.
- It reads `AGENTS.md` in the project, and one in a subfolder when it works there.
- Files in the repo can make Netro Code stricter, but can never allow anything.
- Memory, chats and permission rules belong to one project. They stay in `.netro-code` in your home folder, and never go into the repo.
- You can go back to an earlier chat, and see and delete what it remembers.

## Done when

- [x] A folder that is not trusted sends nothing to an AI model.
- [x] A repo with a file that tries to allow commands gets no extra permission.
- [x] A rule in `AGENTS.md` is followed without being repeated in the chat.
- [x] Something remembered in one project does not appear in another.
- [x] `git status` is clean after using Netro Code without changing any files.

## How it is built

- Each project has a database of its own, in `.netro-code/projects`. So two projects can be open at the same time, and nothing can get from one to the other. A second window in the same project says that it is open already.
- `netro code --continue` goes on in the last chat. Choosing another one, and seeing what it remembers, come with the screen in C06.
- Nothing in a repo is read as a setting. `AGENTS.md` is only told to the AI model.
- It remembers only what you ask it to.

## Not in this item

Sharing projects with NetroBot is C19.
