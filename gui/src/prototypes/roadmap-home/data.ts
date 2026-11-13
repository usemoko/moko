/* oxlint-disable max-lines, max-statements, no-inline-comments, jsdoc/require-param, jsdoc/require-returns, import/group-exports, unicorn/no-null, no-shadow, init-declarations, typescript/no-inferrable-types -- structure generated from packages/db/seeds/system-design.json; prototype surface deleted after variant selection */

// Structure generated from packages/db/seeds/system-design.json (132 entries, tree order).
// Progress is mock enrollment state for the prototype.

export type TopicType = 'section' | 'topic'
export type UnlockRule = 'always' | 'previous_sibling'

export interface MockTopic {
  id: string // `topic:system-design:<key>`
  key: string
  parentKey: string | null
  type: TopicType
  title: string
  unlockRule: UnlockRule
}

export interface RoadmapMeta {
  id: string // 'roadmap:system-design'
  slug: string // 'system-design'
  title: string // 'System Design'
  description: string // use the seed's description verbatim
  topicCount: number // count of entries with type 'topic' (116)
}

export const roadmap: RoadmapMeta = {
  id: 'roadmap:system-design',
  slug: 'system-design',
  title: 'System Design',
  description:
    'Everything you need to know about designing large-scale systems, with a step-by-step guide and curated resources.',
  topicCount: 116,
}

