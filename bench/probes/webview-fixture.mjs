const PROJECT_ID = '6f1c2a4e-1b7d-4c3e-9a51-2d8f0e7b3c10'
const NOW = Date.UTC(2026, 11, 1)

const RESPONSES = new Map([
  [
    '/auth/status',
    {
      accounts: [{ provider: 'anthropic', type: 'oauth', key: 'a', email: 'learner@example.test' }],
      reLogin: [],
      selection: { provider: 'anthropic', account: 'a', model: 'm0' },
    },
  ],
  ['/auth/providers', { providers: [] }],
  ['/auth/models', { providers: [{ provider: 'anthropic', models: [{ id: 'm0', name: 'M0' }] }] }],
  [
    '/projects',
    {
      projects: [
        {
          id: PROJECT_ID,
          title: 'Learn Rust',
          goal: 'Write a small CLI in Rust',
          path: ['Ownership', 'Traits', 'Error handling'],
          nextStep: 'Read about borrowing',
          createdAt: NOW - 86_400_000,
          lastActivityAt: NOW - 3_600_000,
          goalHistory: [],
        },
      ],
    },
  ],
  [
    '/chats',
    {
      chats: [
        {
          id: '0b9e4f62-8c1a-4d2b-b7e3-5a6c9d0f1e21',
          title: 'Borrow checker questions',
          createdAt: NOW - 7_200_000,
          lastActivityAt: NOW - 3_600_000,
          projectId: PROJECT_ID,
        },
        {
          id: '3d7a1c85-2e4f-4b9a-8c6d-1f0e9b2a7c32',
          title: 'Binary search walkthrough',
          createdAt: NOW - 172_800_000,
        },
        {
          id: '9a2b6e13-5f8c-4d7e-a1b0-c3d4e5f60743',
          title: 'Big-O of hash maps',
          createdAt: NOW - 259_200_000,
        },
      ],
    },
  ],
])

export { RESPONSES }
