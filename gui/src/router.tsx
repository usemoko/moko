import { createRouter } from '@tanstack/react-router'
import type { RouterHistory } from '@tanstack/react-router'

import { Route as rootRoute } from './routes/__root'
import { Route as appRoute } from './routes/app-layout'
import { ProjectChatRoute, Route as chatRoute } from './routes/chat'
import { Route as focusRoute } from './routes/focus'
import { Route as homeRoute } from './routes/home'
import { Route as notFoundRoute } from './routes/not-found'
import { ProjectPracticeRoute, Route as practiceRoute } from './routes/practice'
import { Route as projectRoute } from './routes/project'
import { Route as projectSourcesRoute } from './routes/project-sources'
import { Route as settingsRoute } from './routes/settings'
import { Route as welcomeRoute } from './routes/welcome'

const routeTree = rootRoute.addChildren([
  welcomeRoute,
  appRoute.addChildren([
    homeRoute,
    notFoundRoute,
    chatRoute,
    ProjectChatRoute,
    projectRoute,
    projectSourcesRoute,
    focusRoute,
    practiceRoute,
    ProjectPracticeRoute,
    settingsRoute,
  ]),
])

export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    defaultViewTransition: true,
    ...(history === undefined ? {} : { history }),
  })
}

export const router = createAppRouter()

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
