# C20. Work from Netro Assistant

An agent in NetroBot can give Netro Code a coding task, and bring back what came of it.

- **Step:** 4. With the rest of Netro
- **Repo:** `netrobot`, in the plugin `plugins/tools/netro-code`
- **Needs:** C13, C17

## What it does

- Someone adds **Netro Code** to a gateway in NetroBot. The agents with that gateway can then give it a task in a project folder.
- NetroBot starts the installed Netro Code and talks to it with the Agent Client Protocol (C17).
- What Netro Code wants to change or run is shown to the person in NetroBot, who allows it or not. NetroBot never answers by itself.
- The agent gets back what Netro Code said and which files changed.

## Decided while building

- Netro Code stays a program of its own. NetroBot has only the plugin that calls it, so none of Netro Code's own code is in `netrobot`.
- Netro Code uses the AI model that was chosen in its own setup, not that of the agent.
