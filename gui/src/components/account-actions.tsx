import { Button } from '@moko/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@moko/ui/components/dropdown-menu'
import { Ellipsis } from 'lucide-react'

import type { ProviderAccount } from '../lib/agent-auth'
import { removeAgentAccount } from '../lib/agent-auth'

export function AccountActions({ account, title }: { account: ProviderAccount; title: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${title}`} />
        }
      >
        <Ellipsis size={16} strokeWidth={1.5} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          variant="destructive"
          onClick={() => void removeAgentAccount(account.provider, account.key)}
        >
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