export const topics: MockTopic[] = [
  {
    id: 'topic:system-design:introduction',
    key: 'introduction',
    parentKey: null,
    type: 'section',
    title: 'Introduction',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:what-is-system-design',
    key: 'what-is-system-design',
    parentKey: 'introduction',
    type: 'topic',
    title: 'What is System Design?',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:how-to-approach-system-design',
    key: 'how-to-approach-system-design',
    parentKey: 'introduction',
    type: 'topic',
    title: 'How to approach System Design?',
    unlockRule: 'previous_sibling',
  },
  {
    id: 'topic:system-design:performance-vs-scalability',
    key: 'performance-vs-scalability',
    parentKey: null,
    type: 'topic',
    title: 'Performance vs Scalability',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:latency-vs-throughput',
    key: 'latency-vs-throughput',
    parentKey: null,
    type: 'topic',
    title: 'Latency vs Throughput',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:availability-vs-consistency',
    key: 'availability-vs-consistency',
    parentKey: null,
    type: 'topic',
    title: 'Availability vs Consistency',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:cap-theorem',
    key: 'cap-theorem',
    parentKey: null,
    type: 'topic',
    title: 'CAP Theorem',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:consistency-patterns',
    key: 'consistency-patterns',
    parentKey: null,
    type: 'section',
    title: 'Consistency Patterns',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:weak-consistency',
    key: 'weak-consistency',
    parentKey: 'consistency-patterns',
    type: 'topic',
    title: 'Weak Consistency',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:eventual-consistency',
    key: 'eventual-consistency',
    parentKey: 'consistency-patterns',
    type: 'topic',
    title: 'Eventual Consistency',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:strong-consistency',
    key: 'strong-consistency',
    parentKey: 'consistency-patterns',
    type: 'topic',
    title: 'Strong Consistency',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:availability-patterns',
    key: 'availability-patterns',
    parentKey: null,
    type: 'section',
    title: 'Availability Patterns',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:fail-over',
    key: 'fail-over',
    parentKey: 'availability-patterns',
    type: 'topic',
    title: 'Fail-Over',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:replication',
    key: 'replication',
    parentKey: 'availability-patterns',
    type: 'topic',
    title: 'Replication',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:availability-in-numbers',
    key: 'availability-in-numbers',
    parentKey: 'availability-patterns',
    type: 'topic',
    title: 'Availability in Numbers',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:background-jobs',
    key: 'background-jobs',
    parentKey: null,
    type: 'section',
    title: 'Background Jobs',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:event-driven',
    key: 'event-driven',
    parentKey: 'background-jobs',
    type: 'topic',
    title: 'Event-Driven',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:schedule-driven',
    key: 'schedule-driven',
    parentKey: 'background-jobs',
    type: 'topic',
    title: 'Schedule Driven',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:returning-results',
    key: 'returning-results',
    parentKey: 'background-jobs',
    type: 'topic',
    title: 'Returning Results',
    unlockRule: 'previous_sibling',
  },
  {
    id: 'topic:system-design:domain-name-system',
    key: 'domain-name-system',
    parentKey: null,
    type: 'topic',
    title: 'Domain Name System',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:content-delivery-networks',
    key: 'content-delivery-networks',
    parentKey: null,
    type: 'section',
    title: 'Content Delivery Networks',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:pull-cdns',
    key: 'pull-cdns',
    parentKey: 'content-delivery-networks',
    type: 'topic',
    title: 'Pull CDNs',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:push-cdns',
    key: 'push-cdns',
    parentKey: 'content-delivery-networks',
    type: 'topic',
    title: 'Push CDNs',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:microservices',
    key: 'microservices',
    parentKey: null,
    type: 'topic',
    title: 'Microservices',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:application-layer',
    key: 'application-layer',
    parentKey: null,
    type: 'section',
    title: 'Application Layer',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:service-discovery',
    key: 'service-discovery',
    parentKey: 'application-layer',
    type: 'topic',
    title: 'Service Discovery',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:load-balancers',
    key: 'load-balancers',
    parentKey: null,
    type: 'section',
    title: 'Load Balancers',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:lb-vs-reverse-proxy',
    key: 'lb-vs-reverse-proxy',
    parentKey: 'load-balancers',
    type: 'topic',
    title: 'LB vs Reverse Proxy',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:load-balancing-algorithms',
    key: 'load-balancing-algorithms',
    parentKey: 'load-balancers',
    type: 'topic',
    title: 'Load Balancing Algorithms',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:layer-4-load-balancing',
    key: 'layer-4-load-balancing',
    parentKey: 'load-balancers',
    type: 'topic',
    title: 'Layer 4 Load Balancing',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:layer-7-load-balancing',
    key: 'layer-7-load-balancing',
    parentKey: 'load-balancers',
    type: 'topic',
    title: 'Layer 7 Load Balancing',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:horizontal-scaling',
    key: 'horizontal-scaling',
    parentKey: 'load-balancers',
    type: 'topic',
    title: 'Horizontal Scaling',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:databases',
    key: 'databases',
    parentKey: null,
    type: 'section',
    title: 'Databases',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:sql-vs-nosql',
    key: 'sql-vs-nosql',
    parentKey: 'databases',
    type: 'topic',
    title: 'SQL vs NoSQL',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:key-value-store',
    key: 'key-value-store',
    parentKey: 'databases',
    type: 'topic',
    title: 'Key-Value Store',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:document-store',
    key: 'document-store',
    parentKey: 'databases',
    type: 'topic',
    title: 'Document Store',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:wide-column-store',
    key: 'wide-column-store',
    parentKey: 'databases',
    type: 'topic',
    title: 'Wide Column Store',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:graph-databases',
    key: 'graph-databases',
    parentKey: 'databases',
    type: 'topic',
    title: 'Graph Databases',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:database-replication',
    key: 'database-replication',
    parentKey: 'databases',
    type: 'topic',
    title: 'Replication',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:sharding',
    key: 'sharding',
    parentKey: 'databases',
    type: 'topic',
    title: 'Sharding',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:federation',
    key: 'federation',
    parentKey: 'databases',
    type: 'topic',
    title: 'Federation',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:denormalization',
    key: 'denormalization',
    parentKey: 'databases',
    type: 'topic',
    title: 'Denormalization',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:sql-tuning',
    key: 'sql-tuning',
    parentKey: 'databases',
    type: 'topic',
    title: 'SQL Tuning',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:caching',
    key: 'caching',
    parentKey: null,
    type: 'section',
    title: 'Caching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:cache-aside',
    key: 'cache-aside',
    parentKey: 'caching',
    type: 'topic',
    title: 'Cache Aside',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:write-through',
    key: 'write-through',
    parentKey: 'caching',
    type: 'topic',
    title: 'Write-through',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:write-behind',
    key: 'write-behind',
    parentKey: 'caching',
    type: 'topic',
    title: 'Write-behind',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:refresh-ahead',
    key: 'refresh-ahead',
    parentKey: 'caching',
    type: 'topic',
    title: 'Refresh Ahead',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:client-caching',
    key: 'client-caching',
    parentKey: 'caching',
    type: 'topic',
    title: 'Client Caching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:cdn-caching',
    key: 'cdn-caching',
    parentKey: 'caching',
    type: 'topic',
    title: 'CDN Caching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:web-server-caching',
    key: 'web-server-caching',
    parentKey: 'caching',
    type: 'topic',
    title: 'Web Server Caching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:database-caching',
    key: 'database-caching',
    parentKey: 'caching',
    type: 'topic',
    title: 'Database Caching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:application-caching',
    key: 'application-caching',
    parentKey: 'caching',
    type: 'topic',
    title: 'Application Caching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:asynchronism',
    key: 'asynchronism',
    parentKey: null,
    type: 'section',
    title: 'Asynchronism',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:back-pressure',
    key: 'back-pressure',
    parentKey: 'asynchronism',
    type: 'topic',
    title: 'Back Pressure',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:task-queues',
    key: 'task-queues',
    parentKey: 'asynchronism',
    type: 'topic',
    title: 'Task Queues',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:message-queues',
    key: 'message-queues',
    parentKey: 'asynchronism',
    type: 'topic',
    title: 'Message Queues',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:communication',
    key: 'communication',
    parentKey: null,
    type: 'section',
    title: 'Communication',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:http',
    key: 'http',
    parentKey: 'communication',
    type: 'topic',
    title: 'HTTP',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:tcp',
    key: 'tcp',
    parentKey: 'communication',
    type: 'topic',
    title: 'TCP',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:udp',
    key: 'udp',
    parentKey: 'communication',
    type: 'topic',
    title: 'UDP',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:rpc',
    key: 'rpc',
    parentKey: 'communication',
    type: 'topic',
    title: 'RPC',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:grpc',
    key: 'grpc',
    parentKey: 'communication',
    type: 'topic',
    title: 'gRPC',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:rest',
    key: 'rest',
    parentKey: 'communication',
    type: 'topic',
    title: 'REST',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:graphql',
    key: 'graphql',
    parentKey: 'communication',
    type: 'topic',
    title: 'GraphQL',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:idempotent-operations',
    key: 'idempotent-operations',
    parentKey: null,
    type: 'topic',
    title: 'Idempotent Operations',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:performance-antipatterns',
    key: 'performance-antipatterns',
    parentKey: null,
    type: 'section',
    title: 'Performance Antipatterns',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:busy-database',
    key: 'busy-database',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Busy Database',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:busy-frontend',
    key: 'busy-frontend',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Busy Frontend',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:chatty-io',
    key: 'chatty-io',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Chatty I/O',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:retry-storm',
    key: 'retry-storm',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Retry Storm',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:no-caching',
    key: 'no-caching',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'No Caching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:improper-instantiation',
    key: 'improper-instantiation',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Improper Instantiation',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:monolithic-persistence',
    key: 'monolithic-persistence',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Monolithic Persistence',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:noisy-neighbor',
    key: 'noisy-neighbor',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Noisy Neighbor',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:synchronous-io',
    key: 'synchronous-io',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Synchronous I/O',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:extraneous-fetching',
    key: 'extraneous-fetching',
    parentKey: 'performance-antipatterns',
    type: 'topic',
    title: 'Extraneous Fetching',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:monitoring',
    key: 'monitoring',
    parentKey: null,
    type: 'section',
    title: 'Monitoring',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:health-monitoring',
    key: 'health-monitoring',
    parentKey: 'monitoring',
    type: 'topic',
    title: 'Health Monitoring',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:availability-monitoring',
    key: 'availability-monitoring',
    parentKey: 'monitoring',
    type: 'topic',
    title: 'Availability Monitoring',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:performance-monitoring',
    key: 'performance-monitoring',
    parentKey: 'monitoring',
    type: 'topic',
    title: 'Performance Monitoring',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:security-monitoring',
    key: 'security-monitoring',
    parentKey: 'monitoring',
    type: 'topic',
    title: 'Security Monitoring',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:usage-monitoring',
    key: 'usage-monitoring',
    parentKey: 'monitoring',
    type: 'topic',
    title: 'Usage Monitoring',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:instrumentation',
    key: 'instrumentation',
    parentKey: 'monitoring',
    type: 'topic',
    title: 'Instrumentation',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:visualization-alerts',
    key: 'visualization-alerts',
    parentKey: 'monitoring',
    type: 'topic',
    title: 'Visualization & Alerts',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:cloud-design-patterns',
    key: 'cloud-design-patterns',
    parentKey: null,
    type: 'section',
    title: 'Cloud Design Patterns',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:design-implementation',
    key: 'design-implementation',
    parentKey: 'cloud-design-patterns',
    type: 'topic',
    title: 'Design & Implementation',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:strangler-fig',
    key: 'strangler-fig',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Strangler Fig',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:sidecar',
    key: 'sidecar',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Sidecar',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:static-content-hosting',
    key: 'static-content-hosting',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Static Content Hosting',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:leader-election',
    key: 'leader-election',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Leader Election',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:cqrs',
    key: 'cqrs',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'CQRS',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:pipes-filters',
    key: 'pipes-filters',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Pipes & Filters',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:ambassador',
    key: 'ambassador',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Ambassador',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:gateway-routing',
    key: 'gateway-routing',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Gateway Routing',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:gateway-offloading',
    key: 'gateway-offloading',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Gateway Offloading',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:gateway-aggregation',
    key: 'gateway-aggregation',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Gateway Aggregation',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:external-config-store',
    key: 'external-config-store',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'External Config Store',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:compute-resource-consolidation',
    key: 'compute-resource-consolidation',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Compute Resource Consolidation',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:backends-for-frontend',
    key: 'backends-for-frontend',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Backends for Frontend',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:anti-corruption-layer',
    key: 'anti-corruption-layer',
    parentKey: 'design-implementation',
    type: 'topic',
    title: 'Anti-Corruption Layer',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:data-management',
    key: 'data-management',
    parentKey: 'cloud-design-patterns',
    type: 'topic',
    title: 'Data Management',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:materialized-view',
    key: 'materialized-view',
    parentKey: 'data-management',
    type: 'topic',
    title: 'Materialized View',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:index-table',
    key: 'index-table',
    parentKey: 'data-management',
    type: 'topic',
    title: 'Index Table',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:event-sourcing',
    key: 'event-sourcing',
    parentKey: 'data-management',
    type: 'topic',
    title: 'Event Sourcing',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:messaging',
    key: 'messaging',
    parentKey: 'cloud-design-patterns',
    type: 'topic',
    title: 'Messaging',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:sequential-convoy',
    key: 'sequential-convoy',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Sequential Convoy',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:scheduling-agent-supervisor',
    key: 'scheduling-agent-supervisor',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Scheduling Agent Supervisor',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:queue-based-load-leveling',
    key: 'queue-based-load-leveling',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Queue-Based Load Leveling',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:publisher-subscriber',
    key: 'publisher-subscriber',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Publisher/Subscriber',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:priority-queue',
    key: 'priority-queue',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Priority Queue',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:competing-consumers',
    key: 'competing-consumers',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Competing Consumers',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:choreography',
    key: 'choreography',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Choreography',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:claim-check',
    key: 'claim-check',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Claim Check',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:async-request-reply',
    key: 'async-request-reply',
    parentKey: 'messaging',
    type: 'topic',
    title: 'Async Request Reply',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:reliability-patterns',
    key: 'reliability-patterns',
    parentKey: null,
    type: 'section',
    title: 'Reliability Patterns',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:availability',
    key: 'availability',
    parentKey: 'reliability-patterns',
    type: 'topic',
    title: 'Availability',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:deployment-stamps',
    key: 'deployment-stamps',
    parentKey: 'availability',
    type: 'topic',
    title: 'Deployment Stamps',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:geodes',
    key: 'geodes',
    parentKey: 'availability',
    type: 'topic',
    title: 'Geodes',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:health-endpoint-monitoring',
    key: 'health-endpoint-monitoring',
    parentKey: 'availability',
    type: 'topic',
    title: 'Health Endpoint Monitoring',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:throttling',
    key: 'throttling',
    parentKey: 'availability',
    type: 'topic',
    title: 'Throttling',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:high-availability',
    key: 'high-availability',
    parentKey: 'reliability-patterns',
    type: 'topic',
    title: 'High Availability',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:circuit-breaker',
    key: 'circuit-breaker',
    parentKey: 'high-availability',
    type: 'topic',
    title: 'Circuit Breaker',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:bulkhead',
    key: 'bulkhead',
    parentKey: 'high-availability',
    type: 'topic',
    title: 'Bulkhead',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:resiliency',
    key: 'resiliency',
    parentKey: 'reliability-patterns',
    type: 'topic',
    title: 'Resiliency',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:compensating-transaction',
    key: 'compensating-transaction',
    parentKey: 'resiliency',
    type: 'topic',
    title: 'Compensating Transaction',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:retry',
    key: 'retry',
    parentKey: 'resiliency',
    type: 'topic',
    title: 'Retry',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:scheduler-agent-supervisor',
    key: 'scheduler-agent-supervisor',
    parentKey: 'resiliency',
    type: 'topic',
    title: 'Scheduler Agent Supervisor',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:security',
    key: 'security',
    parentKey: null,
    type: 'section',
    title: 'Security',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:federated-identity',
    key: 'federated-identity',
    parentKey: 'security',
    type: 'topic',
    title: 'Federated Identity',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:gatekeeper',
    key: 'gatekeeper',
    parentKey: 'security',
    type: 'topic',
    title: 'Gatekeeper',
    unlockRule: 'always',
  },
  {
    id: 'topic:system-design:valet-key',
    key: 'valet-key',
    parentKey: 'security',
    type: 'topic',
    title: 'Valet Key',
    unlockRule: 'always',
  },
]

