# Repo mode is read-only and its steps are Practice problems

A Project can have one attached Project folder. In Repo mode the tutor gets three tools — list files, read a file, search — scoped to that folder, and no tool that writes files or runs code. It plans the work and poses each step as an ordinary Practice problem whose Prepared solution describes the finished step in this repo. The learner writes the code, then submits; the attempt is Independent or Assisted from the hints taken, exactly as for any other problem.

- **Authorship, not just actions, is enforced.** With no write or exec tool the tutor cannot type the learner's code even if prompted to. Guidance in the prompt only asks it not to paste full solutions; the tool set is what guarantees it.
- **Steps reuse Practice problems.** Hint offers, solution-seen, reveal, feedback, Scope state, Concept tags and Independence all work unchanged. No new attempt kind or classification.
- **Grounding confirmation covers repo code.** File contents go to the provider like Project source excerpts, so a Project with a folder treats every turn as grounded: it needs an Eligible provider account and the existing confirmation for that account. General help gets no repo tools.
- **Access is bounded on the sidecar.** Paths resolve against the folder's real path, and both the lexical and the symlink-resolved target must stay inside it. Version-control and dependency folders, `.env` files and binaries are not listed or read. Reads, listings and search hits are capped, and the tutor gets at most eight read-only tool rounds per turn.
- **The folder path is stored per Project, not as a Project source.** It is a live view of files that change while the learner works, not an imported snapshot with passages, so it does not fit ADR 0002's source identity.

## With a set direction (2026-12, spec #210)

Once a folder Project has set a direction, Repo mode's steps come from the path, not from the tutor.

- **The Suggested next's steps are the repo work items.** The tutor poses the current path step as the Practice problem and does not plan its own step list. Build steps are in-repo Practice problems in named files (`repo.files`); Practice steps stay standalone drills; Read and Design steps stay chat launch points. In-repo attempts are ordinary Practice attempts and count as evidence as before.
- **Detailing reads the folder.** Writing a Milestone's steps gets the same three read-only tools within the same eight-round cap. A Build step's feasibility test becomes "one change that fits one sitting, in named files", and an in-repo Build step that names no files is rejected.
- **The planning chat may read the folder for context, but folder code is never evidence.** Nobody can tell from the code who wrote it. Diagnostic items stay standalone, with topics drawn from the repo.
- **Only manifest package names and versions reach the research pass.** Names and versions from `package.json`, `requirements.txt`, `pyproject.toml` and `Cargo.toml` help search target the learner's versions; no other file content, path or manifest field leaves for search.
- **Attaching and removing.** On the first turn after a folder is attached, the tutor may offer one change request moving the Suggested next's Build steps into the repo; the learner accepts it like any Path revision. Removing the folder keeps the steps' files but launches them as ordinary chat steps, so nothing points at a missing repo.
- A folder Project without a direction is unchanged.

Rejected:

- **Letting the tutor write files behind a confirmation** recreates the "agent does it all" failure the mode exists to avoid.
- **Importing the folder as Project source passages** would go stale as soon as the learner edits a file and would need a re-import per step.
- **A separate consent for repo code** duplicates Grounding confirmation for the same data flow to the same account.
