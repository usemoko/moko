# Unlock and completion rules as per-topic columns, not a prerequisite graph

Roadmap topics gate each other (a topic may unlock only after its previous sibling is completed; a topic may complete only after all — or a fixed number of — its sub-topics are completed). We model this as two enum columns on `topic` (`unlock_rule`, `completion_rule` plus `completion_rule_count`) evaluated over the topic tree at read/write time, not as a prerequisite-edges table and not as a stored expression.

## Reason

Every rule we need expresses itself against relatives a tree already gives us for free: siblings (via `parent_id` + `sort_order`) and children (via `parent_id`). A rule-column pair keeps `setTopicProgress` a constant-shape check, and `getRoadmapProgress` computes every topic's Locked flag against a single pre-grouped sibling/child map built once per request.

## Considered Options

- **Prerequisite-edges table (DAG)**: rejected. It would permit arbitrary cross-branch dependencies we have no use for, force cycle detection, and turn every lock check into a graph walk — real complexity to buy flexibility nobody asked for.
- **Free-form rule expressions (stored DSL)**: rejected. Unbounded authoring power for a problem with, today, five concrete rule shapes; validating and evaluating expressions server-side is a project of its own.
- **Rule columns (chosen)**: two columns with closed vocabularies (`'always' | 'previous_sibling'`, `'self' | 'children_all' | 'children_count'`). Adding a rule shape later means a new enum value plus one branch in the evaluator, not a schema migration.

## Consequences

Rules can only ever reference siblings and children; a future requirement like "topic X in section A unlocks topic Y in section B" does not fit this model and would force the DAG design we rejected. A `previous_sibling` rule whose previous sibling is a section treats the section as satisfied iff all its descendant real topics are completed. Locked state is derived, never stored, so rule changes apply retroactively to existing progress with no data migration — and a topic whose previous sibling is un-completed re-locks, which (per spec) also blocks un-marking its now-stale progress row.
