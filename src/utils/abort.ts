export interface LatestRequestToken {
  signal: AbortSignal
  /** 当前请求是否仍是最新一次（晚回来的旧响应不能回写界面） */
  isLatest: () => boolean
}

export interface LatestRequestGate {
  begin: () => LatestRequestToken
  /** 取消进行中的请求并让所有旧响应失效（卸载时调用） */
  cancel: () => void
}

/**
 * 为同一数据源创建「只接受最新响应」的请求闸门：
 * 每次 begin() 会自动中止上一次请求并分配新序号。
 */
export function createLatestGate(): LatestRequestGate {
  let sequence = 0
  let controller: AbortController | null = null

  return {
    begin(): LatestRequestToken {
      controller?.abort()
      controller = new AbortController()
      const id = ++sequence
      return {
        signal: controller.signal,
        isLatest: () => id === sequence && !controller?.signal.aborted,
      }
    },
    cancel(): void {
      sequence += 1
      controller?.abort()
      controller = null
    },
  }
}
