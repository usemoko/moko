# Teaching test helpers

Shared helpers for adaptive-teaching tests (spec #134). Everything here drives the sidecar through
the HTTP seam with a mocked provider (`mockAnthropicApi` in `../chat/helpers.ts`).

- `helpers.ts`: harness (`teachingHarness`), scripted provider replies (`toolUseReply`, `oneTool`),
  turn driving (`postTurn`, `practiceProblemId`, `chatMessages`) and prompt capture
  (`systemBlocks`, `teachingPrompt`).
- `gates.ts`: the L0 CI gates. Their tests live in `../teaching-gates.test.ts`.
- `adaptation.ts`: Tier A replays (`Replay` scripts practice attempts with tags, outcomes, help
  kind and hints, plus Corrections, and collects `adaptation` frames; `undoAdaptation`). Their
  tests live in `../teaching-adaptation.test.ts`.
- `generation.ts`: Teaching policy generation (#141). `generationProvider` routes requests that
  offer the `propose_teaching_policy` tool to a scripted proposal and queues teaching turns
  separately; `reuseScope`, `grantReuse`, `editGoal` and `textTurn` drive the triggers;
  `settledPolicy` waits for the background call to land in the policy view. Tests live in
  `../policy-generation.test.ts`.

Generation runs in the background on its own provider call. A test that counts or indexes provider
requests in a scenario that can trigger generation (Reused-attempt consent, a goal edit, a first
turn with a Stated or Observed profile entry) must leave generation requests out, using
`isGeneration(request)`.

## L0 gates

| Gate                                              | Helper                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------- |
| Exactly one provider call per ordinary turn       | `expectOneProviderCallPerTurn(api, turn)`                            |
| At most one generation call per scope per trigger | `expectAtMostOneGenerationCallPerScope(requests, scopeOf)`           |
| No generation call (nothing citable, paused)      | `expectNoGenerationCall(requests, scopeOf)`                          |
| 1,500-token budget for adaptive context           | `adaptiveContextAtCap(mode)` against `ADAPTIVE_CONTEXT_TOKEN_BUDGET` |
| No Prepared-solution text in outbound requests    | `expectNoPreparedSolution(requests, solutions)`                      |

`requestsDuring(api, run)` returns the provider requests made while `run` executes; use it to slice
one turn or one trigger out of `api.messages`.

## Extending the gates

### Registering a budgeted section

The budget covers the policy, profile and scope-state sections together (all three are
registered), measured on the `sections` that `buildTeachingPrompt` returns. To add a section:

1. Give it its own `PromptSectionId` in `packages/learning/src/teaching.ts` (for example
   `'scope-state'` or `'profile'`) and push it into `sections` under that id.
2. Append an entry to `BUDGETED_SECTIONS` in `gates.ts`:

   ```ts
   {
     id: 'scope-state',
     atCap: (mode) => ({ scopeState: /* input that fills the section to its hard cap */ }),
   }
   ```

   `atCap` returns the `TeachingPromptInput` fields that render the section at its worst case:
   every entry at its longest allowed text and the list at its count cap, so the section's own
   truncation is what stops it. All registered `atCap` inputs are merged into one prompt per turn
   mode and the budgeted sections are summed.

The gate test fails if a registered section never renders in any turn mode, so an `atCap` that
leaves the section empty can't pass silently.

Tokens are estimated as `ceil(characters / 4)` (`estimateTokens`), the usual rule of thumb for
English prose. The at-cap inputs are worst cases (every entry at its longest, every list at its
count cap), so real prompts sit well below the measured figure.

The profile `atCap` also includes Stated entries over the Stated cap. Those keep rendering until
the learner prunes them, and the profile section's own character cap drops the oldest of them
first, so the 12 most recent Stated and 8 Observed entries always fit.

### The generation gate (#141)

The gate runs against live triggers in `../teaching-gates.test.ts` and `../policy-generation.test.ts`.
`scopeByTitle({ title: key })` builds the `scopeOf(request)` that maps a generation request to its
scope by the Project title it carries and returns `null` for teaching turns. For each trigger
(consent, goal edit, new Reused attempts, first turn with a profile), slice its requests with
`requestsDuring` and call `expectAtMostOneGenerationCallPerScope`. For triggers that must not
generate (nothing citable, profile paused, later turns), call `expectNoGenerationCall`.

### Prepared-solution replays

Script the replay with `mockAnthropicApi`, open problems with `propose_practice_problem`, and pass
every request made while those problems are unfinished to `expectNoPreparedSolution`. Feedback
turns and turns after reveal or submit legitimately carry the solution, so leave them out of the
slice.
