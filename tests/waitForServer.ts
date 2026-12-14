import type { ChildProcess } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

// 여러 워커가 각각 빈 DB를 만드는 동안 서버가 시작되기 전에 검사가 진행되지 않게 한다.
export async function waitForServer(child: ChildProcess, origin: string) {
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw Error(`테스트 서버가 시작 중 종료되었습니다 (${origin}, ${child.exitCode ?? child.signalCode})`)
    const response = await fetch(origin + '/api/public', { signal: AbortSignal.timeout(3000) }).catch(() => null)
    if (response) {
      await response.body?.cancel()
      if (response.ok) return
      throw Error(`테스트 서버 응답 오류 (${origin}, HTTP ${response.status})`)
    }
    await delay(150)
  }
  throw Error(`테스트 서버가 60초 안에 응답하지 않았습니다 (${origin})`)
}
