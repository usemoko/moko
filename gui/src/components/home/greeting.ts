import { lastActive } from './activity-label'

const DAY_MS = 86_400_000
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function timeOfDay(hour: number): string {
  if (hour < 5) return 'Up late'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function chattedYesterday(chats: { createdAt: number; lastActivityAt?: number }[], now: Date) {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const start = today.getTime() - DAY_MS
  return chats.some((chat) => {
    const at = lastActive(chat)
    return at >= start && at < today.getTime()
  })
}

export function pickGreeting(
  chats: { createdAt: number; lastActivityAt?: number }[],
  now = new Date(),
  random = Math.random,
): string {
  const returning = chats.length > 0
  const openers = [timeOfDay(now.getHours())]
  if (now.getDay() === 1 || now.getDay() === 5) openers.push(`Happy ${WEEKDAYS[now.getDay()]}`)
  if (returning) openers.push('Welcome back')

  const prompts = ['ready to learn?', 'what are we learning today?', 'what’s on your mind?']
  if (!returning) prompts.push('let’s get started.')
  if (chattedYesterday(chats, now)) prompts.push('picking up where you left off?')

  const roll = random()
  const opener = openers[Math.floor(roll * openers.length)] ?? openers[0]
  const prompt = prompts[Math.floor(((roll * 7919) % 1) * prompts.length)] ?? prompts[0]
  return `${opener}, ${prompt}`
}
