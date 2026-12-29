# Netro Code plan

Last updated: 29 December 2026. Nothing is built yet.

## Agreed

- It works on its own or in VS Code, with its own space: projects, codebase search, reviewable changes, a terminal, git, modes and safety limits.
- The command line tool comes first. The VS Code extension and a Code section in the Netro app are built on it.
- It uses the same runtime, AI models and Netro Gateway as Netro Assistant and Netro Agents.
- Netro Code works independently, and can also be called by the VS Code extension or by NetroBot. After the command line tool, the VS Code extension comes first, then NetroBot.
- The command is `netro code`. `netro` is one command for all of Netro, so other parts can be added to it later.
- The agent framework is the user's choice, starting with LangGraph. Netroflow comes later, and nothing depends on it.
- The runtime has a repo of its own, [`netro-runtime`](https://github.com/ya-spark/netro-runtime). Netro Assistant, Netro Agents and Netro Code share it. `netrobot` already uses it as packages.
- Netro Code is private and proprietary. Code that only coding needs stays in this repo, and never goes into `netrobot`, which is public.
- The runtime's changes for coding are done, so building can start.
- It starts in Ask mode, which asks before each change and command.
- It works on Windows from the start. In Auto mode there, it still asks before commands that no rule allows, until the Windows sandbox is reliable.
- `netrobot` has priority 1 and `netro-code` priority 2. `netro-gateway` grows alongside both.

The rest of this page is how we suggest doing it. Each part is confirmed when its item is built.

## How it fits together

```mermaid
flowchart TD
    cli["Command line tool"] --> code
    editor["VS Code and other editors"] --> code
    app["Code section in the Netro app, later"] --> code
    code["Netro Code: projects, search, changes and undo, commands, git, modes"] --> runtime
    runtime["netro-runtime: agent framework, AI models, memory, permissions, costs"] --> gateway["Netro Gateway: GitHub and other services, over MCP"]
```

Netro Code is a program of its own, made of plugins on the shared runtime. A person can use it in the terminal, and another program can start it and talk to it. The VS Code extension and NetroBot both call it through the same connection, described in [Editors and the app](#8-editors-and-the-app), so neither needs its own copy of Netro Code.

## What it gets from the runtime

The [runtime plan](https://github.com/ya-spark/netro-runtime/blob/main/docs/PLAN.md) says how the runtime came out of `netrobot`. It starts by itself, without NetroBot.

| Part                                                       | Use it as it is?                                                                             |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| AI models: Claude, OpenAI, Gemini, Ollama                  | Yes                                                                                          |
| Agent frameworks: LangGraph, Strands                       | Yes                                                                                          |
| Permission gate, rules and approvals                       | Yes. It already has "change" and "run" as kinds of action, and allow or deny, once or always |
| Encrypted keys, activity log, chats, costs and monthly cap | Yes                                                                                          |
| Skills, and MCP tools through gateways                     | Yes                                                                                          |
| Memory                                                     | Yes. A project has a memory of its own                                                       |
| Plugin SDK and its test kits                               | Yes                                                                                          |
| Web app                                                    | Not part of the runtime. It stays in `netrobot`, and the Code section uses it later          |

**What the runtime added for coding.** Netro Assistant uses these too:

1. **[Long tasks](https://github.com/ya-spark/netro-runtime/blob/main/docs/LONG-TASKS.md).** When a job has read a lot, its steps are put in short, and it goes on from there.
2. **[Prompt caching](https://github.com/ya-spark/netro-runtime/blob/main/docs/LONG-TASKS.md#what-repeats-costs-less).** Claude keeps what is sent again and again, which costs much less.
3. **[Files, commands and exact text](https://github.com/ya-spark/netro-runtime/blob/main/docs/FOLDERS.md).** An agent works in the folders a person chose. In a trusted one it reads files word for word. Netro Code adds what only coding needs.
4. **[Limits and projects](https://github.com/ya-spark/netro-runtime/blob/main/docs/PRODUCT.md).** A mode such as Plan is a limit that no rule can loosen. A project has its own chats and memory.

**How the code is shared.** The runtime is made into npm packages, and `netro-code` uses them at an exact version. Until they are published, it keeps built copies, as `netrobot` does. It does not include `netrobot`. The runtime never mentions Netro Code.

**The `netro` command.** It only finds the part that was asked for, such as `code`, and starts it. Netro Code brings it first, because nothing else uses it yet. The `netrobot` command stays as it is for now.

## Decisions by area

### 1. Projects

- A project is a folder, usually a git repo. Running `netro code` in it opens it.
- Rules come from `AGENTS.md` in the repo, a file many coding tools already read. A team shares it through git.
- Memory, chats and permissions stay on the user's computer, in the folder `.netro-code` in their home folder. Nothing private is written into the repo.
- A new folder has to be trusted before anything in it is used. A repo's own files can make Netro Code stricter, but can never allow more. Otherwise a harmful repo could give itself permission.
- Netro Code keeps its data apart from Netro Assistant's at first, because two programs that run jobs from one database would both pick up the same job. If Netro Assistant is installed, setup offers to copy its AI keys. When NetroBot calls Netro Code, it passes on the task and gets back the steps, questions and result, so the two databases can stay apart. Showing every project in the Code section needs more, which is item C19.

### 2. Finding code

- First, fast text search with ripgrep, and search by file name. Claude Code, Codex CLI and OpenCode [work this way](https://www.vincentschmalbach.com/semantic-code-search-vs-grep-how-coding-agents-find-relevant-code-and-when-codebase-indexing-helps/), without a search index by meaning.
- Next, a local index of the functions and classes in the project and where they are, made with Tree-sitter. It helps a model find its way with fewer steps, which matters most for local models.
- Search by meaning only if our own tests show that it helps. It needs another AI model, and the index goes out of date as code changes.
- Files that git ignores, and files that usually hold passwords such as `.env`, are left out unless the user asks for them.

### 3. Changes, review and undo

- In Ask mode, a change is shown as a diff and written to the file only after a yes. In Auto mode it is written at once, because the tests need it, and reviewed at the end.
- The user accepts or rejects each file or each part of it. A rejected part is put back, and the assistant is told.
- Before each step that changes something, Netro Code saves a copy of the project's files in its own data folder, not in the user's git history. Undo goes back to any of these, and also covers files changed by a command.
- Undo cannot cover files that git ignores, or effects outside the project, such as a changed database. It says so.
- If the user edited a file in the meantime, undo never overwrites that without asking.

### 4. Commands

- It runs commands and tests in the project, shows the output live, and can keep one running, such as a development server.
- Long output is shortened for the AI model, and the user can still open all of it.
- "Always" saves a rule for that exact command in that project.

### 5. Git

- It works on branches and commits with the user's own git. It never commits unless asked, and suggests a branch when on the main one.
- Pushing always follows the permission rules. A forced push asks every time.
- Pull requests go through Netro Gateway, with GitHub first. Until `netro-gateway` has code, the one in the runtime does this.

### 6. Modes and safety

|                                   | Plan | Ask                           | Auto                                           |
| --------------------------------- | ---- | ----------------------------- | ---------------------------------------------- |
| Read and search                   | Yes  | Yes                           | Yes                                            |
| Change files in the project       | No   | Asks                          | Yes                                            |
| Run commands                      | No   | Asks, unless a rule allows it | Yes, in the sandbox                            |
| Reach the internet from a command | No   | Asks                          | Only allowed sites, such as package registries |
| Change files outside the project  | No   | Asks                          | Asks                                           |
| Push, or open a pull request      | No   | Asks, unless a rule allows it | Asks, unless a rule allows it                  |

- The runtime enforces the mode. It is not only an instruction to the AI model.
- Commands run in a sandbox that can write only to the project and reach only allowed sites. We start with [Sandbox Runtime](https://github.com/anthropic-experimental/sandbox-runtime), behind an interface of our own so it can be replaced. It is open source and works on Mac and Linux. It calls itself a beta, and its Windows support is alpha.
- **Where the sandbox does not work, Auto mode still changes files but asks before each command** that no rule allows. This will often be the case on Windows at first.
- Every task has a limit on steps and cost, and stops to ask when it reaches one.

### 7. AI models

- Any model that can use tools works. Setup suggests one for each provider.
- Small local models make more mistakes on code. Changes use a simple find-and-replace format, which is easier for them, and a change that does not fit the file is refused, not guessed.
- We keep a set of small coding tasks with a known right result, and run it with each suggested model. It decides what we recommend, and whether a change to Netro Code made it better.

### 8. Editors and the app

- The command line tool also speaks the [Agent Client Protocol](https://zed.dev/acp), an open standard for connecting coding agents to editors. Zed and JetBrains support it, so those editors come almost free.
- VS Code supports it [only through an extension](https://zed.dev/acp/editor/vscode), so we write our own. It adds the review screen, and uses the same protocol underneath.
- NetroBot calls Netro Code through the same protocol. The approvals Netro Code asks for are shown to the person in NetroBot. NetroBot never answers them itself.
- The Code section in the Netro app comes last, as it needs the projects of both programs joined.

## Tech stack

TypeScript on Node.js 24, the same as `netrobot`. Versions and licences were checked on 29 December 2026.

| Part                     | Technology                                          | Licence    |
| ------------------------ | --------------------------------------------------- | ---------- |
| Agent framework          | LangGraph 1.8 through its plugin in `netro-runtime` | MIT        |
| Terminal screen          | Ink 8                                               | MIT        |
| Text search              | ripgrep, through `@vscode/ripgrep`                  | MIT        |
| Function and class index | `web-tree-sitter`                                   | MIT        |
| Sandbox                  | `@anthropic-ai/sandbox-runtime` 0.0.84              | Apache 2.0 |
| Editors                  | `@agentclientprotocol/sdk` 2.16                     | Apache 2.0 |

LangGraph's own ready-made coding helper, `deepagents`, is not used. It brings its own file tools, which would go around our permission gate.

## Build order

| Step                      | What users can do at the end                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| 1. First version          | Ask for a change in their repo from the terminal, review it, run the tests, undo it and commit it |
| 2. Everyday use           | Leave it to work on its own, handle larger projects, and open pull requests                       |
| 3. Editors                | Do the same inside VS Code and other editors                                                      |
| 4. With the rest of Netro | Use it in the Netro app, and have Netro Assistant pass it work                                    |

The [queue](../QUEUE.md) splits these into items. The items of the first version have specs in [docs/specs](specs). The later ones get theirs when their step is next.

## Still open

None of these holds up the first version.

- **Is it free or paid?** Yaseen decides before launch. It needs a licence for its users either way, checked by a lawyer.
- **How much of the code can users see?** A program installed from npm contains its built JavaScript, which people can read. If that matters, it has to be packed another way. Decide in [C11](specs/C11-install-and-first-run.md).
- **Is the name free to use?** `netro` was free on npm on 29 December 2026. It has not been checked for trademarks.
