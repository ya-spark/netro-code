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
- [x] Git does not run anything outside that a command wrote, and saved keys cannot be read. `src/code/escape.test.ts` tries each way that is known.
- [ ] It works on a Mac. **Not checked:** nobody has run it there, by hand or in a test. C12 counts as done for Linux only.

## How it is built

- `src/code/sandbox.ts` uses [Sandbox Runtime](https://github.com/anthropic-experimental/sandbox-runtime) 0.0.84. Nothing else knows about it, so it can be replaced.
- The runtime asks for it through `product.sandbox`, and adds `outside` to the command tool. It is in the approval too.
- On Linux it needs `bubblewrap` and `socat`. Ubuntu 24.04 and later do not let programs make a sandbox, and 26.04 has a rule for `bubblewrap` too. Netro Code then shows the commands that allow it. It tries one command at the start to see whether it works. A Mac should need nothing.
- On Windows there is none. Sandbox Runtime has one, but it is an early version that needs an administrator to install it.
- Git runs programs that its settings name, and it would run them later, outside. So a command can read these but not change them: all of `.git`, files with settings in the project (`include.path`), the folder with the checks (`core.hooksPath`), and the `.git` of repos that were in the project at the start. `git add` and `git init` have to be asked for outside. In Auto mode, a change to these files with the other tools is asked about too.
- When Netro Code itself uses git, it leaves out the programs that a project names, such as filters, except Git LFS and git-crypt. A file with such a filter is left out of a commit, and the person is told. Checks run only at a commit or a push. The person says yes to each, and sees which checks run and which of them are not as in the last commit.
- Those checks run outside the sandbox and can start other files of the project, such as `npm test`. So a yes to a commit is also a yes to run the project as it is now.
- A repo that a command makes in a folder of the project is left to it. Netro Code runs nothing from it, but git in your own terminal would.
- The places with keys are a list, in `src/code/sandbox.ts`. A key that is kept somewhere else, or in a file such as `.bashrc` or `.gitconfig`, can be read.
- Files in the project that hold passwords, such as `.env`, can be read by a command, because tests often need them. That is why `github.com` is not among the usual sites.
- `/sites` shows and changes the sites of a project.

## Not in this item

Working without asking is C13.
