import type { ApiErrorPayload, QueryParams } from '@/types'
import { clearStoredSession, readStoredSession } from './session'

const DEFAULT_BASE_URL = '/api/v1'
export const DEFAULT_TIMEOUT_MS = 15_000
/** 图片上传等文件请求使用更长的超时时间 */
export const UPLOAD_TIMEOUT_MS = 60_000

function resolveBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL
  const base =
    typeof configured === 'string' && configured.trim() ? configured.trim() : DEFAULT_BASE_URL
  return base.replace(/\/+$/, '')
}

export const API_BASE_URL = resolveBaseUrl()

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface HttpRequestOptions {
  method?: HttpMethod
  body?: unknown
  query?: QueryParams
  /** 外部取消信号（切换筛选、离开页面时中止过期请求） */
  signal?: AbortSignal
  timeoutMs?: number
  /** 是否附带管理员 Bearer 令牌，默认 true；登录接口传 false */
  auth?: boolean
  /** 登录接口等场景不触发全局 401 会话结束 */
  suppressUnauthorizedHandler?: boolean
  headers?: Record<string, string>
}

/**
 * 统一的 API 错误：只保留可展示给用户的 message 与业务定位信息，
 * 不包含请求头、令牌、堆栈或 HTTP 细节。
 */
export class AdminApiError extends Error {
  readonly code: string
  readonly field?: string
  readonly details?: Record<string, unknown>
  readonly status: number

  constructor(
    code: string,
    message: string,
    options: { field?: string; details?: Record<string, unknown>; status?: number } = {},
  ) {
    super(message)
    this.name = 'AdminApiError'
    this.code = code
    this.field = options.field
    this.details = options.details
    this.status = options.status ?? 0
  }
}

export function isAdminApiError(error: unknown): error is AdminApiError {
  return error instanceof AdminApiError
}

export function isAbortedError(error: unknown): boolean {
  if (isAdminApiError(error)) return error.code === 'ABORTED'
  return error instanceof DOMException && error.name === 'AbortError'
}

/** 取可展示的错误文案；未知异常一律回退为中文提示，不暴露内部细节 */
export function getAdminErrorMessage(error: unknown, fallback = '操作没有成功，请稍后重试'): string {
  if (isAdminApiError(error)) return error.message || fallback
  return fallback
}

/* ----------------------------- 全局 401 处理 ----------------------------- */

type UnauthorizedHandler = () => void
let unauthorizedHandler: UnauthorizedHandler | null = null

/** 由应用入口注册：清除内存会话并跳转登录页 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler
}

function handleUnauthorized(requestToken: string | null): void {
  // 只有「当前存储的会话正是发起该请求所用的令牌」时才结束会话，
  // 避免旧令牌的迟到 401 清掉刚重新登录的新会话。
  if (!requestToken) return
  const stored = readStoredSession()
  if (!stored || stored.token !== requestToken) return
  clearStoredSession()
  unauthorizedHandler?.()
}

/* ----------------------------- 错误结构解析 ----------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasChinese(text: string): boolean {
  return /[\u3400-\u9fff]/.test(text)
}

function codeForStatus(status: number): string {
  if (status === 401) return 'UNAUTHORIZED'
  if (status === 403) return 'FORBIDDEN'
  if (status === 404) return 'NOT_FOUND'
  if (status === 405) return 'METHOD_NOT_ALLOWED'
  if (status === 409) return 'CONFLICT'
  if (status === 413) return 'FILE_TOO_LARGE'
  if (status === 422) return 'VALIDATION_ERROR'
  if (status >= 500) return 'INTERNAL_ERROR'
  return 'REQUEST_FAILED'
}

function fallbackMessageForStatus(status: number): string {
  if (status === 401) return '登录状态无效或已过期，请重新登录'
  if (status === 403) return '没有权限执行此操作'
  if (status === 404) return '请求的内容不存在或已被移除'
  if (status === 405) return '当前操作暂不支持'
  if (status === 409) return '当前状态已发生变化，请刷新后重试'
  if (status === 413) return '上传文件过大，请压缩后重试（后端默认上限 5MB）'
  if (status === 422) return '提交的内容不符合要求，请检查填写项'
  if (status >= 500) return '服务暂时不可用，请稍后重试'
  return '请求没有成功，请稍后重试'
}

function parseBackendError(payload: unknown): ApiErrorPayload | null {
  if (!isRecord(payload)) return null
  if (typeof payload.code !== 'string' || typeof payload.message !== 'string') return null
  const message = payload.message.trim()
  if (!payload.code || !message) return null
  return {
    code: payload.code,
    message,
    field: typeof payload.field === 'string' ? payload.field : undefined,
    details: isRecord(payload.details) ? payload.details : undefined,
  }
}

/** 兜底解析 FastAPI 默认校验错误 { detail: [...] }，不直接展示英文内部信息 */
function parseFastApiDetail(payload: unknown): { message?: string; field?: string } {
  if (!isRecord(payload) || !('detail' in payload)) return {}
  const detail = payload.detail
  if (typeof detail === 'string' && hasChinese(detail)) return { message: detail }
  if (Array.isArray(detail) && detail.length > 0 && isRecord(detail[0])) {
    const first = detail[0]
    const loc = Array.isArray(first.loc) ? first.loc.map(String) : []
    const field = [...loc]
      .reverse()
      .find(
        (part) => !/^\d+$/.test(part) && !['body', 'query', 'path', 'header'].includes(part),
      )
    if (typeof first.msg === 'string' && hasChinese(first.msg)) {
      return { message: first.msg, field }
    }
    return { field }
  }
  return {}
}

