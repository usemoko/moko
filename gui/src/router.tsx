import { createRouter } from '@tanstack/react-router'

import { Route as rootRoute } from './routes/__root'
import { Route as chatRoute } from './routes/chat'

const routeTree = rootRoute.addChildren([chatRoute])

export const router = createRouter({ routeTree })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
