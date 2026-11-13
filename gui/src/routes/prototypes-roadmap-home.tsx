import { createRoute } from '@tanstack/react-router'

import { PrototypePicker } from '../prototypes/roadmap-home/harness'
import { ContinueHome } from '../prototypes/roadmap-home/variant-continue'
import { ContinueJourneyHome } from '../prototypes/roadmap-home/variant-continue-journey'
import { DashboardHome } from '../prototypes/roadmap-home/variant-dashboard'
import { JourneyHome } from '../prototypes/roadmap-home/variant-journey'
import { Route as rootRoute } from './__root'

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/prototypes/roadmap-home',
  component: RoadmapHomePrototypes,
})

function RoadmapHomePrototypes() {
  return (
    <PrototypePicker
      variants={[
        { name: 'Continue', Component: ContinueHome },
        { name: 'Journey', Component: JourneyHome },
        { name: 'Dashboard', Component: DashboardHome },
        { name: 'Continue + Journey', Component: ContinueJourneyHome },
      ]}
    />
  )
}
