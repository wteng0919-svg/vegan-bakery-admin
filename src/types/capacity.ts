import type { Fulfillment } from './catalog'

export interface SlotCapacity {
  id: number
  slotDate: string
  fulfillment: Fulfillment
  startTime: string
  endTime: string
  capacity: number
  reservedQuantity: number
  confirmedQuantity: number
  isClosed: boolean
  reason?: string | null
}

export interface SlotCapacityQuery {
  dateFrom: string
  dateTo: string
  fulfillment?: Fulfillment
}

/** PUT /admin/capacities/slots 请求体 */
export interface SlotCapacityUpsertPayload {
  dateFrom: string
  dateTo: string
  fulfillment: Fulfillment
  startTime: string
  endTime: string
  capacity: number
  isClosed: boolean
  reason?: string | null
}

export interface SkuDailyCapacity {
  id: number
  capacityDate: string
  skuId: string
  fulfillment: Fulfillment
  totalQuantity: number
  reservedQuantity: number
  confirmedQuantity: number
  isClosed: boolean
  reason?: string | null
}

export interface SkuDailyCapacityQuery {
  dateFrom: string
  dateTo: string
  skuId?: string
}

/** PUT /admin/capacities/sku-daily 请求体 */
export interface SkuDailyCapacityUpsertPayload {
  dateFrom: string
  dateTo: string
  skuId: string
  fulfillment: Fulfillment
  totalQuantity: number
  isClosed: boolean
  reason?: string | null
}

export interface Inventory {
  skuId: string
  stockQuantity: number
  reservedQuantity: number
  soldQuantity: number
}

/** PUT /admin/inventory/{skuId} 请求体 */
export interface InventoryUpsertPayload {
  stockQuantity: number
}
