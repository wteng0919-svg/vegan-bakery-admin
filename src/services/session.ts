import type { AdminProfile, AdminSession } from '@/types'

/**
 * 管理员会话只保存在当前标签页的 sessionStorage：
 * - 刷新当前标签页仍保持登录；
 * - 关闭标签页后由浏览器自动清除；
 * - 不写入 localStorage、URL 或日志。
 */
export const ADMIN_SESSION_KEY = 'suyu-admin.session.v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseAdminProfile(value: unknown): AdminProfile | null {
  if (!isRecord(value)) return null
  const { id, username, displayName, role } = value
  if (typeof id !== 'number' || !Number.isFinite(id)) return null
  if (typeof username !== 'string' || !username) return null
  if (typeof displayName !== 'string' || typeof role !== 'string') return null
  return { id, username, displayName, role }
}

function parseSession(raw: unknown): AdminSession | null {
  if (!isRecord(raw)) return null
  const { token, tokenType, expiresAt, admin } = raw
  if (typeof token !== 'string' || token.length < 10) return null
  if (tokenType !== 'Bearer') return null
  if (typeof expiresAt !== 'string' || Number.isNaN(Date.parse(expiresAt))) return null
  const profile = parseAdminProfile(admin)
  if (!profile) return null
  return { token, tokenType, expiresAt, admin: profile }
}

function getSessionStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export function readStoredSession(): AdminSession | null {
  const storage = getSessionStorage()
  if (!storage) return null
  try {
    const raw = storage.getItem(ADMIN_SESSION_KEY)
    if (!raw) return null
    const parsed = parseSession(JSON.parse(raw) as unknown)
    if (!parsed) {
      storage.removeItem(ADMIN_SESSION_KEY)
      return null
    }
    return parsed
  } catch {
    try {
      storage.removeItem(ADMIN_SESSION_KEY)
    } catch {
      // 存储不可用时忽略
    }
    return null
  }
}

export function writeStoredSession(session: AdminSession): void {
  const storage = getSessionStorage()
  if (!storage) return
  try {
    storage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session))
  } catch {
    // 存储空间不足或隐私模式禁用时，至少保留内存中的会话
  }
}

export function clearStoredSession(): void {
  const storage = getSessionStorage()
  if (!storage) return
  try {
    storage.removeItem(ADMIN_SESSION_KEY)
  } catch {
    // ignore
  }
}

export function isSessionExpired(session: AdminSession, nowMs: number = Date.now()): boolean {
  const expires = Date.parse(session.expiresAt)
  return !Number.isFinite(expires) || expires <= nowMs
}
