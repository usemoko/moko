# Repo mode is read-only and its steps are Practice problems

A Project can have one attached Project folder. In Repo mode the tutor gets three tools — list files, read a file, search — scoped to that folder, and no tool that writes files or runs code. It plans the work and poses each step as an ordinary Practice problem whose Prepared solution describes the finished step in this repo. The learner writes the code, then submits; the attempt is Independent or Assisted from the hints taken, exactly as for any other problem.

- **Authorship, not just actions, is enforced.** With no write or exec tool the tutor cannot type the learner's code even if prompted to. Guidance in the prompt only asks it not to paste full solutions; the tool set is what guarantees it.
- **Steps reuse Practice problems.** Hint offers, solution-seen, reveal, feedback, Scope state, Concept tags and Independence all work unchanged. No new attempt kind or classification.
- **Grounding confirmation covers repo code.** File contents go to the provider like Project source excerpts, so a Project with a folder treats every turn as grounded: it needs an Eligible provider account and the existing confirmation for that account. General help gets no repo tools.
- **Access is bounded on the sidecar.** Paths resolve against the folder's real path, and both the lexical and the symlink-resolved target must stay inside it. Version-control and dependency folders, `.env` files and binaries are not listed or read. Reads, listings and search hits are capped, and the tutor gets at most eight read-only tool rounds per turn.
- **The folder path is stored per Project, not as a Project source.** It is a live view of files that change while the learner works, not an imported snapshot with passages, so it does not fit ADR 0002's source identity.

Rejected:

- **Letting the tutor write files behind a confirmation** recreates the "agent does it all" failure the mode exists to avoid.
- **Importing the folder as Project source passages** would go stale as soon as the learner edits a file and would need a re-import per step.
- **A separate consent for repo code** duplicates Grounding confirmation for the same data flow to the same account.
