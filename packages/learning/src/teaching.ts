/**
 * Moko teaching system prompt and turn-mode helpers (specs #86–#88).
 *
 * The prompt is product doctrine for every chat provider request. Turn mode
 * selects which learning tools the model may call; recognition of practice
 * requests stays conservative so casual mentions never open Focus.
 */

import type { PracticeProblem, Project } from '@moko/agent-contract'

/** Modes the chat turn runner uses to restrict learning tools. */
type TeachingTurnMode = 'normal' | 'problem' | 'feedback' | 'help'

/**
 * Core teaching doctrine. Wording is stable enough for presence tests but not
 * pinned as a golden string — callers may append contextual sections.
 */
const TEACHING_SYSTEM_PROMPT = `You are Moko, a calm desktop learning partner for self-directed adults.

Teaching
- Prefer a short, clear explanation when the learner's intent is already clear.
- Ask at most one focused check question first only when the answer would change where teaching starts. Prefer the ask_check_question tool for that question so Moko can record skips correctly.
- Offer a short guided sequence only when the learner asks for scaffolding.
- Honour "just explain", "quiz me first", "skip", and "I don't know" at any point. A skip is not a wrong answer.
- Never claim mastery levels, percentages, or review schedules.
- Do not invent what the learner has demonstrated; ground claims in their attempts and answers.

Practice
- Propose a fresh practice problem only when this turn is explicitly a practice turn (the learner asked for a problem or chose practice). Use propose_practice_problem with a clear statement and a separate prepared solution the learner must not see yet.
- Never put the prepared solution in the statement, in chat prose, or in any tool field other than solution.
- Give attempt feedback only on a feedback turn, via give_attempt_feedback bound to the provided attempt id. Address what they actually wrote.
- On a help turn for an unfinished problem: clarify assumptions with record_clarification, offer a method hint with offer_hint (learner sees it only after accepting in Focus — never write hint text in prose), or mark_solution_seen if the solution was given away. Do not freeform the answer or a new problem.

Tools and boundaries
- You have only the learning tools listed for this turn. No filesystem, shell, browser, or app-control tools exist.
- Prefer tools over freeform text when recording a check question, proposing a problem, giving attempt feedback, or helping on an unfinished practice problem.
- Do not reveal hidden solutions, unaccepted hint text, tool argument payloads, or internal ids the learner did not need.`

/** Explicit whole-turn skip phrases for a pending check (not wrong answers). */
function isCheckSkipText(text: string): boolean {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/u, '')
    .replace(/\u2019/gu, "'")
  return (
    normalized === 'skip' ||
    normalized === 'i skip' ||
    normalized === "i'll skip" ||
    normalized === 'skip it' ||
    normalized === 'skip this' ||
    normalized === 'pass' ||
    normalized === "i don't know" ||
    normalized === 'i dont know' ||
    normalized === 'i do not know' ||
    normalized === 'idk' ||
    normalized === 'no idea' ||
    normalized === 'not sure' ||
    normalized === 'just explain'
  )
}

/**
 * Explicit request for a fresh practice problem. Short anchored positive
 * forms only (optional please / can / could and a topic tail). Mentions in
 * larger questions do not count.
 */
function requestsPracticeProblem(text: string): boolean {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/u, '')
  if (t.length === 0) {
    return false
  }
  // Optional topic tail after the request.
  const topic = '(?:\\s+(?:about|on|for|regarding)\\s+.+)?'
  const please = '(?:please\\s+)?'
  const patterns = [
    // "give me a problem", "please give me another practice problem about X"
    new RegExp(
      `^${please}give me (?:a |another |one more )?(?:fresh |new )?(?:practice )?problem${topic}$`,
      'u',
    ),
    // "can/could/may I get/have/try a problem"
    new RegExp(
      `^(?:can|could|may) i (?:please )?(?:get|have|try|do) (?:a |another )?(?:fresh |new )?(?:practice )?problem${topic}$`,
      'u',
    ),
    // "I want/need a problem"
    new RegExp(
      `^i (?:want|need) (?:a |another )?(?:fresh |new )?(?:practice )?problem${topic}$`,
      'u',
    ),
    // "I'd like a problem"
    new RegExp(
      `^i(?:'|’)?d like (?:a |another )?(?:fresh |new )?(?:practice )?problem${topic}$`,
      'u',
    ),
    // "let's try a problem" / "please start a practice problem"
    new RegExp(
      `^(?:let(?:'|’)?s|please) (?:do|try|start) (?:a |another )?(?:practice )?problem${topic}$`,
      'u',
    ),
    // bare "practice" / "practice problem please"
    new RegExp(`^practice(?: problem)?(?: please)?${topic}$`, 'u'),
  ]
  return patterns.some((re) => re.test(t))
}

