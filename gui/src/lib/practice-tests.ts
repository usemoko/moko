import { PracticeTestRunResponse } from '@moko/agent-contract/practice-tests'

import { agentClient, readChecked } from './agent-client'

function runPracticeTests(chatId: string, problemId: string): Promise<PracticeTestRunResponse> {
  return readChecked(
    agentClient.chats[':chatId'].practice[':problemId']['test-runs'].$post({
      param: { chatId, problemId },
    }),
    PracticeTestRunResponse,
  )
}

export { runPracticeTests }
