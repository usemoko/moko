import { useState } from 'react'

import { initialPractice, ORIGINAL_MODEL, stateSummary } from './prototype-model'
import type { PracticeState, PrototypeMessage, ScenarioKey, StatusSetter } from './prototype-model'

const FRESH_PRACTICE: PracticeState = {
  started: true,
  active: true,
  draft: '',
  hintVisible: false,
  solutionVisible: false,
  submitted: false,
  assisted: false,
}

function usePracticeState(scenario: ScenarioKey, setStatus: StatusSetter) {
  const [practice, setPractice] = useState<PracticeState>(() => initialPractice(scenario))
  const onStartFresh = () => {
    setPractice(FRESH_PRACTICE)
    setStatus('Fresh problem started. No hint or solution has been shown.')
  }
  const onResume = () => {
    setPractice((current) => ({ ...current, active: true }))
    setStatus('Problem resumed with the same draft, hint, and solution visibility.')
  }
  const onLeave = () => {
    setPractice((current) => ({ ...current, active: false }))
    setStatus('Problem left. Its complete learner-facing state is preserved.')
  }
  const onGetHelp = () => {
    setPractice((current) => ({ ...current, hintVisible: true, assisted: true }))
    setStatus('Hint shown. A submission on this problem is now assisted.')
  }
  const onReveal = () => {
    setPractice((current) => ({ ...current, solutionVisible: true }))
    setStatus('Solution revealed. The next independent attempt needs a fresh problem.')
  }
  const onSubmit = () => {
    setPractice((current) => ({ ...current, submitted: true }))
    setStatus(
      practice.assisted
        ? 'Assisted response submitted. Feedback uses the hint and your reasoning.'
        : 'Independent response submitted. Feedback is tied to your reasoning.',
    )
  }
  const onDraftChange = (draft: string) => setPractice((current) => ({ ...current, draft }))
  return { practice, onStartFresh, onResume, onLeave, onGetHelp, onReveal, onSubmit, onDraftChange }
}

function useLearningRecord(setStatus: StatusSetter) {
  const [continued, setContinued] = useState(false)
  const [messages, setMessages] = useState<PrototypeMessage[]>([])
  const [model, setModel] = useState(ORIGINAL_MODEL)
  const modelSwitched = model !== ORIGINAL_MODEL
  const onContinue = () => {
    setContinued(true)
    setStatus('Explanation continued without changing the practice record.')
  }
  const onSend = (text: string) => {
    setMessages((current) => [...current, { id: globalThis.crypto.randomUUID(), text }])
    setStatus('Message added. The practice record is unchanged.')
  }
  const onModelChange = (nextModel: string) => {
    setModel(nextModel)
    setStatus(
      nextModel === ORIGINAL_MODEL
        ? 'Original model selected. The same record remains visible.'
        : 'Model switched. Draft, hints, feedback, and solution visibility carried over.',
    )
  }
  return { continued, messages, model, modelSwitched, onContinue, onSend, onModelChange }
}

function usePrototypeSession(scenario: ScenarioKey) {
  const [status, setStatus] = useState('Return recap loaded. Practice is optional.')
  const practiceState = usePracticeState(scenario, setStatus)
  const record = useLearningRecord(setStatus)
  return {
    ...practiceState,
    ...record,
    scenario,
    status,
    summary: stateSummary(practiceState.practice),
  }
}

export { usePrototypeSession }
