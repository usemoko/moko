import { Skeleton } from '@moko/ui/components/skeleton'

export function FocusSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <span className="sr-only">Loading Focus…</span>
      <Skeleton className="h-6 w-full" />
      <Skeleton className="h-6 w-5/6" />
      <Skeleton className="h-6 w-2/3" />
    </div>
  )
}
