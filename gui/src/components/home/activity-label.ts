const DAY_MS = 86_400_000

export function activityLabel(at: number, now = Date.now()): string {
  const days = Math.floor((now - at) / DAY_MS)
  if (days <= 0) {
    return `Today · ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(at)}`
  }
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(at)
}

export function lastActive(item: { createdAt: number; lastActivityAt?: number }): number {
  return item.lastActivityAt ?? item.createdAt
}
