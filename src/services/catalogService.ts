import type { Product, ProductUpdatePayload, SkuUpdatePayload } from '@/types'
import { httpRequest } from './http'

/** GET /admin/products：返回全部商品（含下架商品与下架 SKU） */
export function fetchAdminProducts(signal?: AbortSignal): Promise<Product[]> {
  return httpRequest<Product[]>('/admin/products', { method: 'GET', signal })
}

/** PATCH /admin/products/{productId}：只提交需要修改的字段，返回更新后的完整商品 */
export function updateAdminProduct(
  productId: string,
  payload: ProductUpdatePayload,
  signal?: AbortSignal,
): Promise<Product> {
  return httpRequest<Product>(`/admin/products/${encodeURIComponent(productId)}`, {
    method: 'PATCH',
    body: payload,
    signal,
  })
}

/** PATCH /admin/skus/{skuId}：只提交明确允许修改的字段，返回所属商品 */
export function updateAdminSku(
  skuId: string,
  payload: SkuUpdatePayload,
  signal?: AbortSignal,
): Promise<Product> {
  return httpRequest<Product>(`/admin/skus/${encodeURIComponent(skuId)}`, {
    method: 'PATCH',
    body: payload,
    signal,
  })
}
