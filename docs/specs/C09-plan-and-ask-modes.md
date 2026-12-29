# C09. Plan and Ask modes

You choose how much Netro Code may do.

- **Step:** 1. First version
- **Repo:** `netro-code`
- **Needs:** C03 (R10), C05, C06, and R13

## What it does

- **Ask** is the starting mode. It asks before each change and each command.
- **Plan** only reads and searches, then gives you a plan. When you approve it, the work starts in Ask mode.
- You can switch at any time, and the change applies from the next action.
- "Allow always" for a command saves a rule for that exact command in that project. You can see and delete the rules.
- Pushing, forced or not, and changes outside the project are never covered by a mode, only by your yes or a rule. A forced push asks every time.
- The runtime enforces the mode, so an AI model that ignores its instructions still cannot act.

## Done when

- [ ] In Plan mode, a model told to change a file cannot, and neither can a command.
- [ ] A rule for `npm test` does not allow `npm test && something-else`.
- [ ] A rule in one project does not apply in another.
- [ ] Text in a file that tells the assistant to switch modes changes nothing.

## Not in this item

Auto mode is C13, and needs the sandbox in C12.
