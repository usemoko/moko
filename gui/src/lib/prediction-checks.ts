import { PredictionCheckResponse } from '@moko/agent-contract/prediction-checks'

import { agentClient, readChecked } from './agent-client'

function getPredictionCheck(chatId: string): Promise<PredictionCheckResponse> {
  return readChecked(
    agentClient.chats[':chatId']['prediction-check'].$get({ param: { chatId } }),
    PredictionCheckResponse,
  )
}

function submitPrediction(
  chatId: string,
  checkId: number,
  prediction: string,
): Promise<PredictionCheckResponse> {
  return readChecked(
    agentClient.chats[':chatId']['prediction-checks'][':checkId'].prediction.$post({
      param: { chatId, checkId: String(checkId) },
      json: { prediction },
    }),
    PredictionCheckResponse,
  )
}

function rerunPrediction(chatId: string, checkId: number): Promise<PredictionCheckResponse> {
  return readChecked(
    agentClient.chats[':chatId']['prediction-checks'][':checkId'].runs.$post({
      param: { chatId, checkId: String(checkId) },
    }),
    PredictionCheckResponse,
  )
}

export { getPredictionCheck, rerunPrediction, submitPrediction }
