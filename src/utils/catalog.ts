import type {
  AdminCategory,
  Channel,
  Fulfillment,
  Product,
  ProductSku,
} from '@/types'
import { channelForFulfillment, getChannelLabel, isFulfillmentAllowedForChannel } from './labels'
import { productImageUrl } from './assets'

/** 商品当前启用的 SKU 数量 */
export function countActiveSkus(product: Product): number {
  return (product.skus ?? []).filter((sku) => Boolean(sku.isActive)).length
}

/** 商品分类展示名：后端 categoryName 优先，其次后台分类列表，最后旧映射 */
export function getProductCategoryName(
  product: Product,
  categories?: AdminCategory[],
  fallback: (value: string) => string = (value) => value || '—',
): string {
  if (product.categoryName) return product.categoryName
  const match = categories?.find((category) => category.id === product.category)
  if (match) return match.name
  return fallback(product.category)
}

/** 后台当前是否认为该商品分类启用 */
export function isProductCategoryActive(
  product: Product,
  categories?: AdminCategory[],
): boolean {
  const match = categories?.find((category) => category.id === product.category)
  if (match) return match.isActive
  return product.categoryIsActive !== false
}

/**
 * 根据商品销售通道给出可选的履约方式：
 * local → pickup / local_delivery；express → express。
 */
export function availableFulfillmentsForChannels(channels: readonly Channel[]): Fulfillment[] {
  const result: Fulfillment[] = []
  if (channels.includes('local')) result.push('pickup', 'local_delivery')
  if (channels.includes('express')) result.push('express')
  return result
}

/**
 * 与后端 `_validate_sku_fulfillments` 一致：同一 SKU 的履约方式必须整体落在某一个商品通道的合法集合内
 * （不能把 pickup 与 express 混在同一个 SKU 上）。
 */
export function isSkuFulfillmentCompatibleWithChannels(
  fulfillments: readonly Fulfillment[],
  channels: readonly Channel[],
): boolean {
  if (fulfillments.length === 0 || channels.length === 0) return false
  return channels.some((channel) =>
    fulfillments.every((fulfillment) => isFulfillmentAllowedForChannel(channel, fulfillment)),
  )
}

/** 履约方式固定展示顺序 */
export function orderFulfillments(list: readonly Fulfillment[]): Fulfillment[] {
  return (['pickup', 'local_delivery', 'express'] as Fulfillment[]).filter((item) =>
    list.includes(item),
  )
}

export interface ProductReadinessItem {
  key: 'category' | 'skus' | 'channels' | 'images'
  label: string
  ok: boolean
  /** 是否是硬性上架阻塞项（图片只是建议项） */
  blocking: boolean
  detail: string
}

export interface ProductReadiness {
  /** 后端是否允许上架（仅硬性条件） */
  ready: boolean
  /** 新商品草稿是否已准备完整（含图片建议） */
  complete: boolean
  items: ProductReadinessItem[]
  blockers: string[]
}

/**
 * 上架准备检查：只做前端提示，最终以后端校验为准。
 * 硬性条件：分类启用、至少一个启用 SKU、销售通道与启用 SKU 履约方式匹配。
 * 图片缺失不会阻止上架，但会提示上架前建议上传。
 */
