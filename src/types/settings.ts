/* 经营设置接口类型（字段与后端 camelCase 一致） */

export interface StoreSettings {
  id: string
  name: string
  address: string
  hours: string
  phone: string
  closedNote: string
  cityLabel: string
}

/** PATCH /admin/settings/store：只提交发生变化的字段；不提交 id */
export interface StoreUpdatePayload {
  name?: string
  address?: string
  hours?: string
  phone?: string
  closedNote?: string
  cityLabel?: string
}

export interface DeliveryRegionSettings {
  id: string
  name: string
  shortName: string
  description: string
  feeCents: number
  capacityReduction: number
  sortOrder: number
  isActive: boolean
}

/** POST /admin/settings/delivery-regions */
export interface DeliveryRegionCreatePayload {
  id: string
  name: string
  shortName: string
  description?: string
  feeCents: number
  capacityReduction?: number
  sortOrder?: number
  isActive?: boolean
}

/** PATCH /admin/settings/delivery-regions/{regionId}：不发送 id */
export interface DeliveryRegionUpdatePayload {
  name?: string
  shortName?: string
  description?: string
  feeCents?: number
  capacityReduction?: number
  sortOrder?: number
  isActive?: boolean
}

export interface ExpressSettings {
  shippingFeeCents: number
  shippingLabel: string
  feeNote: string
  shipNote: string
  provinces: string[]
  /** 系统支持的全部省份，只读 */
  availableProvinces: string[]
}

/** PATCH /admin/settings/express：只提交发生变化的字段；不提交 availableProvinces */
export interface ExpressUpdatePayload {
  shippingFeeCents?: number
  shippingLabel?: string
  feeNote?: string
  shipNote?: string
  provinces?: string[]
}

export type PromotionChannel = 'local' | 'express'

export interface PromotionSettings {
  channel: string
  label: string
  thresholdCents: number
  discountCents: number
  isActive: boolean
}

/** PATCH /admin/settings/promotions/{channel} */
export interface PromotionUpdatePayload {
  label?: string
  thresholdCents?: number
  discountCents?: number
  isActive?: boolean
}

export interface CancellationSettings {
  short: string
  full: string
}

/** PATCH /admin/settings/cancellation */
export interface CancellationUpdatePayload {
  short?: string
  full?: string
}
