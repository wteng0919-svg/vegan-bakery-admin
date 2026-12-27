import type {
  AdminOrder,
  AdminOrderList,
  AdminOrderQuery,
  OrderTransitionPayload,
  QueryParams,
  RefundProcessResponse,
} from '@/types'
import { httpRequest } from './http'

/** GET /admin/orders：只传后端支持的筛选与分页参数 */
export function fetchAdminOrders(
  params: AdminOrderQuery,
  signal?: AbortSignal,
): Promise<AdminOrderList> {
  const query: QueryParams = {
    channel: params.channel,
    fulfillment: params.fulfillment,
    paymentStatus: params.paymentStatus,
    productionStatus: params.productionStatus,
    fulfillmentStatus: params.fulfillmentStatus,
    limit: params.limit,
    offset: params.offset,
  }
  return httpRequest<AdminOrderList>('/admin/orders', { method: 'GET', query, signal })
}

/** GET /admin/orders/{orderNo} */
export function fetchAdminOrder(orderNo: string, signal?: AbortSignal): Promise<AdminOrder> {
  return httpRequest<AdminOrder>(`/admin/orders/${encodeURIComponent(orderNo)}`, {
    method: 'GET',
    signal,
  })
}

/** POST /admin/orders/{orderNo}/transition：返回更新后的完整订单（含 events） */
export function transitionAdminOrder(
  orderNo: string,
  payload: OrderTransitionPayload,
  signal?: AbortSignal,
): Promise<AdminOrder> {
  return httpRequest<AdminOrder>(
    `/admin/orders/${encodeURIComponent(orderNo)}/transition`,
    { method: 'POST', body: payload, signal },
  )
}

/** POST /admin/orders/{orderNo}/refund：仅开发/测试环境模拟退款 */
export function processMockRefund(
  orderNo: string,
  signal?: AbortSignal,
): Promise<RefundProcessResponse> {
  return httpRequest<RefundProcessResponse>(
    `/admin/orders/${encodeURIComponent(orderNo)}/refund`,
    { method: 'POST', body: {}, signal },
  )
}
