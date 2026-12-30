import { createHash, timingSafeEqual } from 'node:crypto'

import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { HTTPException } from 'hono/http-exception'

import { createHandlers } from './handlers.js'
import type { AgentEnv, AgentServices } from './services.js'
import { createAgentServices } from './services.js'

const GUI_WEBVIEW_ORIGINS = ['http://localhost:1420', 'tauri://localhost', 'http://tauri.localhost']

function createAgentServer(env: AgentEnv = {}, transportToken?: string) {
  return createApp(createAgentServices(env), transportToken)
}

function createApp(services: AgentServices, transportToken?: string) {
  const handlers = createHandlers(services)
  const app = new Hono()

  app.use(
    '/*',
    cors({
      origin: GUI_WEBVIEW_ORIGINS,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  )

  if (transportToken !== undefined) {
    const expected = createHash('sha256').update(transportToken).digest()
    app.use('/*', async (c, next) => {
      const header = c.req.header('Authorization')
      const presented = header?.startsWith('Bearer ')
        ? createHash('sha256').update(header.slice('Bearer '.length)).digest()
        : undefined
      if (presented === undefined || !timingSafeEqual(presented, expected)) {
        return c.json({ error: 'unauthorized' }, 401)
      }
      await next()
    })
  }

  app.onError((err, c) => {
    if (err instanceof HTTPException && err.status === 400) {
      return c.json({ error: err.message }, 400)
    }
    if ('getResponse' in err && typeof err.getResponse === 'function') {
      const res = err.getResponse()
      return c.newResponse(res.body, res)
    }
    console.error(err)
    return c.text('Internal Server Error', 500)
  })

  return app
    .get('/health', ...handlers.health)
    .get('/chats', ...handlers.chat.list)
    .post('/chats', ...handlers.chat.create)
    .get('/chats/:chatId', ...handlers.chat.get)
    .delete('/chats/:chatId', ...handlers.chat.delete)
    .patch('/chats/:chatId', ...handlers.chat.move)
    .patch('/chats/:chatId/milestone', ...handlers.chat.milestone)
    .patch('/chats/:chatId/thread', ...handlers.chat.thread)
    .get('/chats/:chatId/practice', ...handlers.chat.practice)
    .get('/chats/:chatId/code-versions/:codeVersionId', ...handlers.chat.codeVersion)
    .post('/chats/:chatId/practice/:problemId', ...handlers.chat.practiceAction)
    .post('/chats/:chatId/practice/:problemId/test-runs', ...handlers.practiceTests.run)
    .get('/chats/:chatId/prediction-check', ...handlers.predictionChecks.latest)
    .post(
      '/chats/:chatId/prediction-checks/:checkId/prediction',
      ...handlers.predictionChecks.predict,
    )
    .post('/chats/:chatId/prediction-checks/:checkId/runs', ...handlers.predictionChecks.run)
    .get('/chats/:chatId/focus', ...handlers.focus.read)
    .get('/chats/:chatId/focus/attempts/:attemptId', ...handlers.focus.inspect)
    .post('/chats/:chatId/focus/refresh', ...handlers.focus.refresh)
    .post('/chats/:chatId/adaptations/:noteId/undo', ...handlers.adaptation.undo)
    .post('/chat', ...handlers.chat.chat)
    .get('/projects', ...handlers.projects.list)
    .post('/projects/draft', ...handlers.projects.draft)
    .post('/projects', ...handlers.projects.create)
    .patch('/projects/:projectId', ...handlers.projects.update)
    .delete('/projects/:projectId', ...handlers.projects.delete)
    .post('/projects/:projectId/path-proposal/accept', ...handlers.projects.acceptPath)
    .post('/projects/:projectId/path-proposal/dismiss', ...handlers.projects.dismissPath)
    .get('/projects/:projectId/path-history', ...handlers.projects.pathHistory)
    .post('/projects/:projectId/path-marks/mark', ...handlers.projects.markPath)
    .post('/projects/:projectId/path-marks/unmark', ...handlers.projects.unmarkPath)
    .post('/projects/:projectId/path/simple', ...handlers.projects.useSimplePath)
    .put('/projects/:projectId/direction', ...handlers.projects.updateDirection)
    .post('/chats/:chatId/path-picks/:pickId/undo', ...handlers.projects.undoPathPick)
    .post('/projects/:projectId/direction/draft', ...handlers.projects.draftDirection)
    .post('/projects/:projectId/direction/check-sources', ...handlers.projects.checkSources)
    .post('/projects/:projectId/direction/plan', ...handlers.direction.startPlan)
    .post('/projects/:projectId/direction/banner/dismiss', ...handlers.direction.dismissBanner)
    .post('/projects/:projectId/direction/accept', ...handlers.direction.accept)
    .post('/projects/:projectId/direction/goal', ...handlers.direction.decideGoal)
    .post('/projects/:projectId/direction/detail', ...handlers.direction.detail)
    .delete('/projects/:projectId/milestones/:milestoneId', ...handlers.projects.removeMilestone)
    .get('/projects/:projectId/milestones/:milestoneId/why', ...handlers.direction.why)
    .post('/projects/:projectId/chats', ...handlers.projects.createChat)
    .get('/projects/:projectId/focus', ...handlers.focus.readProject)
    .get('/projects/:projectId/focus/attempts/:attemptId', ...handlers.focus.inspectProject)
    .post('/projects/:projectId/focus/refresh', ...handlers.focus.refreshProject)
    .get('/projects/:projectId/independence', ...handlers.independence.readProject)
    .get('/projects/:projectId/sources', ...handlers.sources.list)
    .post('/projects/:projectId/sources', ...handlers.sources.create)
    .post('/projects/:projectId/sources/preview', ...handlers.sources.preview)
    .delete('/projects/:projectId/sources/preview/:previewId', ...handlers.sources.discardPreview)
    .get('/projects/:projectId/sources/:sourceId', ...handlers.sources.get)
    .patch('/projects/:projectId/sources/:sourceId', ...handlers.sources.patch)
    .delete('/projects/:projectId/sources/:sourceId', ...handlers.sources.delete)
    .post('/projects/:projectId/sources/:sourceId/refresh', ...handlers.sources.refresh)
    .post('/projects/:projectId/grounding-confirmations', ...handlers.grounding.confirm)
    .get('/projects/:projectId/repo', ...handlers.repo.read)
    .put('/projects/:projectId/repo', ...handlers.repo.attach)
    .delete('/projects/:projectId/repo', ...handlers.repo.detach)
    .get('/teaching/constitution', ...handlers.teaching.constitution)
    .get('/chat-sharing', ...handlers.chatSharing.read)
    .put('/chat-sharing', ...handlers.chatSharing.update)
    .get('/execution-setup', ...handlers.execution.read)
    .post('/execution-setup/detect', ...handlers.execution.detect)
    .put('/execution-setup/consent', ...handlers.execution.consent)
    .get('/profile', ...handlers.profile.read)
    .patch('/profile', ...handlers.profile.settings)
    .post('/profile/entries', ...handlers.profile.create)
    .patch('/profile/entries/:entryId', ...handlers.profile.update)
    .delete('/profile/entries/:entryId', ...handlers.profile.delete)
    .post('/profile/entries/:entryId/confirm', ...handlers.profile.confirm)
    .post('/profile/entries/:entryId/dismiss', ...handlers.profile.dismiss)
    .post('/profile/entries/:entryId/unmerge', ...handlers.profile.unmerge)
    .get('/chats/:chatId/policy', ...handlers.policy.chat.read)
    .put('/chats/:chatId/policy/overrides', ...handlers.policy.chat.setOverride)
    .delete('/chats/:chatId/policy/overrides/:dial', ...handlers.policy.chat.removeOverride)
    .post('/chats/:chatId/policy/tags/rename', ...handlers.policy.chat.renameTag)
    .post('/chats/:chatId/policy/tags/merge', ...handlers.policy.chat.mergeTags)
    .post('/chats/:chatId/notes/:noteId/undo', ...handlers.policy.undoNote)
    .post('/chats/:chatId/notes/:noteId/scope', ...handlers.policy.chooseNoteScope)
    .get('/projects/:projectId/policy', ...handlers.policy.project.read)
    .put('/projects/:projectId/policy/overrides', ...handlers.policy.project.setOverride)
    .delete(
      '/projects/:projectId/policy/overrides/:dial',
      ...handlers.policy.project.removeOverride,
    )
    .post('/projects/:projectId/policy/tags/rename', ...handlers.policy.project.renameTag)
    .post('/projects/:projectId/policy/tags/merge', ...handlers.policy.project.mergeTags)
    .get('/auth/status', ...handlers.auth.status)
    .get('/auth/providers', ...handlers.auth.providers)
    .get('/auth/models', ...handlers.auth.models)
    .post('/auth/selection', ...handlers.auth.selection)
    .post('/auth/logout', ...handlers.auth.logout)
    .post('/auth/accounts/delete', ...handlers.auth.deleteAccount)
    .post('/auth/login', ...handlers.auth.login)
    .post('/auth/login/paste', ...handlers.auth.loginPaste)
    .post('/auth/login/select', ...handlers.auth.loginSelect)
    .post('/auth/login/cancel', ...handlers.auth.loginCancel)
}

type AgentApp = ReturnType<typeof createApp>

export { createAgentServer, createApp, GUI_WEBVIEW_ORIGINS }
export type { AgentApp }
