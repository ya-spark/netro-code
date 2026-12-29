# C01. Project skeleton

The `netro code` command starts the shared runtime and answers a question.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** R08 in the [runtime queue](https://github.com/ya-spark/netro-runtime/blob/main/QUEUE.md)

## What it does

- `netro` finds the part that was asked for, and starts it. `code` is the only one for now. `netro` alone lists what there is.
- `netro code "a question"` starts the runtime with LangGraph, asks the AI model and prints the answer as it comes.
- The runtime comes from npm packages at an exact version.
- Tests, type checks and lint run on every pull request, on Linux, Mac and Windows.
- The repo has a proprietary licence notice.

## Done when

- [x] `netro code "what is 2 + 2?"` prints an answer on Linux and Windows.
- [ ] The same on a Mac. This is checked before the first release.
- [x] It works with NetroBot not installed.
- [x] `netro something-else` says plainly that there is no such part, and lists the ones there are.
- [x] No web server is started.

## Not in this item

The conversation screen is in C06, and choosing a model for the first time in C11. Until then, the key comes from a setting.
