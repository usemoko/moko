import { lastActive } from './activity-label'

function timeOfDay(hour: number): string {
  if (hour < 5) return 'Up late?'
  if (hour < 12) return 'Good morning.'
  if (hour < 18) return 'Good afternoon.'
  return 'Good evening.'
}

const READY = ['Ready to learn?', 'What are we learning today?', 'What’s on your mind?']

function isYesterday(at: number, now: Date): boolean {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const day = start.getTime()
  return at < day && at >= day - 86_400_000
}

export function pickGreeting(
  chats: { createdAt: number; lastActivityAt?: number }[],
  now = new Date(),
  random = Math.random,
): string {
  const pool = [timeOfDay(now.getHours()), ...READY]
  pool.push(chats.length > 0 ? 'Welcome back.' : 'Let’s get started.')
  if (now.getDay() === 5) pool.push('Happy Friday.')
  if (now.getDay() === 1) pool.push('New week, new things.')
  if (chats.some((chat) => isYesterday(lastActive(chat), now))) {
    pool.push('Picking up where you left off?')
  }
  return pool[Math.floor(random() * pool.length)] ?? timeOfDay(now.getHours())
}
