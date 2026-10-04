import type { AIModelInfo } from '../../../shared/types'
import { loadAgentSdk, type AgentSdk } from './claudeCodeChat'

/**
 * The models the CLI offers right now, straight from the SDK — nothing is sent to a model.
 * The query is opened in streaming-input mode with an input that never yields, asked for its
 * models, then aborted.
 */
export async function listClaudeCodeModels(
  claudePath: string,
  sdk?: AgentSdk
): Promise<AIModelInfo[]> {
  const agent = sdk ?? (await loadAgentSdk())
  const abortController = new AbortController()
  const silence = (async function* () {
    await new Promise<void>((resolve) =>
      abortController.signal.addEventListener('abort', () => resolve(), { once: true })
    )
  })()
  const query = agent.query({
    prompt: silence as never,
    options: { pathToClaudeCodeExecutable: claudePath, settingSources: [], abortController }
  })
  try {
    const models = await query.supportedModels()
    return models.map((m) => ({ id: m.value, displayName: m.displayName }))
  } finally {
    abortController.abort()
  }
}
