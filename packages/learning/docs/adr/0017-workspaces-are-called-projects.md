# Workspaces are called Projects

The sidebar grouped a learner's goal-scoped spaces under "Workspaces", with a "New Workspace" action, while every other surface (Home, dialogs, the glossary, ADRs 0015 and 0016) called the same thing a **Project**. We renamed the UI to "Projects" and "New Project", and **Project** is the only name for the concept.

## Considered options

- **Keep "Workspace" as the sidebar label.** It reads as a container for files or tools, which suggests something closer to a **Project folder** than a learning goal.
- **Rename Projects to Workspaces everywhere.** That would mean changing the glossary, the data model and the agent prompts for a word that describes the concept less well.
- **Call it Project everywhere (chosen).**

## Consequences

- "Workspace" is listed under _Avoid_ for **Project** in `docs/learning/GLOSSARY.md`, as it already was for **Project folder**.
- In the GUI, the `useWorkspace` store (`gui/src/lib/workspace.tsx`) is the app's catalog of chats and Projects, not a Project, so it keeps its name. Other uses of "workspace" for pnpm and Cargo workspaces and Codex account workspaces are unrelated to this rename.
