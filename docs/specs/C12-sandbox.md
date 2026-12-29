# C12. Sandbox

Commands that Netro Code runs can change only your project, and reach only allowed sites.

- **Step:** 2. Everyday use
- **Repo:** `netro-code`, with a small part in `netro-runtime`
- **Needs:** C03, C05

## What it does

- Every command runs in a sandbox. It can change files in the project and in a temporary folder, and nowhere else.
- It can get libraries from the usual places, such as npm and PyPI. You can allow more sites for a project.
- It cannot read your saved keys and passwords, such as `.ssh`, or the data of Netro Code.
- Some commands cannot work inside, such as `git push`. The assistant can ask to run one outside. You see that, and say yes or no to it on its own.
- Where the sandbox does not work, it says why and what to do. Commands still run there, but you are asked about each one.

## Done when

- [x] A command that writes outside the project fails, and the assistant is told why.
- [x] A command cannot reach a site that is not allowed, or a server on your own computer.
- [x] "Always" for a command in the sandbox does not allow it outside.
- [x] What a command changes can still be undone.
- [ ] It works on a Mac.

## How it is built

- `src/code/sandbox.ts` uses [Sandbox Runtime](https://github.com/anthropic-experimental/sandbox-runtime) 0.0.84. Nothing else knows about it, so it can be replaced.
- The runtime asks for it through `product.sandbox`, and adds `outside` to the command tool. It is in the approval too.
- On Linux it needs `bubblewrap` and `socat`. Ubuntu 24.04 and later do not let programs make a sandbox, and 26.04 has a rule for `bubblewrap` too. Netro Code then shows the commands that allow it. It tries one command at the start to see whether it works. A Mac needs nothing, but nobody has tried it there yet.
- On Windows there is none. Sandbox Runtime has one, but it is an early version that needs an administrator to install it.
- Git's hooks and settings cannot be changed inside, because git would run them later, outside.
- Files in the project that hold passwords, such as `.env`, can be read by a command, because tests often need them. That is why `github.com` is not among the usual sites.
- `/sites` shows and changes the sites of a project.

## Not in this item

Working without asking is C13.
