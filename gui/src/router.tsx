import { createRoute, createRouter, lazyRouteComponent } from '@tanstack/react-router'
import type { AnyRoute, AnyRouter, RouterHistory } from '@tanstack/react-router'

import { whenIdle } from './lib/when-idle'
import { Route as rootRoute } from './routes/__root'
import { Route as appRoute } from './routes/app-layout'
import { validateChatSearch } from './routes/chat-search'
import { Route as homeRoute } from './routes/home'
import { Route as notFoundRoute } from './routes/not-found'
import { validateSettingsSearch } from './routes/settings-tab'

const ChatScreen = lazyRouteComponent(() => import('./routes/chat'), 'ChatScreen')
const PracticeScreen = lazyRouteComponent(() => import('./routes/practice'), 'PracticeScreen')

const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/welcome',
  component: lazyRouteComponent(() => import('./routes/welcome'), 'WelcomeScreen'),
})

const chatRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/chat/$chatId',
  validateSearch: validateChatSearch,
  component: ChatScreen,
})

const projectChatRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId/chat/$chatId',
  validateSearch: validateChatSearch,
  component: ChatScreen,
})

const projectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId',
  component: lazyRouteComponent(() => import('./routes/project'), 'ProjectScreen'),
})

const projectSourcesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId/sources',
  component: lazyRouteComponent(() => import('./routes/project-sources'), 'ProjectSourcesScreen'),
})

const focusRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/chat/$chatId/focus',
  component: lazyRouteComponent(() => import('./routes/focus'), 'FocusScreen'),
})

const practiceRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/chat/$chatId/practice',
  component: PracticeScreen,
})

const projectPracticeRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/p/$projectId/practice',
  component: PracticeScreen,
})

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  validateSearch: validateSettingsSearch,
  component: lazyRouteComponent(() => import('./routes/settings'), 'SettingsScreen'),
})

const prototypeRoutes = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute: () => rootRoute,
        path: '/prototypes/set-direction',
        component: lazyRouteComponent(
          () => import('./prototypes/set-direction/index'),
          'SetDirectionPrototype',
        ),
      }),
    ]
  : []

const routeTree = rootRoute.addChildren([
  welcomeRoute,
  ...prototypeRoutes,
  appRoute.addChildren([
    homeRoute,
    notFoundRoute,
    chatRoute,
    projectChatRoute,
    projectRoute,
    projectSourcesRoute,
    focusRoute,
    practiceRoute,
    projectPracticeRoute,
    settingsRoute,
  ]),
])

const LIKELY_FIRST: readonly AnyRoute[] = [chatRoute, projectRoute, focusRoute, practiceRoute]

async function preloadRouteChunks(router: AnyRouter): Promise<void> {
  const routes = new Set<AnyRoute>([...LIKELY_FIRST, ...Object.values(router.routesById)])
  for (const route of routes) {
    await router.loadRouteChunk(route)
  }
}

export function createAppRouter(history?: RouterHistory) {
  const router = createRouter({
    routeTree,
    defaultViewTransition: true,
    defaultPreload: 'intent',
    ...(history === undefined ? {} : { history }),
  })
  const stopWatching = router.subscribe('onRendered', () => {
    stopWatching()
    whenIdle(() => void preloadRouteChunks(router))
  })
  return router
}

export const router = createAppRouter()

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
