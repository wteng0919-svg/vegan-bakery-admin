export type Channel = 'local' | 'express'
export type Fulfillment = 'pickup' | 'local_delivery' | 'express'
export type ProductCategory = 'cake' | 'dessert' | 'bakery'

export const CHANNELS: readonly Channel[] = ['local', 'express']
export const FULFILLMENTS: readonly Fulfillment[] = ['pickup', 'local_delivery', 'express']

export interface CustomizationChoice {
  value: string
  label: string
  priceDeltaCents: number
  hint?: string | null
}

export interface CustomizationOption {
  id: string
  type: 'text' | 'choice' | string
  label: string
  group: string
  helpText?: string | null
  required: boolean
  maxLength?: number | null
  placeholder?: string | null
  defaultValue: string
  choices?: CustomizationChoice[] | null
}

export interface ProductSku {
  id: string
  code: string
  specLabel: string
  priceCents: number
  imageKey: string
  fulfillments: Fulfillment[]
  maxPerOrder: number
  customizations: CustomizationOption[]
  /** 仅后台接口返回（response_model_exclude_none 下未下架/未返回时可能缺省） */
  isActive?: boolean | null
}

export interface Product {
  id: string
  slug: string
  name: string
  category: ProductCategory | string
  tagline: string
  description: string
  story: string
  ingredients: string[]
  allergens: string[]
  storage: string
  shelfLife: string
  leadTimeDays: number
  badge?: string | null
  channels: Channel[]
  imageKey: string
  highlights: string[]
  demoNote?: string | null
  isActive?: boolean | null
  skus: ProductSku[]
}

/** PATCH /admin/products/{productId}：只提交发生变化的字段，badge 清空时传 null */
export interface ProductUpdatePayload {
  name?: string
  tagline?: string
  description?: string
  story?: string
  storage?: string
  shelfLife?: string
  leadTimeDays?: number
  badge?: string | null
  isActive?: boolean
  channels?: Channel[]
}

/** PATCH /admin/skus/{skuId}：只提交发生变化的字段 */
export interface SkuUpdatePayload {
  specLabel?: string
  priceCents?: number
  maxPerOrder?: number
  isActive?: boolean
  fulfillments?: Fulfillment[]
}
