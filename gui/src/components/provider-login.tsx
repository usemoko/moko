import { Alert, AlertDescription } from '@moko/ui/components/alert'
import { Button, buttonVariants } from '@moko/ui/components/button'
import { Input } from '@moko/ui/components/input'
import { Spinner } from '@moko/ui/components/spinner'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import type { AgentAuthState } from '../lib/agent-auth'
import { cancelAgentLogin, submitAgentLoginSelect, submitAgentPaste } from '../lib/agent-auth'
import { ProviderIcon } from './provider-icon'

type Login = NonNullable<AgentAuthState['login']>
type Prompt = NonNullable<Login['prompt']>

const COPIED_RESET_MS = 1500

function DeviceCode({ data }: { data: Extract<Prompt, { event: 'device_code' }>['data'] }) {
  const [feedback, setFeedback] = useState<'copied' | 'failed'>()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copyCode() {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(data.userCode)
      setFeedback('copied')
      timer.current = setTimeout(() => setFeedback(undefined), COPIED_RESET_MS)
    } catch {
      setFeedback('failed')
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="font-mono text-2xl wrap-anywhere tracking-widest">{data.userCode}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => void copyCode()}>
          Copy code
        </Button>
        <a
          className={buttonVariants()}
          href={data.verificationUri}
          target="_blank"
          rel="noreferrer"
        >
          Open verification page
        </a>
      </div>
      <p className="text-meta">This screen updates by itself once you finish.</p>
      <div role="status" className="text-meta empty:sr-only">
        {feedback === 'copied' ? 'Code copied.' : null}
        {feedback === 'failed'
          ? 'Couldn’t copy the code. Select it above and copy it manually.'
          : null}
      </div>
    </div>
  )
}

function SignInForm({ prompt }: { prompt: Exclude<Prompt, { event: 'device_code' }> }) {
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const title = useRef<HTMLParagraphElement>(null)
  const [value, setValue] = useState('')
  const [shown, setShown] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const target = field.current ?? title.current
    target?.focus()
  }, [])

  async function submit(answer: string) {
    if (pending) return
    setFailed(false)
    setPending(true)
    try {
      if (prompt.event === 'paste') await submitAgentPaste(answer)
      else await submitAgentLoginSelect(answer)
      setValue('')
      setShown(false)
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  const error = failed ? (
    <p id={`${id}-error`} role="alert" className="text-ui">
      Couldn’t send your response. Try again, or cancel and start sign-in again.
    </p>
  ) : null

  if (prompt.event === 'select') {
    return (
      <div role="group" aria-labelledby={id} className="flex flex-col gap-2">
        <p id={id} ref={title} tabIndex={-1} className="text-ui">
          {prompt.data.message}
        </p>
        <div className="flex flex-wrap gap-2">
          {prompt.data.options.map((option) => (
            <Button
              key={option.id}
              type="button"
              variant="outline"
              aria-disabled={pending || undefined}
              className="h-auto max-w-full py-1.5 whitespace-normal"
              onClick={() => void submit(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>
        {error}
      </div>
    )
  }

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void submit(value)
      }}
    >
      <label htmlFor={id} className="text-ui">
        {prompt.data.message}
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id={id}
          ref={field}
          type={shown ? 'text' : 'password'}
          placeholder={prompt.data.placeholder}
          className="w-auto flex-[1_1_10rem]"
          aria-describedby={failed ? `${id}-error` : undefined}
          autoComplete="off"
          spellCheck={false}
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={shown ? 'Hide value' : 'Show value'}
          onClick={() => setShown((current) => !current)}
        >
          {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
        <Button type="submit" aria-disabled={pending || undefined}>
          Connect
        </Button>
      </div>
      {error}
    </form>
  )
}

export function ProviderLogin({
  login,
  provider,
  label,
}: {
  login: Login
  provider: string
  label: string
}) {
  const id = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const prompt = login.prompt
  const showHeading = prompt === undefined || prompt.event === 'device_code'
  useEffect(() => {
    if (showHeading) heading.current?.focus()
  }, [showHeading])

  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-3"
    >
      <div className="flex items-center gap-3">
        <ProviderIcon provider={provider} label={label} />
        <h2
          id={id}
          tabIndex={-1}
          ref={heading}
          className="min-w-0 flex-1 text-heading wrap-anywhere outline-none"
        >
          Signing in to {label}
        </h2>
        <Spinner aria-hidden="true" className="motion-reduce:animate-none" />
        <Button
          type="button"
          variant="destructive"
          size="sm"
          aria-disabled={login.cancelling || undefined}
          onClick={() => void cancelAgentLogin()}
        >
          {login.cancelling ? 'Cancelling…' : 'Cancel'}
        </Button>
      </div>
      <div role="status" className="text-meta text-muted-foreground empty:sr-only">
        {login.progress}
      </div>
      {login.cancelFailed ? (
        <Alert variant="destructive">
          <AlertDescription>Couldn’t cancel sign-in. Select Cancel to try again.</AlertDescription>
        </Alert>
      ) : null}
      {prompt?.event === 'device_code' ? <DeviceCode data={prompt.data} /> : null}
      {prompt && prompt.event !== 'device_code' ? (
        <SignInForm key={prompt.id} prompt={prompt} />
      ) : null}
    </section>
  )
}
