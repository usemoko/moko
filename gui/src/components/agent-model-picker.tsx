import { useState } from 'react'

import { PickerSelects } from './agent-model-picker-selects'
import { useAgentAuthSnapshot } from './use-agent-auth/snapshot'
import { usePickerCatalog } from './use-picker/catalog'

/**
 * Active model selection picker (spec #21, ticket #26): a provider →
 * account → model cascade over the sidecar's /auth/models catalog (only
 * providers with configured auth appear) and /auth/status accounts. Changes
 * go through /auth/selection; the sidecar applies them to the next chat
 * turn. The catalog refetches whenever the account set changes (login,
 * removal), so the picker always reflects the configured auth.
 */

/**
 * Renders the provider → account → model selection cascade.
 *
 * @returns {React.JSX.Element} the picker.
 */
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
