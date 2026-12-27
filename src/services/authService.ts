import type { AdminLoginPayload, AdminLoginResponse, AdminProfile } from '@/types'
import { httpRequest } from './http'

/** POST /admin/auth/login —— 独立管理员认证，不携带旧令牌、不触发全局 401 跳转 */
export function loginAdmin(
  payload: AdminLoginPayload,
  signal?: AbortSignal,
): Promise<AdminLoginResponse> {
  return httpRequest<AdminLoginResponse>('/admin/auth/login', {
    method: 'POST',
    body: payload,
    signal,
    auth: false,
    suppressUnauthorizedHandler: true,
  })
}

/** GET /admin/me —— 校验当前管理员令牌与身份 */
export function fetchCurrentAdmin(signal?: AbortSignal): Promise<AdminProfile> {
  return httpRequest<AdminProfile>('/admin/me', { method: 'GET', signal })
}
