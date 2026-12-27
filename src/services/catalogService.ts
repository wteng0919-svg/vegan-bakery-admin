import type {
  AdminCategory,
  AdminProductImage,
  CategoryCreatePayload,
  CategoryUpdatePayload,
  CustomizationOption,
  CustomizationOptionInput,
  Product,
  ProductCreatePayload,
  ProductImageOrderPayload,
  ProductImageUpdatePayload,
  ProductImageUploadPayload,
  ProductUpdatePayload,
  SkuCreatePayload,
  SkuUpdatePayload,
} from '@/types'
import { httpRequest, UPLOAD_TIMEOUT_MS } from './http'

/* ----------------------------- 分类 ----------------------------- */

/** GET /admin/categories：返回全部后台分类（含停用分类与商品数） */
export function fetchAdminCategories(signal?: AbortSignal): Promise<AdminCategory[]> {
  return httpRequest<AdminCategory[]>('/admin/categories', { method: 'GET', signal })
}

/** POST /admin/categories：新建分类（201），id 不填由后端自动生成 */
export function createAdminCategory(
  payload: CategoryCreatePayload,
  signal?: AbortSignal,
): Promise<AdminCategory> {
  return httpRequest<AdminCategory>('/admin/categories', {
    method: 'POST',
    body: payload,
    signal,
  })
}

/** PATCH /admin/categories/{categoryId}：只提交需要修改的字段 */
export function updateAdminCategory(
  categoryId: string,
  payload: CategoryUpdatePayload,
  signal?: AbortSignal,
): Promise<AdminCategory> {
  return httpRequest<AdminCategory>(`/admin/categories/${encodeURIComponent(categoryId)}`, {
    method: 'PATCH',
    body: payload,
    signal,
  })
}

/* ----------------------------- 商品 ----------------------------- */

/** GET /admin/products：返回全部商品（含下架商品与下架 SKU） */
export function fetchAdminProducts(signal?: AbortSignal): Promise<Product[]> {
  return httpRequest<Product[]>('/admin/products', { method: 'GET', signal })
}

/** POST /admin/products：新建商品（201，后端强制保存为下架草稿），返回完整后台商品 */
export function createAdminProduct(
  payload: ProductCreatePayload,
  signal?: AbortSignal,
): Promise<Product> {
  return httpRequest<Product>('/admin/products', {
    method: 'POST',
    body: payload,
    signal,
  })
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

/* ----------------------------- SKU ----------------------------- */

/** POST /admin/products/{productId}/skus：新增 SKU（201），返回更新后的完整商品 */
export function createAdminSku(
  productId: string,
  payload: SkuCreatePayload,
  signal?: AbortSignal,
): Promise<Product> {
  return httpRequest<Product>(
    `/admin/products/${encodeURIComponent(productId)}/skus`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
}

/** PATCH /admin/skus/{skuId}：只提交明确允许修改的字段，返回所属完整商品 */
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

/* ----------------------------- 定制项 ----------------------------- */

/** GET /admin/skus/{skuId}/customizations：读取当前启用的有序定制项定义 */
export function fetchSkuCustomizations(
  skuId: string,
  signal?: AbortSignal,
): Promise<CustomizationOption[]> {
  return httpRequest<CustomizationOption[]>(
    `/admin/skus/${encodeURIComponent(skuId)}/customizations`,
    { method: 'GET', signal },
  )
}

/** PUT /admin/skus/{skuId}/customizations：整组提交完整有序定制项数组 */
export function replaceSkuCustomizations(
  skuId: string,
  options: CustomizationOptionInput[],
  signal?: AbortSignal,
): Promise<CustomizationOption[]> {
  return httpRequest<CustomizationOption[]>(
    `/admin/skus/${encodeURIComponent(skuId)}/customizations`,
    {
      method: 'PUT',
      body: options,
      signal,
    },
  )
}

/* ----------------------------- 图片 ----------------------------- */

/** GET /admin/products/{productId}/images：当前展示图片（按 sortOrder,id 排序） */
export function fetchProductImages(
  productId: string,
  signal?: AbortSignal,
): Promise<AdminProductImage[]> {
  return httpRequest<AdminProductImage[]>(
    `/admin/products/${encodeURIComponent(productId)}/images`,
    { method: 'GET', signal },
  )
}

/**
 * POST /admin/products/{productId}/images：multipart 上传单张图片（201）。
 * 一次只传一个 file；多文件由调用方逐个顺序调用，不伪造 multipart 数组字段。
 */
export function uploadProductImage(
  productId: string,
  payload: ProductImageUploadPayload,
  signal?: AbortSignal,
): Promise<AdminProductImage> {
  const form = new FormData()
  form.append('file', payload.file)
  const altText = payload.altText?.trim()
  if (altText) form.append('altText', altText)
  if (payload.isPrimary) form.append('isPrimary', 'true')
  return httpRequest<AdminProductImage>(
    `/admin/products/${encodeURIComponent(productId)}/images`,
    {
      method: 'POST',
      body: form,
      timeoutMs: UPLOAD_TIMEOUT_MS,
      signal,
    },
  )
}

/** PUT /admin/products/{productId}/images/order：整组重排，必须包含当前全部展示图片 */
export function reorderProductImages(
  productId: string,
  imageIds: number[],
  signal?: AbortSignal,
): Promise<AdminProductImage[]> {
  const payload: ProductImageOrderPayload = { imageIds }
  return httpRequest<AdminProductImage[]>(
    `/admin/products/${encodeURIComponent(productId)}/images/order`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
}

/** PATCH /admin/products/{productId}/images/{imageId}：只提交需要修改的字段 */
export function updateProductImage(
  productId: string,
  imageId: number,
  payload: ProductImageUpdatePayload,
  signal?: AbortSignal,
): Promise<AdminProductImage> {
  return httpRequest<AdminProductImage>(
    `/admin/products/${encodeURIComponent(productId)}/images/${imageId}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
}

/** DELETE /admin/products/{productId}/images/{imageId}：从展示移除，返回更新后的完整商品 */
export function removeProductImage(
  productId: string,
  imageId: number,
  signal?: AbortSignal,
): Promise<Product> {
  return httpRequest<Product>(
    `/admin/products/${encodeURIComponent(productId)}/images/${imageId}`,
    {
      method: 'DELETE',
      signal,
    },
  )
}
