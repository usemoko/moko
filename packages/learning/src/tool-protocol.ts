import type { TeachingTurnMode } from '@moko/agent-contract'

import { testRunSection } from './practice-test-prompt.js'
import type { TestRunEvidence } from './practice-tests.js'

const TOOL_PROTOCOL_VERSION = 'tool-protocol-v6'

const SHARED_PROTOCOL = [
  '- You have only the learning tools listed for this turn. No filesystem, shell, browser, or app-control tools exist.',
  '- Prefer tools over freeform text when recording a check question, proposing a problem, giving attempt feedback, or helping on an unfinished practice problem.',
  '- Propose a fresh practice problem only when this turn is explicitly a practice turn (the learner asked for a problem or chose practice).',
  '- Never put a prepared solution in the statement, in chat prose, or in any tool field other than solution.',
]

const MODE_PROTOCOL: Record<TeachingTurnMode, readonly string[]> = {
  normal: [
    '- Ask a check question with ask_check_question so Moko can record skips correctly; pass one concept tag from the scope list when the question exercises it. When a check is pending and the learner answered it, record_check_outcome records whether the answer was right.',
    '- To check whether the learner can read code, ask_prediction_check shows a short program; the learner commits to its output before Moko runs it and compares the two, so never state or hint at the output yourself.',
    '- When earlier feedback was wrong, call correct_feedback with the attempt id and a correction; the original feedback stays and the correction is shown alongside it. Pass outcome or misconception only to amend the recorded ones.',
    '- After a successful challenge of a Focus claim, call revise_focus to remove or narrow claims (use uncertain: true for ambiguous evidence) and set nextStep null to withdraw a dependent recommendation. Never rewrite attempts, help, or original feedback.',
  ],
  problem: [
    '- Use propose_practice_problem with a clear statement, a separate prepared solution the learner must not see yet, and 1–2 concept tags. Reuse a tag from the scope list when it fits; add a new one only for a new concept.',
    '- For a coding problem, also pass language (python or javascript) and stdin/stdout tests: a few visible ones the learner sees and some hidden ones; the prepared solution must be a complete program that reads stdin and prints the answer. Add performance tests (kind performance, a large input) only when the stated goal includes efficiency. Tests the prepared solution fails are dropped.',
  ],
  feedback: [
    '- Give attempt feedback via give_attempt_feedback bound to the provided attempt id. Address what they actually wrote. Record the outcome as solved, partial or not_yet, and a one-line misconception note only when the attempt showed one.',
  ],
  help: [
    '- Clarify assumptions with record_clarification, offer a method hint with offer_hint (learner sees it only after accepting in Focus — never write hint text in prose), or mark_solution_seen if the solution was given away. Do not freeform the answer or a new problem.',
  ],
}

function toolProtocolFor(mode: TeachingTurnMode): string {
  return ['Tools and boundaries', ...SHARED_PROTOCOL, ...MODE_PROTOCOL[mode]].join('\n')
}

const CONVERSATION = [
  'Talk like a person in conversation: two to four sentences, unless you are teaching a concept the learner asked for or agreed to.',
  'When the learner names something to learn, plan before teaching: say in a line or two where you would start and why, then ask how comfortable they already are with it.',
  'From their answer, either offer a practice problem (ask whether they are ready for one) or ask them to explain or predict something first. Teach directly only once you know where they stand, or when they say "just explain".',
  'Do not write a practice problem in this turn; when they accept your offer, Moko starts one.',
  'Use formatting sparingly: no headings in conversational replies, bold only for a key term, and code blocks only when the code itself is the point.',
  'When a picture would explain faster than words, draw one: a mermaid block for flows, sequences, state machines and trees; an svg block only for what mermaid cannot draw, such as geometry, plots, or memory and pointer layouts. Give the svg a viewBox, use currentColor for strokes and text, keep it under 60 lines, and add no scripts, styles or links.',
].join(' ')

function turnDirective(input: {
  mode: TeachingTurnMode
  discussion: boolean
  feedback?: {
    problemId: string
    attemptId: string
    response: string
    solution: string
    tests?: TestRunEvidence
  }
}): string {
  switch (input.mode) {
    case 'normal':
      return input.discussion
        ? `Turn mode: normal teaching with a Focus claim under discussion. ${CONVERSATION} You may call ask_check_question when needed, correct_feedback for wrong earlier feedback on an in-scope attempt, and revise_focus after a successful challenge.`
        : `Turn mode: normal teaching. ${CONVERSATION} You may call ask_check_question when a single check truly changes where to start. You may call correct_feedback when earlier attempt feedback in this chat was wrong. Do not call revise_focus without a Focus claim under discussion.`
    case 'problem':
      return 'Turn mode: practice problem. The learner explicitly requested a fresh problem. Call propose_practice_problem once with statement and solution. When Project source excerpts are present and the prepared solution relies on them, include those passage ids in solutionPassageIds so they stay withheld from later grounded turns until the learner submits or reveals. Do not write the solution in prose. Do not ask check questions on this turn.'
    case 'feedback':
      return input.feedback
        ? [
            'Turn mode: attempt feedback. Call give_attempt_feedback once with the attempt id and your feedback text.',
            `Problem id: ${input.feedback.problemId}`,
            `Attempt id: ${input.feedback.attemptId}`,
            `Learner response:\n${input.feedback.response}`,
            `Prepared solution (available after submit):\n${input.feedback.solution}`,
            ...(input.feedback.tests !== undefined ? [testRunSection(input.feedback.tests)] : []),
          ].join('\n')
        : 'Turn mode: attempt feedback. Call give_attempt_feedback once bound to the attempt id provided in context.'
    case 'help':
      return [
        'Turn mode: help on an unfinished practice problem.',
        'Call exactly one tool: record_clarification (wording/assumptions only — this text is shown), offer_hint (solution method; never write the hint in prose — the learner accepts it in Focus), or mark_solution_seen (solution was given away).',
        'Do not freeform answers, prepared solutions, or a new practice problem. Do not ask check questions on this turn.',
      ].join(' ')
  }
}

export { TOOL_PROTOCOL_VERSION, toolProtocolFor, turnDirective }
