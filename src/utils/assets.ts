import bananaLoaf from '@/assets/products/banana-loaf.svg'
import berryCake from '@/assets/products/berry-cake.svg'
import chocolateCake from '@/assets/products/chocolate-cake.svg'
import lemonDessert from '@/assets/products/lemon-dessert.svg'

/** 本地商品演示插画映射（复制自顾客端已有 SVG，不请求任何外部图片服务） */
const PRODUCT_IMAGE_MAP: Record<string, string> = {
  berry: berryCake,
  chocolate: chocolateCake,
  lemon: lemonDessert,
  loaf: bananaLoaf,
  banana: bananaLoaf,
  'berry-cake': berryCake,
  'chocolate-cake': chocolateCake,
  'lemon-dessert': lemonDessert,
  'banana-loaf': bananaLoaf,
}

export function productImageUrl(imageKey: string | null | undefined): string | null {
  if (!imageKey) return null
  return PRODUCT_IMAGE_MAP[imageKey] ?? null
}

export interface ProductImageSource {
  imageUrl?: string | null
  imageKey?: string | null
  images?: { url: string; isPrimary?: boolean | null; sortOrder?: number | null }[] | null
}

/**
 * 商品展示图优先级：
 * 1. 后端返回的真实主图 URL（相对路径，由 Vite /media 代理或生产同源提供）
 * 2. images[] 中标记的主图 / 第一张
 * 3. 旧四款 imageKey 对应的本地演示插画
 * 新商品未知 imageKey（""）不会回退到任何演示插画，由调用方展示品牌占位。
 */
export function resolveProductImageUrl(source: ProductImageSource): string | null {
  if (source.imageUrl) return source.imageUrl
  const images = Array.isArray(source.images) ? source.images : []
  if (images.length > 0) {
    const sorted = [...images].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
    )
    const primary = sorted.find((image) => image.isPrimary) ?? sorted[0]
    if (primary?.url) return primary.url
  }
  return productImageUrl(source.imageKey)
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024
    return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`
  }
  const mb = bytes / (1024 * 1024)
  return `${mb.toFixed(2)} MB`
}
