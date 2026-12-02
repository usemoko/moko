import { useEffect } from 'react'

import { getAgentAuthState, refreshAgentModels, subscribeAgentAuth } from '../../lib/agent-auth'

function accountSetKeys(): string {
  return getAgentAuthState()
    .accounts.map((account) => account.key)
    .join('\n')
}

function usePickerCatalog(): void {
  useEffect(() => {
    let lastKeys = accountSetKeys()
    void refreshAgentModels()
    return subscribeAgentAuth(() => {
      const keys = accountSetKeys()
      if (keys === lastKeys) {
        return
      }
      lastKeys = keys
      void refreshAgentModels()
    })
  }, [])
}

export { usePickerCatalog }
