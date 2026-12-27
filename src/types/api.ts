/** 后端统一错误结构：{ code, message, field, details } */
export interface ApiErrorPayload {
  code: string
  message: string
  field?: string | null
  details?: Record<string, unknown> | null
}

export interface UpdatedCountOut {
  updated: number
}

export type QueryPrimitive = string | number | boolean | null | undefined
export type QueryParams = Record<string, QueryPrimitive>