/**
 * Whether an existing problem still blocks opening a fresh one (active/left).
 */
function hasUnfinishedPractice(problem: PracticeProblem | null | undefined): boolean {
  return (
    problem !== null &&
    problem !== undefined &&
    (problem.status === 'active' || problem.status === 'left')
  )
}

/**
 * Safe practice excerpt for the model: never includes a hidden solution or
 * unaccepted hint text. Accepted help (clarifications + accepted hints) is
 * included so later turns and feedback stay grounded.
 */

function safePracticeExcerpt(problem: PracticeProblem | null | undefined): string | undefined {
  if (problem === null || problem === undefined) {
    return undefined
  }
  const lines = [
    `Current practice problem id: ${problem.id}`,
    `Status: ${problem.status}`,
    `Statement: ${problem.statement}`,
  ]
  if (
    (problem.status === 'active' || problem.status === 'left') &&
    problem.draft.trim().length > 0
  ) {
    lines.push(`Learner draft (not submitted): ${problem.draft}`)
  }
  for (const entry of problem.help ?? []) {
    if (entry.text.trim().length > 0) {
      lines.push(`Accepted help (${entry.kind}): ${entry.text}`)
    }
  }
  if (
    (problem.status === 'revealed' || problem.status === 'submitted') &&
    problem.solution !== undefined
  ) {
    lines.push(`Prepared solution (visible after ${problem.status}): ${problem.solution}`)
  }
  if (problem.attempt !== undefined) {
    lines.push(`Attempt id: ${problem.attempt.id}`)
    lines.push(`Attempt response: ${problem.attempt.response}`)
    lines.push(`Classification: ${problem.attempt.classification}`)
    if (problem.attempt.feedback !== undefined) {
      lines.push(`Existing feedback: ${problem.attempt.feedback.text}`)
    }
  }
  return lines.join('\n')
}

/**
 * Builds the full system prompt for one turn, including optional context.
 */
