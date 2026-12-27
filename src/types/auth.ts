export interface AdminProfile {
  id: number
  username: string
  displayName: string
  role: string
}

/** POST /admin/auth/login 返回值 */
export interface AdminLoginResponse {
  token: string
  tokenType: string
  expiresAt: string
  admin: AdminProfile
}

/** 保存在当前标签页 sessionStorage 中的管理员会话 */
export interface AdminSession {
  token: string
  tokenType: string
  expiresAt: string
  admin: AdminProfile
}

export interface AdminLoginPayload {
  username: string
  password: string
}
