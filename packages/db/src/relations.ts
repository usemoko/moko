import { defineRelations } from 'drizzle-orm'

import {
  account,
  authRelations,
  enrollment,
  resource,
  roadmap,
  session,
  topic,
  topicProgress,
  user,
  verification,
} from './schema'

export const relations = {
  ...defineRelations({
    account,
    enrollment,
    resource,
    roadmap,
    session,
    topic,
    topicProgress,
    user,
    verification,
  }),
  ...authRelations,
}
