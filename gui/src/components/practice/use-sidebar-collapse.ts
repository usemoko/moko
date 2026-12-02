import { useSidebar } from '@moko/ui/components/sidebar'
import { useEffect, useRef } from 'react'

export function useSidebarCollapse(): void {
  const { open, setOpen } = useSidebar()
  const previous = useRef(open)
  const setOpenRef = useRef(setOpen)
  setOpenRef.current = setOpen

  useEffect(() => {
    const restore = previous.current
    setOpenRef.current(false)
    return () => setOpenRef.current(restore)
  }, [])
}