/** Mock enrollment state: topicId -> progress status. */
export type ProgressStatus = 'in_progress' | 'completed'
export const initialProgress: Record<string, ProgressStatus> = {
  'topic:system-design:what-is-system-design': 'completed',
  'topic:system-design:how-to-approach-system-design': 'completed',
  'topic:system-design:performance-vs-scalability': 'completed',
  'topic:system-design:latency-vs-throughput': 'completed',
  'topic:system-design:availability-vs-consistency': 'completed',
  'topic:system-design:cap-theorem': 'in_progress',
}
/** The enrollment's resume pointer. */
export const initialLastVisitedId: string = 'topic:system-design:cap-theorem'

export type TopicDisplayStatus = 'completed' | 'in_progress' | 'locked' | 'available'

/**
 * Display status for one Topic. 'locked' when unlockRule is 'previous_sibling'
 * and the previous sibling Topic (nearest earlier entry in tree order with the
 * same parentKey) is not completed. Sections are never locked.
 */
export function statusOf(
  topic: MockTopic,
  progress: Record<string, ProgressStatus>,
): TopicDisplayStatus {
  if (topic.type === 'section') {
    return 'available'
  }
  const p = progress[topic.id]
  if (p === 'completed') {
    return 'completed'
  }
  if (p === 'in_progress') {
    return 'in_progress'
  }
  if (topic.unlockRule === 'previous_sibling') {
    const { parentKey } = topic
    let prev: MockTopic | undefined
    for (const t of topics) {
      if (t.parentKey !== parentKey || t.type !== 'topic') {
        continue
      }
      if (t === topic) {
        break
      }
      prev = t
    }
    if (prev && progress[prev.id] !== 'completed') {
      return 'locked'
    }
  }
  return 'available'
}

