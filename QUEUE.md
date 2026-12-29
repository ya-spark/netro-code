# Queue

**The first version is being built.** The runtime has what it needs.

The work for Netro Code, in order. Take the first queued item whose needs are done. Each item of the first version links to its spec. Later items get one when their step is next.

- **Repo** says where the code goes. Items in `netro-runtime` help Netro Assistant too, and have a number starting with R in [its queue](https://github.com/ya-spark/netro-runtime/blob/main/QUEUE.md). "Both" means `netro-code` and the repo named in the item.
- **Numbers** start with C, so they never mix with the queue in `netro-platform`. They never change, so a new item gets the next free number.
- **Status** is one of: Queued, In progress, In review, Done.

## 1. First version

A developer asks for a change in their repo from the terminal, reviews it, runs the tests, undoes it or commits it.

| Item                                                                      | What it adds                                                                                                                                                                               | Repo          | Needs              | Status |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- | ------------------ | ------ |
| [C01 Project skeleton](docs/specs/C01-project-skeleton.md)                | The `netro` command with `code` as its first part, which starts the shared runtime and answers a question. Until the runtime is on npm, keep built copies in `vendor/`, as `netrobot` does | netro-code    | R09                | Queued |
| [C02 Coding test set](docs/specs/C02-coding-test-set.md)                  | Small coding tasks with a known right result, run with any model                                                                                                                           | netro-code    | C01                | Queued |
| C03 Files and commands                                                    | Tools to read, search and change files and run commands. R10, and item 022 in `netro-platform`                                                                                             | netro-runtime | R07                | Done   |
| C04 Long tasks                                                            | Shortens what was read while a job runs, and asks Claude to cache what repeats. R11                                                                                                        | netro-runtime | R07                | Done   |
| [C05 Projects](docs/specs/C05-projects.md)                                | Trusting a folder, rules from `AGENTS.md`, and memory and chats for each project. Memory is R14 in `netro-runtime`, which is done                                                          | both          | C01, R14           | Queued |
| [C06 Terminal screen](docs/specs/C06-terminal-screen.md)                  | Chat, live steps, approvals and stop, in the terminal                                                                                                                                      | netro-code    | C01                | Queued |
| [C07 Finding code](docs/specs/C07-finding-code.md)                        | Text and file name search that leaves out ignored and secret files                                                                                                                         | netro-code    | C03, C05, R12      | Queued |
| [C08 Changes, review and undo](docs/specs/C08-changes-review-and-undo.md) | Diffs to accept or reject in part, and undo to any step                                                                                                                                    | netro-code    | C03, C05, C06      | Queued |
| [C09 Plan and Ask modes](docs/specs/C09-plan-and-ask-modes.md)            | Modes that the runtime enforces, with rules for each project                                                                                                                               | netro-code    | C03, C05, C06, R13 | Queued |
| [C10 Branches and commits](docs/specs/C10-branches-and-commits.md)        | Git status, branches and commits, only when asked                                                                                                                                          | netro-code    | C08, C09           | Queued |
| [C11 Install and first run](docs/specs/C11-install-and-first-run.md)      | One command to install, and a short setup for an AI model                                                                                                                                  | netro-code    | C06                | Queued |

## 2. Everyday use

Developers can leave it to work on its own, use it on larger projects, and open pull requests.

| Item               | What it adds                                                             | Repo       | Needs              | Status |
| ------------------ | ------------------------------------------------------------------------ | ---------- | ------------------ | ------ |
| C12 Sandbox        | Commands can write only to the project and reach only allowed sites      | netro-code | C03, C05           | Queued |
| C13 Auto mode      | Works on its own, with limits on steps and cost, and a review at the end | netro-code | C04, C08, C09, C12 | Queued |
| C14 Code index     | Functions and classes, and where they are                                | netro-code | C02, C07           | Queued |
| C15 Pull requests  | Push and open a pull request on GitHub, through Netro Gateway            | netro-code | C10                | Queued |
| C16 Use in scripts | Give it a task and get the result, without the terminal screen           | netro-code | C09                | Queued |

## 3. Editors

The same Netro Code, inside an editor.

| Item                              | What it adds                                                                                                                    | Repo       | Needs    | Status |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------- | ------ |
| C17 Connection for other programs | Lets editors and NetroBot start Netro Code and talk to it, over the Agent Client Protocol. Tested in Zed and a JetBrains editor | netro-code | C08, C09 | Queued |
| C18 VS Code extension             | Chat, approvals and reviewing changes in VS Code                                                                                | netro-code | C17      | Queued |

## 4. With the rest of Netro

| Item                          | What it adds                                                                                 | Repo     | Needs    | Status |
| ----------------------------- | -------------------------------------------------------------------------------------------- | -------- | -------- | ------ |
| C19 Shared data               | NetroBot and Netro Code use the same keys, projects and gateway safely. With `netro-runtime` | both     | C05      | Queued |
| C20 Work from Netro Assistant | NetroBot calls Netro Code with a task, shows its approvals and brings back the result        | netrobot | C13, C17 | Queued |
| C21 Code section in the app   | Projects, chats and reviewing changes in the Netro app. With `netrobot`                      | both     | C08, C19 | Queued |

## Later

Helper agents that work on parts of a task at once, several tasks at once in separate copies of the repo, search by meaning if the test set shows it helps, reviewing pull requests, GitLab and Bitbucket, and Netroflow as another agent framework.
