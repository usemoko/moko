# Return offers are derived from Sticking points and only the learner starts them

The Focus recap offers to return to a Concept tag when the tag is still a Sticking point (ADR 0009 thresholds: at least 2 of its latest 3 in-scope attempts partial or not yet) and the latest practice problem in scope does not carry that tag, so the learner has moved on. At most two offers show. Each offer cites the attempts behind it.

- **Derived on read, not stored** (ADR 0005). Offers come from Scope state each time the recap is read. When later attempts on the tag stop meeting the threshold, or a Correction changes an outcome, the offer disappears.
- **No clock.** "Moved on" is measured by later practice, not elapsed time, so there is nothing that could be read as a due date or interval.
- **Learner-started.** Taking an offer sends a request in the learner's own words for a fresh problem on the tag. Nothing is queued or scheduled, and ignoring an offer has no effect.
- **Consistent with the constitution's hard rule** against claiming review schedules or mastery: the copy names the tag and that it was a sticking point in recent attempts, never a level, score or date.

Rejected:

- **A time gap (e.g. 24 hours)** would align with spacing research but turns the offer into an implied interval.
- **Storing offers or dismissals** adds state that can drift from the attempts.
