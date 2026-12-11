import { Spinner } from '@moko/ui/components/spinner'
import { createRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'

import { AsciiField } from '../components/home/ascii-field'
import { AsciiMark } from '../components/home/ascii-mark'
import { ProviderList } from '../components/provider-list'
import { useAgentAuthSnapshot } from '../components/use-agent-auth/snapshot'
import { Rise, Stagger } from '../lib/motion'
import { Route as rootRoute } from './__root'

const STEPS = [
  { title: 'Connect an account', body: 'Your own subscription or API key.' },
  { title: 'Name a goal', body: 'What you want to be able to do.' },
  { title: 'Practise', body: 'Moko records what you have shown.' },
] as const

function Steps() {
  return (
    <ol className="grid grid-cols-3 gap-3" aria-label="Getting started">
      {STEPS.map((step, index) => (
        <li
          key={step.title}
          aria-current={index === 0 ? 'step' : undefined}
          className="flex flex-col gap-1 border-t-2 border-border pt-2 aria-[current=step]:border-primary"
        >
          <span className="text-meta text-muted-foreground">Step {index + 1}</span>
          <span className="text-ui">{step.title}</span>
          <span className="hidden text-meta text-muted-foreground sm:block">{step.body}</span>
        </li>
      ))}
    </ol>
  )
}

function WelcomeScreen() {
  const auth = useAgentAuthSnapshot()
  const navigate = useNavigate()
  const heading = useRef<HTMLHeadingElement>(null)
  const starting = auth.status === 'unknown'

  useEffect(() => {
    document.title = 'Welcome — Moko'
    heading.current?.focus()
  }, [])

  useEffect(() => {
    if (auth.status === 'logged-in') void navigate({ to: '/', replace: true })
  }, [auth.status, navigate])

  return (
    <main className="relative isolate grid min-h-svh grid-cols-[minmax(0,1fr)] place-items-center overflow-hidden px-4 py-10">
      <AsciiField />
      <Stagger className="flex w-full max-w-xl min-w-0 flex-col gap-8">
        <Rise className="flex flex-col items-start gap-3">
          <AsciiMark />
          <h1 ref={heading} tabIndex={-1} className="text-display outline-none">
            Learn by doing.
          </h1>
          <p className="text-body text-muted-foreground">
            Moko teaches through practice and keeps an honest record of what you know. It runs on
            this computer and talks to the model through your own account.
          </p>
        </Rise>
        <Rise>
          <Steps />
        </Rise>
        <Rise className="flex flex-col gap-3">
          {starting ? (
            <p role="status" className="flex items-center gap-2 text-ui text-muted-foreground">
              <Spinner />
              Starting Moko…
            </p>
          ) : (
            <ProviderList />
          )}
        </Rise>
      </Stagger>
    </main>
  )
}

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/welcome',
  component: WelcomeScreen,
})

export { WelcomeScreen }
