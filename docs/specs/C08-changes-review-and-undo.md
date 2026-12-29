# C08. Changes, review and undo

You see every change, keep what you want, and can go back.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C03 (R10), C05, C06

## What it does

- A change is shown as a diff before it is written. You accept or reject a whole file or one part, or say what to do differently.
- The assistant is told what was rejected, so that it does not carry on as if it was there.
- A change that does not fit the file as it is now is refused, and the assistant reads the file again.
- Before each step that changes something, a copy of the project's files is saved in Netro Code's own data, not in your git history.
- You can undo the last step, or go back to any earlier one. This also covers files changed by a command.
- If you edited a file yourself since then, undo shows this and asks first.
- It says what undo does not cover: files that git ignores, and anything outside the project.
- Old copies are deleted after a time, so they do not fill the disk.

## Done when

- [ ] Accepting one part of a change and rejecting another leaves the file exactly as chosen.
- [ ] After undo, every file git tracks and every new file is as it was before the step, including after a command changed them.
- [ ] Undo never overwrites a user's own edit without asking.
- [ ] `git log` and `git stash list` are the same before and after.
- [ ] Line endings and file permissions are kept, also on Windows.

## Not in this item

Reviewing in VS Code is C18.
