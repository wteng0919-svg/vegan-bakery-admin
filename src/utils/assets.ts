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