export function buildProductReadiness(
  product: Product,
  categories?: AdminCategory[],
): ProductReadiness {
  const items: ProductReadinessItem[] = []
  const blockers: string[] = []

  const categoryActive = isProductCategoryActive(product, categories)
  const categoryName =
    getProductCategoryName(product, categories) || product.category || '未设置'
  items.push({
    key: 'category',
    label: categoryActive ? '分类已启用' : '分类已停用',
    ok: categoryActive,
    blocking: true,
    detail: categoryActive
      ? `所属分类「${categoryName}」当前启用`
      : `所属分类「${categoryName}」已停用，请到「商品分类」启用或改选启用分类`,
  })
  if (!categoryActive) {
    blockers.push(`所属分类「${categoryName}」已停用，请先到「商品分类」启用或改选启用分类`)
  }

  const activeSkus = (product.skus ?? []).filter((sku) => Boolean(sku.isActive))
  const skuOk = activeSkus.length > 0
  items.push({
    key: 'skus',
    label: skuOk ? `启用 SKU ${activeSkus.length} 个` : '暂无启用 SKU',
    ok: skuOk,
    blocking: true,
    detail: skuOk
      ? `${activeSkus.length} 个启用的 SKU 可售`
      : '至少需要新增一个 SKU 并保持启用状态才能上架',
  })
  if (!skuOk) {
    blockers.push('还没有启用的 SKU，请先点击「新增 SKU」或在 SKU 行启用已有规格')
  }

  const channels = product.channels ?? []
  const incompatible: string[] = []
  if (channels.length === 0) {
    blockers.push('尚未配置销售通道，请先编辑商品勾选至少一个销售通道')
  } else {
    for (const sku of activeSkus) {
      if (!isSkuFulfillmentCompatibleWithChannels(sku.fulfillments, channels)) {
        incompatible.push(sku.specLabel || sku.code || sku.id)
      }
    }
    if (incompatible.length > 0) {
      blockers.push(
        `SKU「${incompatible.join('、')}」的履约方式与销售通道不匹配（鲜作 local ↔ pickup/local_delivery；寄送 express ↔ express），请调整 SKU 履约方式或商品销售通道`,
      )
    }
  }
  const channelsOk = channels.length > 0 && incompatible.length === 0
  const channelsLabel =
    channels.length === 0
      ? '未配置销售通道'
      : channels.map((channel) => getChannelLabel(channel)).join('、')
  items.push({
    key: 'channels',
    label: channelsOk
      ? activeSkus.length > 0
        ? '销售通道匹配'
        : '销售通道已配置'
      : '销售通道需调整',
    ok: channelsOk,
    blocking: true,
    detail:
      channels.length === 0
        ? '未配置销售通道，请编辑商品至少勾选一个销售通道'
        : incompatible.length > 0
          ? `启用 SKU「${incompatible.join('、')}」的履约方式与销售通道「${channelsLabel}」不匹配，请编辑 SKU 或商品销售通道`
          : activeSkus.length > 0
            ? `销售通道「${channelsLabel}」与启用 SKU 的履约方式匹配`
            : `销售通道「${channelsLabel}」已配置；新增启用 SKU 后需保持履约方式匹配`,
  })

  const imageCount = product.images?.length ?? 0
  const legacyIllustration = productImageUrl(product.imageKey)
  const imageOk = imageCount > 0 || Boolean(legacyIllustration)
  items.push({
    key: 'images',
    label: imageCount > 0 ? `展示图片 ${imageCount} 张` : imageOk ? '内置演示插画' : '暂无商品图片',
    ok: imageOk,
    blocking: false,
    detail:
      imageCount > 0
        ? `已有 ${imageCount} 张真实展示图片`
        : legacyIllustration
          ? '旧款使用内置演示插画，可上传真实图片替换'
          : '暂无图片，将使用品牌占位图；上架前建议上传真实商品图片',
  })

  return {
    ready: blockers.length === 0,
    complete: items.every((item) => item.ok),
    items,
    blockers,
  }
}

/** 新增 / 启用 SKU 后提示下一步：不自动替用户改产能或库存 */
export function buildSkuNextStepHint(product: Product, sku: ProductSku): string {
  const parts: string[] = []
  const hasLocal = sku.fulfillments.some(
    (fulfillment) => channelForFulfillment(fulfillment) === 'local',
  )
  const hasExpress = sku.fulfillments.includes('express')
  const trackInventory = Boolean(sku.trackInventory)

  if (hasLocal) {
    parts.push('鲜作 SKU 请到「产能与库存 → SKU 每日制作能力 / 履约时段容量」配置每日制作能力与可预约时段')
  }
  if (hasExpress) {
    if (trackInventory) {
      parts.push('快递库存 SKU 请到「产能与库存 → 可售库存」检查可售库存是否足够')
    } else {
      parts.push('快递 SKU 请到「产能与库存 → SKU 每日制作能力」配置每日发货能力')
    }
  }
  if (trackInventory && !hasExpress) {
    parts.push('该 SKU 已启用库存管理，请到「产能与库存 → 可售库存」检查可售库存')
  }
  if (parts.length === 0) {
    parts.push('请到「产能与库存」检查该 SKU 的制作能力或可售库存')
  }
  const prefix = `「${product.name} · ${sku.specLabel}」已保存。`
  return `${prefix}${parts.join('；')}。系统不会自动修改产能或库存。`
}
