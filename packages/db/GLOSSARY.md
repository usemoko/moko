# DB

The package that owns the database schema, migrations, and client.

## Language

**Driver seam**:
The boundary that lets one schema and one client interface be served by either the production database binding or a local database file, chosen at construction time.
_Avoid_: dual driver, database abstraction, adapter

**Roadmap**:
A curated, system-authored learning graph on one subject (e.g. "System Design"), made of Topics. Users consume roadmaps; they never author them.
_Avoid_: course, curriculum, learning path

**Topic**:
A single node in a Roadmap's tree, with at most one parent Topic; a sub-topic is just a Topic with a parent. May carry markdown content and Resources.
_Avoid_: step, lesson, node, sub-topic (as a distinct concept)

**Resource**:
A reference link (article, video, docs, …) attached to a Topic.
_Avoid_: reference, link, material

**Enrollment**:
A user's relationship to a Roadmap they have explicitly chosen to start; carries resume state such as the last visited Topic. Browsing a Roadmap alone is not Enrollment.
_Avoid_: subscription, registration, membership

**Progress**:
A user's status on one Topic within a Roadmap (not started, in progress, completed).
_Avoid_: completion, tracking, checkmark

**Unlock rule**:
A per-Topic rule deciding when the Topic becomes workable (progress can be set): always, or only once the previous sibling Topic is completed. A Topic with no previous sibling is always unlocked. Viewing a locked Topic's content is still allowed.
_Avoid_: gate, prerequisite, access rule

**Completion rule**:
A per-Topic rule deciding when the Topic may be marked completed: directly, once all its sub-topics are completed, or once a configured number of them are.
_Avoid_: pass criteria, done condition

**Locked**:
The state of a Topic whose Unlock rule is not yet satisfied; Progress writes on it are rejected by the server.
_Avoid_: blocked, unavailable, disabled
