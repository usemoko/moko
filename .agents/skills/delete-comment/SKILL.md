---
name: delete-comment
description: Audit and remove prose comments from all source or one path, preserving decisions and filing implementation debt.
disable-model-invocation: true
argument-hint: '[path]'
---

# Delete comment

1. **Inventory.** Default to the repository's tracked first-party source and configuration; narrow to the given path if supplied. Use parsed comments, not delimiter matching: for JS/TS, `parseSync(path, source).comments` from `vite-plus` returns source offsets. For other languages, verify candidates in context. Record each comment's path and span. Leave generated files and installed skill vendors to their source owners.
2. **Classify.** Read nearby code and tests before judging a claim. Tag each comment once:
   - **Tautology:** repeats code, names, or tests. Delete it.
   - **Stale:** describes a removed behavior or no longer matches the implementation. Delete it.
   - **Excuse:** rationalizes a concrete implementation problem. Verify the problem; file or link one issue per root cause with the affected code and acceptance criteria, then delete the prose. Follow `docs/agents/issue-tracker.md`.
   - **Decision Record:** preserves a non-obvious constraint or tradeoff. Amend the owning ADR or create a numbered ADR in the relevant context; record the decision and why, then delete the prose. Follow `docs/agents/domain.md`.
   - **Functional or provenance:** preserve directives, required attribution, and tool-consumed metadata. Record why each is exempt. If a directive carries useful rationale, keep the directive and move the rationale only if the tool accepts that change.
3. **Ratchet.** Run `pnpm lint:comments --prune` to remove allowances for deleted JS/TS comments. Review the baseline diff: an existing comment can disappear, but must not be replaced by a new allowance just to make the check pass. Keep each deferred comment's disposition visible in the report.
4. **Verify and report.** Run the narrow checks for the affected code and `pnpm lint:comments`. Report the per-comment dispositions, issue and ADR links, and physical comment-only lines removed or still removable. Inline comments occupy zero removable lines when their line contains code; count source savings separately from ADR and lint additions.
