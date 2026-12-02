import { createContext, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type ShellSlotName = 'header' | 'footer' | 'panel'

interface ShellSlotElements {
  header?: HTMLElement
  footer?: HTMLElement
  panel?: HTMLElement
}

const ShellSlotsContext = createContext<ShellSlotElements>({})

export function useShellSlotTargets() {
  const [header, setHeader] = useState<HTMLElement | undefined>(undefined)
  const [footer, setFooter] = useState<HTMLElement | undefined>(undefined)
  const [panel, setPanel] = useState<HTMLElement | undefined>(undefined)
  const elements = useMemo(() => ({ header, footer, panel }), [header, footer, panel])
  const refs = useMemo(
    () => ({
      header: (node: HTMLElement | null) => setHeader(node ?? undefined),
      footer: (node: HTMLElement | null) => setFooter(node ?? undefined),
      panel: (node: HTMLElement | null) => setPanel(node ?? undefined),
    }),
    [],
  )
  return { elements, refs }
}

export function ShellSlotsProvider({
  elements,
  children,
}: {
  elements: ShellSlotElements
  children: ReactNode
}) {
  return <ShellSlotsContext.Provider value={elements}>{children}</ShellSlotsContext.Provider>
}

export function ShellSlot({ name, children }: { name: ShellSlotName; children: ReactNode }) {
  const target = useContext(ShellSlotsContext)[name]
  if (target === undefined) {
    return
  }
  return createPortal(children, target)
}
