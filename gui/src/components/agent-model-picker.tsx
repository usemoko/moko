import { useState } from 'react'

import { PickerSelects } from './agent-model-picker-selects'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'
import { usePickerCatalog } from './use-picker/catalog'

export function AgentModelPicker() {
  const auth = useAgentAuthSnapshot()
  usePickerCatalog()
  const [error, setError] = useState<string>()
  return (
    <section aria-label="Active model">
      <PickerSelects auth={auth} onError={setError} />
      {error ? <p role="alert">{error}</p> : undefined}
    </section>
  )
}
