# C15. Pull requests

Netro Code pushes your branch and opens a pull request on GitHub, when you ask for it.

- **Step:** 2. Everyday use
- **Repo:** `netro-code`
- **Needs:** C10, and G07 in `netro-gateway`

## What it does

- You see the branch, the commits, the title and the text first, and which changes are not in a commit. Your yes is for exactly that. It is asked every time, in Auto mode too.
- It pushes with your own git and never with force. If someone else pushed to the branch, it stops and says so.
- If the branch has an open pull request already, it only pushes the new commits.
- For a fork, the pull request goes to the `upstream` remote.
- It reads issues, comments, reviews and checks, with the log of a check that failed, so you can say "fix #12" or "see why the check fails".
- What others wrote on GitHub is read by a model without tools first. The assistant only gets its report, so hidden instructions reach nothing that can act.
- `/github` takes a token for GitHub. It is tried, kept encrypted for all your projects, and no AI model gets to see it. A token in `GH_TOKEN` or `GITHUB_TOKEN` is used too.

## Done when

- [x] Nothing is pushed without a yes, and only the commits that were shown.
- [x] A push never takes away commits of someone else.
- [x] What is missing, such as a token or a commit, is said before you are asked.
- [x] A project that is not on GitHub gets none of these tools.
- [ ] It works with the real GitHub.

## How it is built

- `src/code/github.ts` has two tools, `open_pull_request` and `read_github`. They use GitHub's own MCP server through `@netro-gateway/core`. A model chooses badly from a long list, so the many tools of that server are not offered one by one.
- The pull request on GitHub has no mark that Netro Code opened it.
- The tests use a pretend GitHub that takes the same tools. The real one needs a token.

## Not in this item

Merging, writing comments, reviewing the pull requests of others, GitHub Enterprise, GitLab and Bitbucket.
