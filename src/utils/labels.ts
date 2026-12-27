import type {
  Channel,
  CustomizationGroup,
  Fulfillment,
  FulfillmentStatus,
  PaymentStatus,
  ProductionStatus,
} from '@/types'

export type StatusTone = 'muted' | 'warn' | 'accent' | 'success' | 'info' | 'danger'

export interface StatusMeta {
  label: string
  tone: StatusTone
}

export interface LabelOption<T extends string> {
  value: T
  label: string
}

export const CHANNEL_OPTIONS: { value: Channel; label: string }[] = [
  { value: 'local', label: '西安鲜作' },
  { value: 'express', label: '全国寄送' },
]

export const FULFILLMENT_OPTIONS: { value: Fulfillment; label: string; shortLabel: string }[] = [
  { value: 'pickup', label: '到店自取', shortLabel: '自取' },
  { value: 'local_delivery', label: '同城配送', shortLabel: '同城配送' },
  { value: 'express', label: '全国快递', shortLabel: '全国快递' },
]

export const CATEGORY_LABELS: Record<string, string> = {
  cake: '鲜作蛋糕',
  dessert: '轻盈甜点',
  bakery: '常温烘焙',
}

export const ROLE_LABELS: Record<string, string> = {
  admin: '管理员',
  owner: '店主',
  staff: '店员',
  operator: '运营',
}

export const CUSTOMIZATION_GROUP_OPTIONS: { value: CustomizationGroup; label: string }[] = [
  { value: 'cake', label: '蛋糕定制' },
  { value: 'gift', label: '礼品包装' },
  { value: 'service', label: '服务' },
  { value: 'note', label: '备注留言' },
]

export function getCustomizationGroupLabel(value: string): string {
  return CUSTOMIZATION_GROUP_OPTIONS.find((option) => option.value === value)?.label ?? value ?? '—'
}

export const PAYMENT_STATUS_OPTIONS: LabelOption<PaymentStatus>[] = [
  { value: 'unpaid', label: '待支付' },
  { value: 'paid', label: '已支付' },
  { value: 'refunding', label: '退款处理中' },
  { value: 'refunded', label: '已退款' },
]

export const PRODUCTION_STATUS_OPTIONS: LabelOption<ProductionStatus>[] = [
  { value: 'pending', label: '待制作' },
  { value: 'in_progress', label: '制作中' },
  { value: 'ready', label: '已备好' },
  { value: 'not_applicable', label: '无需制作' },
  { value: 'cancelled', label: '已取消' },
]

export const FULFILLMENT_STATUS_OPTIONS: LabelOption<FulfillmentStatus>[] = [
  { value: 'unfulfilled', label: '待履约' },
  { value: 'ready_for_pickup', label: '待取货' },
  { value: 'out_for_delivery', label: '配送中' },
  { value: 'shipped', label: '已发货' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
]

const PAYMENT_META: Record<string, StatusMeta> = {
  unpaid: { label: '待支付', tone: 'warn' },
  paid: { label: '已支付', tone: 'success' },
  refunding: { label: '退款处理中', tone: 'danger' },
  refunded: { label: '已退款', tone: 'muted' },
}

const PRODUCTION_META: Record<string, StatusMeta> = {
  pending: { label: '待制作', tone: 'warn' },
  in_progress: { label: '制作中', tone: 'accent' },
  ready: { label: '已备好', tone: 'success' },
  not_applicable: { label: '无需制作', tone: 'muted' },
  cancelled: { label: '已取消', tone: 'muted' },
}

const FULFILLMENT_STATUS_META: Record<string, StatusMeta> = {
  unfulfilled: { label: '待履约', tone: 'warn' },
  ready_for_pickup: { label: '待取货', tone: 'info' },
  out_for_delivery: { label: '配送中', tone: 'accent' },
  shipped: { label: '已发货', tone: 'accent' },
  completed: { label: '已完成', tone: 'success' },
  cancelled: { label: '已取消', tone: 'muted' },
}

function metaOrRaw(map: Record<string, StatusMeta>, value: string): StatusMeta {
  return map[value] ?? { label: value || '未知', tone: 'muted' }
}

export function getPaymentMeta(status: PaymentStatus | string): StatusMeta {
  return metaOrRaw(PAYMENT_META, status)
}

export function getProductionMeta(status: ProductionStatus | string): StatusMeta {
  return metaOrRaw(PRODUCTION_META, status)
}

export function getFulfillmentStatusMeta(status: FulfillmentStatus | string): StatusMeta {
  return metaOrRaw(FULFILLMENT_STATUS_META, status)
}

export function getChannelLabel(value: Channel | string, short = false): string {
  if (value === 'local') return short ? '鲜作' : '西安鲜作'
  if (value === 'express') return short ? '寄送' : '全国寄送'
  return value || '—'
}

export function getFulfillmentLabel(value: Fulfillment | string, short = false): string {
  const match = FULFILLMENT_OPTIONS.find((option) => option.value === value)
  if (!match) return value || '—'
  return short ? match.shortLabel : match.label
}

export function getCategoryLabel(value: string): string {
  return CATEGORY_LABELS[value] ?? value ?? '—'
}

export function getRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role ?? '管理员'
}

export function getCancelReasonLabel(reason: string | null | undefined): string {
  if (!reason) return '未记录原因'
  if (reason === 'customer') return '顾客主动取消'
  if (reason === 'expired') return '超时未支付，系统自动取消'
  return reason
}

/** 通道 ↔ 履约方式匹配规则（用于表单校验与提醒） */
export function isFulfillmentAllowedForChannel(
  channel: Channel,
  fulfillment: Fulfillment,
): boolean {
  if (channel === 'express') return fulfillment === 'express'
  return fulfillment === 'pickup' || fulfillment === 'local_delivery'
}

/** 一个履约方式对应的销售通道 */
export function channelForFulfillment(fulfillment: Fulfillment): Channel {
  return fulfillment === 'express' ? 'express' : 'local'
}
