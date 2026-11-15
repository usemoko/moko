export const articles: Record<string, string> = {
  foundations: `
    <p class="lede">Start with the journey of a request, then explore how caching changes the work a system needs to do.</p>
    <h2>A small set of useful building blocks</h2>
    <p>This section connects three ideas: requests carry intent, caches reuse work, and content delivery networks move that work closer to a reader.</p>
    <p>Sections organize the roadmap. Your Progress belongs to individual Topics, not to this page.</p>`,
  'request-response': `
    <p class="lede">Every request is a small agreement: here is what I need, and here is how you can tell me what happened.</p>
    <h2>Follow one request</h2>
    <p>A client sends a method, a destination, headers, and sometimes a body. The server interprets the request and returns a status, headers, and a representation of the result.</p>
    <p>Transport success does not mean the application succeeded. A response can reach the client perfectly while reporting an authorization failure.</p>
    <h2>Make retries safe</h2>
    <p>A timeout leaves the client uncertain: did the operation fail, or did only the response disappear? Idempotent operations and request identifiers help make repeated attempts predictable.</p>`,
  caching: `
    <p class="lede">The fastest request is often the one your system does not have to repeat.</p>
    <p>A cache keeps a reusable copy of expensive-to-produce data. That might be a database result, a rendered page, or an image served close to the person requesting it.</p>
    <h2 id="cache-aside">Start with cache-aside</h2>
    <p>The application checks the cache first. On a miss, it reads from the source of truth, stores the result, and returns it. A hit skips that slower read.</p>
    <div class="article-callout"><span class="eyebrow">THE TRADE-OFF</span><p>You exchange some freshness and operational simplicity for lower latency and less work at the origin.</p></div>
    <pre tabindex="0" aria-label="Cache-aside example"><code>const cached = await cache.get(key)
if (cached !== null) return cached

const value = await database.read(key)
await cache.set(key, value, { ttl: 60 })
return value</code></pre>
    <h2>Fresh enough is a product decision</h2>
    <p>A time-to-live (TTL) bounds how long a value stays reusable without a refresh. A sixty-second TTL does not mean the data is always sixty seconds old; it means an unchanged cache entry expires after sixty seconds.</p>
    <p>A product description may tolerate a short stale window. A permission check may not. Choose a freshness guarantee for the specific data, rather than one TTL for the entire application.</p>
    <h2>What happens when the cache is empty?</h2>
    <p>After a restart, many clients may miss the same key at once. They can overwhelm the database even though the steady-state cache hit rate looks healthy. Coalescing requests and adding jitter to expiration can reduce that stampede.</p>
    <h2>Check your understanding</h2>
    <p>A price changes in the database while its old value is still cached. Which readers can see the old price, and what would you change if that delay were unacceptable?</p>`,
  cdn: `
    <p class="lede">Put reusable content closer to the people asking for it.</p>
    <h2>A cache with geography</h2>
    <p>A content delivery network (CDN) answers eligible requests at edge locations. On a cache miss, an edge fetches from an origin and may retain the response for later readers.</p>
    <p>This reduces round-trip distance and origin traffic. It does not make every response safe to share: personalized or private responses need explicit cache boundaries.</p>
    <h2>Versioned assets simplify invalidation</h2>
    <p>A filename containing a content hash can be cached for a long time. A changed file receives a new URL, while a short-lived HTML document points readers to the new asset.</p>`,
  storage: `
    <p class="lede">Choose storage by the questions your application needs to answer.</p>
    <h2>From a data model to an operational system</h2>
    <p>Compare relational and document models, then examine how replication changes availability and the freshness of reads.</p>
    <p>You can read ahead at any time. Completion controls follow the roadmap’s Unlock and Completion rules.</p>`,
  databases: `
    <p class="lede">“Which database is best?” becomes useful only after you ask, “Best for which access pattern?”</p>
    <h2>Start with the operations</h2>
    <p>Write down the reads, writes, integrity constraints, and expected growth. Then consider which data model makes those operations straightforward.</p>
    <p>A relational database can make joins and multi-record invariants explicit. A document database can align stored records with aggregate-shaped reads. Neither label alone decides scalability.</p>
    <h2>Compare both models</h2>
    <p>This Topic’s Completion rule requires both child Topics to be completed first. Reading this page or chatting does not satisfy that rule.</p>`,
  sql: `
    <p class="lede">Relations let you describe facts separately, then connect them when you query.</p>
    <h2>Constraints are part of the model</h2>
    <p>Primary keys identify rows; foreign keys express relationships. Constraints and transactions can protect application invariants even when several clients write concurrently.</p>
    <h2>Measure your query</h2>
    <p>An index can trade storage and write cost for faster lookups. Read a query plan and test against realistic data before treating an index as a universal improvement.</p>`,
  document: `
    <p class="lede">A document groups data that is often read and changed together.</p>
    <h2>Think about aggregate boundaries</h2>
    <p>Embedding related fields can make a common read simple. Repeating the same fact in many documents also creates an update-consistency problem.</p>
    <h2>Flexible does not mean unmodeled</h2>
    <p>Validation, migration, indexing, and transaction requirements still matter. Design around actual access patterns, not only around a convenient JSON shape.</p>`,
  replication: `
    <p class="lede">Several copies of data can improve availability, but they introduce a question: which copy is current?</p>
    <h2>Follow a write</h2>
    <p>A primary may acknowledge a write before a replica applies it. A client reading from that replica can briefly observe an older value.</p>
    <h2>Make the guarantee explicit</h2>
    <p>Synchronous replication can reduce this window at a latency and availability cost. Decide what readers need to observe, then choose a replication strategy that can provide that guarantee.</p>`,
}

