import { useNavigate } from '@tanstack/react-router'
import { useCallback, useState } from 'react'
import type { ComponentType } from 'react'

import './learning-workspace-prototype.css'

import { CompanionVariant } from './companion-variant'
import { ConversationVariant } from './conversation-variant'
import { FocusVariant } from './focus-variant'
import type { LearningVariantProps, ScenarioKey, VariantKey } from './prototype-model'
import { VARIANTS } from './prototype-options'
import { usePrototypeSession } from './use-prototype-session'
import { useVariantKeyboard } from './use-variant-keyboard'
import { VariantPicker } from './variant-picker'

// PROTOTYPE: three structural variants of recap/practice on the existing / route via ?__variant=.
const VARIANT_COMPONENTS: Record<VariantKey, ComponentType<{ session: LearningVariantProps }>> = {
  conversation: ConversationVariant,
  companion: CompanionVariant,
  focus: FocusVariant,
}

interface LearningWorkspacePrototypeProps {
  variant: VariantKey
  scenario: ScenarioKey
}

function VariantStage({
  variant,
  session,
}: {
  variant: VariantKey
  session: LearningVariantProps
}) {
  const ActiveVariant = VARIANT_COMPONENTS[variant]
  return (
    <div className="variant-stage">
      <ActiveVariant session={session} />
    </div>
  )
}

function PrototypeSession({ variant, scenario }: LearningWorkspacePrototypeProps) {
  const navigate = useNavigate()
  const [pickerHidden, setPickerHidden] = useState(false)
  const session = usePrototypeSession(scenario)
  const selectVariant = useCallback(
    (next: VariantKey) => {
      void navigate({
        to: '/',
        replace: true,
        resetScroll: false,
        search: { __variant: next, scenario },
      })
    },
    [navigate, scenario],
  )
  const selectScenario = useCallback(
    (next: ScenarioKey) => {
      void navigate({
        to: '/',
        replace: true,
        resetScroll: false,
        search: { __variant: variant, scenario: next },
      })
    },
    [navigate, variant],
  )
  const togglePicker = useCallback(() => setPickerHidden((hidden) => !hidden), [])
  useVariantKeyboard(variant, selectVariant, togglePicker)
  const position = VARIANTS.find((candidate) => candidate.id === variant)?.position ?? ''
  return (
    <div className="variant-page">
      <div className="variant-layout">
        <VariantPicker
          variant={variant}
          scenario={scenario}
          position={position}
          summary={session.summary}
          status={session.status}
          hidden={pickerHidden}
          onVariant={selectVariant}
          onScenario={selectScenario}
          onShow={() => setPickerHidden(false)}
        />
        <VariantStage variant={variant} session={session} />
      </div>
    </div>
  )
}

function LearningWorkspacePrototype(props: LearningWorkspacePrototypeProps) {
  return <PrototypeSession key={props.scenario} variant={props.variant} scenario={props.scenario} />
}

export { LearningWorkspacePrototype }
