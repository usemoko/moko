import { Badge } from '@moko/ui/components/badge'
import { Button } from '@moko/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@moko/ui/components/card'

import { getRecap } from './prototype-model'
import type { LearningVariantProps } from './prototype-model'

type RecapProps = Pick<
  LearningVariantProps,
  'scenario' | 'practice' | 'onStartFresh' | 'onResume'
> & { layout?: 'card' | 'conversation' | 'focus' }

function ConversationRecap({ scenario, practice, onStartFresh, onResume }: RecapProps) {
  const recap = getRecap(scenario, practice)
  const action = recap.action === 'resume' ? onResume : onStartFresh
  return (
    <section className="conversation-recap" aria-labelledby="conversation-recap-title">
      <Badge variant="outline">{recap.eyebrow}</Badge>
      <h1 id="conversation-recap-title">{recap.title}</h1>
      <p>{recap.body}</p>
      {practice.active ? undefined : <Button onClick={action}>{recap.actionLabel}</Button>}
    </section>
  )
}

function FocusRecap({ scenario, practice, onStartFresh, onResume }: RecapProps) {
  const recap = getRecap(scenario, practice)
  return (
    <>
      <Badge variant="secondary">{recap.eyebrow}</Badge>
      <h1>{recap.title}</h1>
      <p>{recap.body}</p>
      <Button size="lg" onClick={recap.action === 'resume' ? onResume : onStartFresh}>
        {recap.actionLabel}
      </Button>
    </>
  )
}

function CardRecap({ scenario, practice, onStartFresh, onResume }: RecapProps) {
  const recap = getRecap(scenario, practice)
  return (
    <Card className="recap-card" aria-labelledby="companion-recap-title">
      <CardHeader>
        <Badge variant="secondary">{recap.eyebrow}</Badge>
        <CardTitle>
          <h1 id="companion-recap-title">{recap.title}</h1>
        </CardTitle>
        <CardDescription>{recap.body}</CardDescription>
      </CardHeader>
      {practice.active ? undefined : (
        <CardContent>
          <Button onClick={recap.action === 'resume' ? onResume : onStartFresh}>
            {recap.actionLabel}
          </Button>
        </CardContent>
      )}
    </Card>
  )
}

function Recap(props: RecapProps) {
  if (props.layout === 'conversation') {
    return (
      <ConversationRecap
        scenario={props.scenario}
        practice={props.practice}
        onStartFresh={props.onStartFresh}
        onResume={props.onResume}
      />
    )
  }
  if (props.layout === 'focus') {
    return (
      <FocusRecap
        scenario={props.scenario}
        practice={props.practice}
        onStartFresh={props.onStartFresh}
        onResume={props.onResume}
      />
    )
  }
  return (
    <CardRecap
      scenario={props.scenario}
      practice={props.practice}
      onStartFresh={props.onStartFresh}
      onResume={props.onResume}
    />
  )
}

export { Recap }