export const resources: Record<string, { href: string; label: string }> = {
  'request-response': {
    href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Messages',
    label: 'MDN · HTTP messages',
  },
  caching: {
    href: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching',
    label: 'MDN · HTTP caching',
  },
  cdn: {
    href: 'https://developer.mozilla.org/en-US/docs/Glossary/CDN',
    label: 'MDN · Content delivery networks',
  },
  databases: {
    href: 'https://www.postgresql.org/docs/current/tutorial-concepts.html',
    label: 'PostgreSQL · Relational concepts',
  },
  sql: {
    href: 'https://www.postgresql.org/docs/current/tutorial.html',
    label: 'PostgreSQL · Tutorial',
  },
  document: {
    href: 'https://www.mongodb.com/docs/manual/data-modeling/',
    label: 'MongoDB · Data modeling',
  },
  replication: {
    href: 'https://www.postgresql.org/docs/current/warm-standby.html',
    label: 'PostgreSQL · Standby servers',
  },
}

export const extendedArticle = `
  <h2>Work through a concrete decision</h2>
  <p>Imagine a public catalog with frequent reads and occasional edits. Begin with one user action, follow its request through the system, and name the data that must stay correct.</p>
  <h3>1. State the observable guarantee</h3>
  <p>Describe what the reader sees after an edit succeeds. “Eventually consistent” is not a complete product requirement. Say whether the editor must see the new value immediately and whether other readers may see an older one.</p>
  <h3>2. Find the failure boundary</h3>
  <p>Now remove one dependency. A connection can fail before an operation begins, while it is executing, or after it commits but before the acknowledgment arrives. Those cases require different recovery behavior.</p>
  <h3>3. Separate measurement from intuition</h3>
  <p>Record request latency, error rate, and the amount of repeated work. Look at a distribution, not just the mean. A system with a good average can still feel unreliable when a small fraction of requests take much longer.</p>
  <h3>4. Consider a cold start</h3>
  <p>Exercise the design with empty caches and new processes. Traffic that a warm system absorbs comfortably can overload a dependency after a coordinated restart. Recovery capacity belongs in the design, not only in an incident playbook.</p>
  <h3>5. Return to the user</h3>
  <p>When the system cannot honor its normal guarantee, what remains available? Make stale, loading, and failed states visibly different. A failed read should never appear to be an empty result.</p>
  <h2>A useful review checklist</h2>
  <ul><li>What is the source of truth?</li><li>Which operation can be repeated safely?</li><li>How does the user know a write is confirmed?</li><li>What happens after a restart?</li><li>Which metrics would disprove your assumptions?</li></ul>
  <p>Use the tutor to examine one of your answers. Ask for a counterexample or a hint before asking for a complete solution.</p>`
