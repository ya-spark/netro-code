# C10. Branches and commits

Netro Code can commit its work when you ask.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C08, C09

## What it does

- It can show what changed, make a branch and commit, using the git you already have, with your name and settings.
- It commits only when asked, and shows the files and the message first.
- On the main branch, it suggests a new one.
- It commits only the changes that belong to the task. Your own unfinished edits are left alone.
- If a check that runs before a commit fails, it shows why and does not skip it.

## Done when

- [x] With an unrelated edit in the project, only the task's changes are committed.
- [x] It never commits without being asked.
- [x] A commit check that fails is never skipped.
- [x] In a folder without git, it says so and everything else still works.

## How it is built

- `src/code/commit.ts` builds the commit from the steps that C08 keeps. It takes what each step changed, and puts just that on top of the last commit, so your own edits in the same file stay out. If both are in the same lines, the file is left out and it says so.
- It does this in a list of files of its own, so what you have staged stays staged. The commit itself is the normal `git commit`, with your name, settings and checks.
- `git_changes` and `git_commit` are the tools for it. A commit is asked about every time, with its files and message, and no "always" can be given. `git commit` as a command is refused, and the assistant is told to use the tool.
- On the main branch it has to give a new branch, unless you said that it should commit there. If a check fails, the new branch is taken away again.
- A file that you made and git does not have yet is left out, even if Netro Code changed it, because the rest of it is yours.
- Undoing a step that was committed leaves the commit as it is. The next commit takes the change back.

## Not in this item

Pushing and pull requests are C15.
