import type {
  Inventory,
  InventoryUpsertPayload,
  QueryParams,
  SkuDailyCapacity,
  SkuDailyCapacityQuery,
  SkuDailyCapacityUpsertPayload,
  SlotCapacity,
  SlotCapacityQuery,
  SlotCapacityUpsertPayload,
  UpdatedCountOut,
} from '@/types'
import { httpRequest } from './http'

/** GET /admin/capacities/slots?dateFrom=&dateTo=&fulfillment= */
export function fetchSlotCapacities(
  params: SlotCapacityQuery,
  signal?: AbortSignal,
): Promise<SlotCapacity[]> {
  const query: QueryParams = {
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    fulfillment: params.fulfillment,
  }
  return httpRequest<SlotCapacity[]>('/admin/capacities/slots', { method: 'GET', query, signal })
}

/** PUT /admin/capacities/slots：按日期区间批量设置时段容量 */
export function updateSlotCapacities(
  payload: SlotCapacityUpsertPayload,
  signal?: AbortSignal,
): Promise<UpdatedCountOut> {
  return httpRequest<UpdatedCountOut>('/admin/capacities/slots', {
    method: 'PUT',
    body: payload,
    signal,
  })
}

/** GET /admin/capacities/sku-daily?dateFrom=&dateTo=&skuId= */
export function fetchSkuDailyCapacities(
  params: SkuDailyCapacityQuery,
  signal?: AbortSignal,
): Promise<SkuDailyCapacity[]> {
  const query: QueryParams = {
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    skuId: params.skuId,
  }
  return httpRequest<SkuDailyCapacity[]>('/admin/capacities/sku-daily', {
    method: 'GET',
    query,
    signal,
  })
}

/** PUT /admin/capacities/sku-daily：按日期区间批量设置 SKU 日产能 */
export function updateSkuDailyCapacities(
  payload: SkuDailyCapacityUpsertPayload,
  signal?: AbortSignal,
): Promise<UpdatedCountOut> {
  return httpRequest<UpdatedCountOut>('/admin/capacities/sku-daily', {
    method: 'PUT',
    body: payload,
    signal,
  })
}

/** GET /admin/inventory/{skuId} */
export function fetchInventory(skuId: string, signal?: AbortSignal): Promise<Inventory> {
  return httpRequest<Inventory>(`/admin/inventory/${encodeURIComponent(skuId)}`, {
    method: 'GET',
    signal,
  })
}

/** PUT /admin/inventory/{skuId}：设置可售库存（stockQuantity） */
export function updateInventory(
  skuId: string,
  payload: InventoryUpsertPayload,
  signal?: AbortSignal,
): Promise<Inventory> {
  return httpRequest<Inventory>(`/admin/inventory/${encodeURIComponent(skuId)}`, {
    method: 'PUT',
    body: payload,
    signal,
  })
}
