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

- [ ] With an unrelated edit in the project, only the task's changes are committed.
- [ ] It never commits without being asked.
- [ ] A commit check that fails is never skipped.
- [ ] In a folder without git, it says so and everything else still works.

## Not in this item

Pushing and pull requests are C15.