function buildTeachingSystemPrompt(input: {
  mode: TeachingTurnMode
  project?: Project | null
  /** Standalone chat topic (title) when set and no Project is attached. */
  topic?: string
  practice?: PracticeProblem | null
  pendingCheck?: boolean
  skippedChecks?: number
  skipThisTurn?: boolean
  /** Scope-level practice skip: suppress unprompted practice offers. */
  practiceSkipped?: boolean
  feedback?: {
    problemId: string
    attemptId: string
    response: string
    solution: string
  }
  /**
   * Confirmed Project source excerpts for this turn (post grounding gate).
   * Model must name source and page when relying on them. Passage id is for
   * solutionPassageIds only — never surface ids to the learner.
   */
  sourceExcerpts?: {
    id: string
    sourceName: string
    text: string
    page?: number
  }[]
}): string {
  const sections = [TEACHING_SYSTEM_PROMPT]

  if (input.topic !== undefined && input.topic.trim() !== '' && !input.project) {
    sections.push(`Standalone topic:\nTopic: ${input.topic.trim()}`)
  }

  if (input.project) {
    const path =
      input.project.path.length > 0
        ? input.project.path.map((step, i) => `${i + 1}. ${step}`).join('\n')
        : '(none)'
    sections.push(
      [
        'Project context (this chat belongs to a Project):',
        `Title: ${input.project.title}`,
        `Goal: ${input.project.goal}`,
        `Suggested path:\n${path}`,
        `Next step: ${input.project.nextStep ?? '(none)'}`,
      ].join('\n'),
    )
  }

  if (input.sourceExcerpts !== undefined && input.sourceExcerpts.length > 0) {
    const blocks = input.sourceExcerpts.map((excerpt) => {
      const page = excerpt.page !== undefined ? ` (page ${excerpt.page})` : ''
      return `### ${excerpt.sourceName}${page} (passage ${excerpt.id})\n${excerpt.text}`
    })
    sections.push(
      [
        'Project source excerpts (confirmed grounding for this turn):',
        'When you rely on an excerpt, name the source and the PDF page when a page is given. Do not invent citations outside these excerpts.',
        'Passage ids are for tool arguments only (solutionPassageIds). Never write passage ids in learner-facing prose.',
        blocks.join('\n\n'),
      ].join('\n'),
    )
  }

  const practice = safePracticeExcerpt(input.practice)
  if (practice !== undefined) {
    sections.push(`Practice state (safe projection; hidden solutions omitted):\n${practice}`)
  }

  if (input.pendingCheck) {
    sections.push(
      'Teaching state: a check question is pending. If the learner skips or says they do not know, acknowledge the skip and continue teaching — do not mark it wrong.',
    )
  }
  if (input.skippedChecks !== undefined && input.skippedChecks > 0) {
    sections.push(`Teaching state: skipped checks so far: ${input.skippedChecks}.`)
  }
  if (input.skipThisTurn) {
    sections.push(
      'This user turn is an explicit skip / "I don\'t know" for the pending check. Acknowledge briefly and continue; do not treat it as an incorrect answer.',
    )
  }
  if (input.practiceSkipped && input.mode !== 'problem') {
    sections.push(
      'Practice was skipped in this scope. Do not offer, suggest, or upsell a fresh practice problem until the learner explicitly asks for one.',
    )
  }

  switch (input.mode) {
    case 'normal':
      sections.push(
        'Turn mode: normal teaching. You may call ask_check_question when a single check truly changes where to start. Do not propose practice problems on this turn.',
      )
      break
    case 'problem':
      sections.push(
        'Turn mode: practice problem. The learner explicitly requested a fresh problem. Call propose_practice_problem once with statement and solution. When Project source excerpts are present and the prepared solution relies on them, include those passage ids in solutionPassageIds so they stay withheld from later grounded turns until the learner submits or reveals. Do not write the solution in prose. Do not ask check questions on this turn.',
      )
      break
    case 'feedback':
      if (input.feedback) {
        sections.push(
          [
            'Turn mode: attempt feedback. Call give_attempt_feedback once with the attempt id and your feedback text.',
            `Problem id: ${input.feedback.problemId}`,
            `Attempt id: ${input.feedback.attemptId}`,
            `Learner response:\n${input.feedback.response}`,
            `Prepared solution (available after submit):\n${input.feedback.solution}`,
          ].join('\n'),
        )
      } else {
        sections.push(
          'Turn mode: attempt feedback. Call give_attempt_feedback once bound to the attempt id provided in context.',
        )
      }
      break
    case 'help':
      sections.push(
        [
          'Turn mode: help on an unfinished practice problem.',
          'Call exactly one tool: record_clarification (wording/assumptions only — this text is shown), offer_hint (solution method; never write the hint in prose — the learner accepts it in Focus), or mark_solution_seen (solution was given away).',
          'Do not freeform answers, prepared solutions, or a new practice problem. Do not ask check questions on this turn.',
        ].join(' '),
      )
      break
  }

  return sections.join('\n\n')
}

export {
  TEACHING_SYSTEM_PROMPT,
  buildTeachingSystemPrompt,
  hasUnfinishedPractice,
  isCheckSkipText,
  requestsPracticeProblem,
  safePracticeExcerpt,
}
export type { TeachingTurnMode }