export function toAdminApiError(status: number, payload: unknown): AdminApiError {
  const fallbackCode = codeForStatus(status)
  const fallbackMessage = fallbackMessageForStatus(status)

  const backend = parseBackendError(payload)
  if (backend) {
    return new AdminApiError(backend.code || fallbackCode, backend.message || fallbackMessage, {
      status,
      field: backend.field ?? undefined,
      details: backend.details ?? undefined,
    })
  }

  const detail = parseFastApiDetail(payload)
  return new AdminApiError(fallbackCode, detail.message || fallbackMessage, {
    status,
    field: detail.field,
  })
}

/* ----------------------------- 请求实现 ----------------------------- */

function buildUrl(path: string, query?: QueryParams): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  let url = `${API_BASE_URL}${normalizedPath}`
  if (!query) return url
  const search = new URLSearchParams()
  for (const [key, raw] of Object.entries(query)) {
    if (raw === undefined || raw === null || raw === '') continue
    search.append(key, String(raw))
  }
  const queryString = search.toString()
  if (queryString) url += `${url.includes('?') ? '&' : '?'}${queryString}`
  return url
}

export async function httpRequest<T>(path: string, options: HttpRequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    query,
    signal,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    auth = true,
    suppressUnauthorizedHandler = false,
    headers,
  } = options

  const requestHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  }

  let requestToken: string | null = null
  if (auth) {
    requestToken = readStoredSession()?.token ?? null
    if (requestToken) requestHeaders.Authorization = `Bearer ${requestToken}`
  }

  let requestBody: BodyInit | undefined
  if (body !== undefined) {
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      // FormData：不设置 Content-Type / 不 JSON.stringify，让浏览器自动生成 multipart boundary
      delete requestHeaders['Content-Type']
      requestBody = body
    } else {
      requestHeaders['Content-Type'] = 'application/json'
      requestBody = JSON.stringify(body)
    }
  }

  const controller = new AbortController()
  let timedOut = false
  let abortedByCaller = false

  const onExternalAbort = (): void => {
    abortedByCaller = true
    controller.abort()
  }
  if (signal) {
    if (signal.aborted) {
      abortedByCaller = true
      controller.abort()
    } else {
      signal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  let response: Response
  let text = ''
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers: requestHeaders,
      body: requestBody,
      signal: controller.signal,
      cache: 'no-store',
    })
    text = await response.text()
  } catch {
    if (abortedByCaller) {
      throw new AdminApiError('ABORTED', '请求已取消', { status: 0 })
    }
    if (timedOut) {
      throw new AdminApiError('TIMEOUT', '请求超时，请稍后重试', { status: 0 })
    }
    throw new AdminApiError('NETWORK_ERROR', '无法连接服务器，请检查网络后重试', { status: 0 })
  } finally {
    clearTimeout(timeoutId)
    signal?.removeEventListener('abort', onExternalAbort)
  }

  let payload: unknown
  let parseFailed = false
  if (text) {
    try {
      payload = JSON.parse(text) as unknown
    } catch {
      parseFailed = true
    }
  }

  if (!response.ok) {
    const apiError = toAdminApiError(response.status, parseFailed ? null : payload)
    if (response.status === 401 && auth && !suppressUnauthorizedHandler) {
      handleUnauthorized(requestToken)
    }
    throw apiError
  }

  if (response.status === 204 || !text) return undefined as T
  if (parseFailed) {
    throw new AdminApiError('INVALID_RESPONSE', '服务返回了无法解析的数据，请稍后重试', {
      status: response.status,
    })
  }
  return payload as T
}
