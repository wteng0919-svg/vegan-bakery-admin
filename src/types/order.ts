import type { Channel, Fulfillment } from './catalog'

export type PaymentStatus = 'unpaid' | 'paid' | 'refunding' | 'refunded'
export type ProductionStatus = 'pending' | 'in_progress' | 'ready' | 'cancelled' | 'not_applicable'
export type FulfillmentStatus =
  | 'unfulfilled'
  | 'ready_for_pickup'
  | 'out_for_delivery'
  | 'shipped'
  | 'completed'
  | 'cancelled'
export type CancelReason = 'customer' | 'expired' | string

export interface OrderContact {
  name: string
  phone: string
}

export interface ResolvedCustomization {
  optionId: string
  label: string
  value: string
  displayValue: string
  priceDeltaCents: number
}

/** 下单时的商品行快照 */
export interface OrderLine {
  skuId: string
  productSlug: string
  productName: string
  skuLabel: string
  imageKey: string
  /** 下单时主图 URL 快照（旧订单无此字段 / null，回退 imageKey 插画） */
  imageUrl?: string | null
  quantity: number
  basePriceCents: number
  unitPriceCents: number
  lineTotalCents: number
  customizations: ResolvedCustomization[]
  customSummary: string[]
}

export interface OrderAmounts {
  itemsSubtotalCents: number
  customizationTotalCents: number
  shippingFeeCents: number
  shippingLabel: string
  discountCents: number
  discountLabel?: string | null
  totalCents: number
}

export interface FulfillmentInfo {
  channel: Channel | string
  fulfillment: Fulfillment | string
  label: string
  slotId?: string | null
  date?: string | null
  dateLabel?: string | null
  timeLabel?: string | null
  regionId?: string | null
  regionName?: string | null
  storeName?: string | null
  storeAddress?: string | null
  addressText?: string | null
  shipNote?: string | null
}

export interface OrderEvent {
  id: number
  eventType: string
  actorType: string
  actorId?: string | null
  payload?: Record<string, unknown> | null
  createdAt: string
}

export interface OrderBase {
  orderNo: string
  channel: Channel | string
  fulfillment: Fulfillment | string
  paymentStatus: PaymentStatus | string
  productionStatus: ProductionStatus | string
  fulfillmentStatus: FulfillmentStatus | string
  items: OrderLine[]
  amounts: OrderAmounts
  contact: OrderContact
  fulfillmentInfo: FulfillmentInfo
  cancelPolicy: string
  createdAt: string
  updatedAt: string
  paidAt?: string | null
  cancelledAt?: string | null
  clientRequestId?: string | null
  reservationExpiresAt?: string | null
  cancelReason?: CancelReason | null
  shippedAt?: string | null
  completedAt?: string | null
  trackingCompany?: string | null
  trackingNo?: string | null
}

export interface AdminOrder extends OrderBase {
  customerId: string
  events: OrderEvent[]
}

export interface AdminOrderList {
  items: AdminOrder[]
  total: number
}

/** GET /admin/orders 支持的查询参数（全部 camelCase） */
export interface AdminOrderQuery {
  channel?: Channel
  fulfillment?: Fulfillment
  paymentStatus?: PaymentStatus
  productionStatus?: ProductionStatus
  fulfillmentStatus?: FulfillmentStatus
  limit?: number
  offset?: number
}

export type OrderTransitionField = 'productionStatus' | 'fulfillmentStatus'

/** POST /admin/orders/{orderNo}/transition 请求体 */
export interface OrderTransitionPayload {
  field: OrderTransitionField
  to: string
  trackingCompany?: string
  trackingNo?: string
  note?: string | null
}

/** POST /admin/orders/{orderNo}/refund（仅开发/测试环境模拟退款）返回值 */
export interface RefundProcessResponse {
  result: string
  orderNo: string
}