export interface SectionGroup {
  /** null for the run of root-level Topics with no parent (they precede/between sections). */
  section: MockTopic | null
  topics: MockTopic[] // only type 'topic' entries, tree order
}

/** Group the flat tree into sections with their direct child Topics, preserving tree order. Root Topics with parentKey null go into SectionGroups with section null. */
export function groupSections(topicList: MockTopic[]): SectionGroup[] {
  const byKey = new Map(topicList.map((t) => [t.key, t]))
  const groups: SectionGroup[] = []
  const bySectionKey = new Map<string, SectionGroup>()
  let rootGroup: SectionGroup | null = null
  for (const t of topicList) {
    if (t.type === 'section') {
      const group: SectionGroup = { section: t, topics: [] }
      groups.push(group)
      bySectionKey.set(t.key, group)
      continue
    }
    // Owning section = nearest ancestor of type 'section'; null for root Topics.
    let owner: string | null = null
    let cursor: MockTopic | undefined = t
    while (cursor !== undefined && cursor.parentKey !== null) {
      const parent: MockTopic | undefined = byKey.get(cursor.parentKey)
      if (parent === undefined) {
        break
      }
      if (parent.type === 'section') {
        owner = parent.key
        break
      }
      cursor = parent
    }
    if (owner === null) {
      rootGroup ??= { section: null, topics: [] }
      if (!groups.includes(rootGroup)) {
        groups.push(rootGroup)
      }
      rootGroup.topics.push(t)
      continue
    }
    bySectionKey.get(owner)?.topics.push(t)
  }
  return groups
}

/** Count of Topics (type 'topic' only) marked completed. */
export function countCompleted(progress: Record<string, ProgressStatus>): number {
  let n = 0
  for (const t of topics) {
    if (t.type === 'topic' && progress[t.id] === 'completed') {
      n += 1
    }
  }
  return n
}

/** Total real Topics (sections excluded). */
export const totalTopics: number = 116
