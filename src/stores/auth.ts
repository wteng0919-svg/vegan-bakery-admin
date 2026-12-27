import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import type { AdminSession } from '@/types'
import { fetchCurrentAdmin, loginAdmin } from '@/services/authService'
import { getAdminErrorMessage, isAdminApiError } from '@/services/http'
import {
  clearStoredSession,
  isSessionExpired,
  readStoredSession,
  writeStoredSession,
} from '@/services/session'

export const useAuthStore = defineStore('auth', () => {
  const session = ref<AdminSession | null>(readStoredSession())
  const verified = ref(false)
  const validationWarning = ref('')
  let validating: Promise<boolean> | null = null

  const admin = computed(() => session.value?.admin ?? null)
  const hasSession = computed(() => session.value !== null)
  /** 优先显示 displayName，没有时退回 username */
  const adminName = computed(
    () => session.value?.admin.displayName || session.value?.admin.username || '管理员',
  )

  function clearLocal(): void {
    session.value = null
    verified.value = false
    validationWarning.value = ''
    clearStoredSession()
  }

  async function login(username: string, password: string): Promise<AdminSession> {
    const response = await loginAdmin({ username, password })
    const next: AdminSession = {
      token: response.token,
      tokenType: response.tokenType || 'Bearer',
      expiresAt: response.expiresAt,
      admin: response.admin,
    }
    writeStoredSession(next)
    session.value = next
    verified.value = false
    validationWarning.value = ''
    return next
  }

  /**
   * 应用启动或存在会话时调用 GET /admin/me 校验。
   * - 过期 / 401 / 身份不匹配：清除会话并返回 false；
   * - 网络或服务暂时不可用：不清除会话，允许进入页面外壳并展示错误状态；
   * - 已校验且在有效期内：直接返回 true。
   */
  async function ensureValidated(): Promise<boolean> {
    const current = session.value
    if (!current) return false
    if (isSessionExpired(current)) {
      clearLocal()
      return false
    }
    if (verified.value) return true
    if (validating) return validating

    validating = (async () => {
      try {
        const me = await fetchCurrentAdmin()
        const latest = session.value
        if (!latest || latest.token !== current.token) return false
        if (me.id !== latest.admin.id || me.username !== latest.admin.username) {
          // 令牌身份与本地保存的管理员身份不一致：清除会话
          clearLocal()
          return false
        }
        const updated: AdminSession = {
          ...latest,
          admin: {
            id: me.id,
            username: me.username,
            displayName: me.displayName,
            role: me.role,
          },
        }
        writeStoredSession(updated)
        session.value = updated
        verified.value = true
        validationWarning.value = ''
        return true
      } catch (error) {
        if (isAdminApiError(error) && error.code === 'UNAUTHORIZED') {
          clearLocal()
          return false
        }
        if (isAdminApiError(error) && error.code === 'ABORTED') {
          return session.value !== null && !isSessionExpired(session.value)
        }
        validationWarning.value = getAdminErrorMessage(error, '暂时无法校验登录状态')
        verified.value = false
        return true
      } finally {
        validating = null
      }
    })()

    return validating
  }

  return {
    session,
    admin,
    hasSession,
    adminName,
    verified,
    validationWarning,
    login,
    ensureValidated,
    clearLocal,
  }
})
