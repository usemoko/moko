import { createRouter } from '@tanstack/react-router'

import { Route as rootRoute } from './routes/__root'
import { Route as chatRoute } from './routes/chat'
import { Route as indexRoute } from './routes/index'
import { Route as roadmapHomePrototypesRoute } from './routes/prototypes-roadmap-home'

const routeTree = rootRoute.addChildren([indexRoute, chatRoute, roadmapHomePrototypesRoute])

export const router = createRouter({ routeTree })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
