import type {
  AdminOrderQuery,
  Channel,
  Fulfillment,
  FulfillmentStatus,
  PaymentStatus,
  ProductionStatus,
} from '@/types'

export interface OrderFilters {
  channel?: Channel
  fulfillment?: Fulfillment
  paymentStatus?: PaymentStatus
  productionStatus?: ProductionStatus
  fulfillmentStatus?: FulfillmentStatus
}

export interface OrderListQueryState {
  filters: OrderFilters
  limit: number
  offset: number
}

export const DEFAULT_ORDER_LIMIT = 10
export const ORDER_PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const

export interface QuickView {
  key: string
  label: string
  description: string
  /** 真实映射到 GET /admin/orders 的查询参数组合 */
  filters: OrderFilters
}

export const QUICK_VIEWS: QuickView[] = [
  {
    key: 'all',
    label: '全部',
    description: '不限制支付、制作与履约状态',
    filters: {},
  },
  {
    key: 'to-produce',
    label: '待制作',
    description: '已支付 · 待制作 · 待履约',
    filters: { paymentStatus: 'paid', productionStatus: 'pending', fulfillmentStatus: 'unfulfilled' },
  },
  {
    key: 'in-progress',
    label: '制作中',
    description: '已支付 · 制作中',
    filters: { paymentStatus: 'paid', productionStatus: 'in_progress' },
  },
  {
    key: 'to-fulfill',
    label: '待履约',
    description: '已支付 · 已备好 · 待履约',
    filters: { paymentStatus: 'paid', productionStatus: 'ready', fulfillmentStatus: 'unfulfilled' },
  },
  {
    key: 'refunding',
    label: '待退款',
    description: '支付状态为退款处理中',
    filters: { paymentStatus: 'refunding' },
  },
]

const CHANNEL_VALUES: readonly string[] = ['local', 'express']
const FULFILLMENT_VALUES: readonly string[] = ['pickup', 'local_delivery', 'express']
const PAYMENT_VALUES: readonly string[] = ['unpaid', 'paid', 'refunding', 'refunded']
const PRODUCTION_VALUES: readonly string[] = [
  'pending',
  'in_progress',
  'ready',
  'cancelled',
  'not_applicable',
]
const FULFILLMENT_STATUS_VALUES: readonly string[] = [
  'unfulfilled',
  'ready_for_pickup',
  'out_for_delivery',
  'shipped',
  'completed',
  'cancelled',
]

function firstQueryValue(value: unknown): string | null {
  if (Array.isArray(value)) {
    const first = value.find((item) => typeof item === 'string' && item.length > 0)
    return typeof first === 'string' ? first : null
  }
  return typeof value === 'string' && value.length > 0 ? value : null
}

function isOneOf<T extends string>(values: readonly string[], value: string | null): value is T {
  return value !== null && values.includes(value)
}

/** 从路由 query 解析筛选/分页；非法或后端不支持的值忽略，使用安全默认值 */
export function parseOrderListQuery(query: Record<string, unknown>): OrderListQueryState {
  const filters: OrderFilters = {}

  const channel = firstQueryValue(query.channel)
  if (isOneOf<Channel>(CHANNEL_VALUES, channel)) filters.channel = channel

  const fulfillment = firstQueryValue(query.fulfillment)
  if (isOneOf<Fulfillment>(FULFILLMENT_VALUES, fulfillment)) filters.fulfillment = fulfillment

  const paymentStatus = firstQueryValue(query.paymentStatus)
  if (isOneOf<PaymentStatus>(PAYMENT_VALUES, paymentStatus)) filters.paymentStatus = paymentStatus

  const productionStatus = firstQueryValue(query.productionStatus)
  if (isOneOf<ProductionStatus>(PRODUCTION_VALUES, productionStatus)) {
    filters.productionStatus = productionStatus
  }

  const fulfillmentStatus = firstQueryValue(query.fulfillmentStatus)
  if (isOneOf<FulfillmentStatus>(FULFILLMENT_STATUS_VALUES, fulfillmentStatus)) {
    filters.fulfillmentStatus = fulfillmentStatus
  }

  const limitRaw = firstQueryValue(query.limit)
  const limitNumber = limitRaw === null ? Number.NaN : Number(limitRaw)
  const limit =
    Number.isInteger(limitNumber) && limitNumber >= 1 && limitNumber <= 100
      ? limitNumber
      : DEFAULT_ORDER_LIMIT

  const offsetRaw = firstQueryValue(query.offset)
  const offsetNumber = offsetRaw === null ? Number.NaN : Number(offsetRaw)
  const offset =
    Number.isInteger(offsetNumber) && offsetNumber >= 0 && offsetNumber <= 1_000_000
      ? offsetNumber
      : 0

  return { filters, limit, offset }
}

/** 生成写回路由的 query（camelCase，与后端一致）；offset/limit 始终显式写入便于刷新恢复 */
export function buildOrderRouteQuery(state: OrderListQueryState): Record<string, string> {
  const query: Record<string, string> = {}
  const { filters } = state
  if (filters.channel) query.channel = filters.channel
  if (filters.fulfillment) query.fulfillment = filters.fulfillment
  if (filters.paymentStatus) query.paymentStatus = filters.paymentStatus
  if (filters.productionStatus) query.productionStatus = filters.productionStatus
  if (filters.fulfillmentStatus) query.fulfillmentStatus = filters.fulfillmentStatus
  query.limit = String(state.limit)
  query.offset = String(Math.max(0, Math.trunc(state.offset)))
  return query
}

export function toAdminOrderQuery(state: OrderListQueryState): AdminOrderQuery {
  return {
    ...state.filters,
    limit: state.limit,
    offset: state.offset,
  }
}

const FILTER_KEYS: (keyof OrderFilters)[] = [
  'channel',
  'fulfillment',
  'paymentStatus',
  'productionStatus',
  'fulfillmentStatus',
]

export function sameOrderFilters(a: OrderFilters, b: OrderFilters): boolean {
  return FILTER_KEYS.every((key) => (a[key] ?? undefined) === (b[key] ?? undefined))
}

export function hasActiveFilters(filters: OrderFilters): boolean {
  return FILTER_KEYS.some((key) => Boolean(filters[key]))
}

export function countActiveFilters(filters: OrderFilters): number {
  return FILTER_KEYS.filter((key) => Boolean(filters[key])).length
}

/** 当前筛选精确匹配哪个快捷视图；不匹配任何组合时返回 null（视为自定义筛选） */
export function getActiveQuickViewKey(filters: OrderFilters): string | null {
  const match = QUICK_VIEWS.find((view) => sameOrderFilters(view.filters, filters))
  return match ? match.key : null
}

export function getQuickViewByKey(key: string): QuickView | null {
  return QUICK_VIEWS.find((view) => view.key === key) ?? null
}

/** 用补丁更新筛选，键值为 undefined 表示清除该筛选 */
export function patchOrderFilters(
  current: OrderFilters,
  patch: Partial<Record<keyof OrderFilters, string | null | undefined>>,
): OrderFilters {
  const next: OrderFilters = { ...current }
  for (const key of FILTER_KEYS) {
    if (key in patch) {
      const value = patch[key]
      if (value === undefined || value === null || value === '') {
        delete next[key]
      } else {
        ;(next as Record<string, string | undefined>)[key] = value as string
      }
    }
  }
  return next
}

export function pageRangeText(offset: number, limit: number, total: number): string {
  if (total <= 0) return '共 0 笔'
  const from = Math.min(offset + 1, total)
  const to = Math.min(offset + limit, total)
  return `第 ${from}–${to} 笔，共 ${total} 笔`
}
