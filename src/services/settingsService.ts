import type {
  CancellationSettings,
  CancellationUpdatePayload,
  DeliveryRegionCreatePayload,
  DeliveryRegionSettings,
  DeliveryRegionUpdatePayload,
  ExpressSettings,
  ExpressUpdatePayload,
  PromotionSettings,
  PromotionUpdatePayload,
  StoreSettings,
  StoreUpdatePayload,
} from '@/types'
import { httpRequest } from './http'

/* ----------------------------- 门店资料 ----------------------------- */

/** GET /admin/settings/store：默认启用门店 */
export function fetchStoreSettings(signal?: AbortSignal): Promise<StoreSettings> {
  return httpRequest<StoreSettings>('/admin/settings/store', { method: 'GET', signal })
}

/** PATCH /admin/settings/store：只提交变化字段 */
export function updateStoreSettings(
  payload: StoreUpdatePayload,
  signal?: AbortSignal,
): Promise<StoreSettings> {
  return httpRequest<StoreSettings>('/admin/settings/store', {
    method: 'PATCH',
    body: payload,
    signal,
  })
}

/* ----------------------------- 配送片区 ----------------------------- */

/** GET /admin/settings/delivery-regions：全部片区（含停用），按 sortOrder, id 排序 */
export function fetchDeliveryRegions(signal?: AbortSignal): Promise<DeliveryRegionSettings[]> {
  return httpRequest<DeliveryRegionSettings[]>('/admin/settings/delivery-regions', {
    method: 'GET',
    signal,
  })
}

/** POST /admin/settings/delivery-regions：新建片区（201），重复 id 返回 409 */
export function createDeliveryRegion(
  payload: DeliveryRegionCreatePayload,
  signal?: AbortSignal,
): Promise<DeliveryRegionSettings> {
  return httpRequest<DeliveryRegionSettings>('/admin/settings/delivery-regions', {
    method: 'POST',
    body: payload,
    signal,
  })
}

/** PATCH /admin/settings/delivery-regions/{regionId}：只提交变化字段，不发送 id */
export function updateDeliveryRegion(
  regionId: string,
  payload: DeliveryRegionUpdatePayload,
  signal?: AbortSignal,
): Promise<DeliveryRegionSettings> {
  return httpRequest<DeliveryRegionSettings>(
    `/admin/settings/delivery-regions/${encodeURIComponent(regionId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
}

/* ----------------------------- 全国快递 ----------------------------- */

/** GET /admin/settings/express：全国快递配置（含只读 availableProvinces） */
export function fetchExpressSettings(signal?: AbortSignal): Promise<ExpressSettings> {
  return httpRequest<ExpressSettings>('/admin/settings/express', { method: 'GET', signal })
}

/** PATCH /admin/settings/express：只提交变化字段 */
export function updateExpressSettings(
  payload: ExpressUpdatePayload,
  signal?: AbortSignal,
): Promise<ExpressSettings> {
  return httpRequest<ExpressSettings>('/admin/settings/express', {
    method: 'PATCH',
    body: payload,
    signal,
  })
}

/* ----------------------------- 自动满减 ----------------------------- */

/** GET /admin/settings/promotions：各通道满减规则（含停用） */
export function fetchPromotions(signal?: AbortSignal): Promise<PromotionSettings[]> {
  return httpRequest<PromotionSettings[]>('/admin/settings/promotions', {
    method: 'GET',
    signal,
  })
}

/** PATCH /admin/settings/promotions/{channel}：channel 仅 local / express */
export function updatePromotion(
  channel: string,
  payload: PromotionUpdatePayload,
  signal?: AbortSignal,
): Promise<PromotionSettings> {
  return httpRequest<PromotionSettings>(
    `/admin/settings/promotions/${encodeURIComponent(channel)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
}

/* ----------------------------- 取消与退款说明 ----------------------------- */

/** GET /admin/settings/cancellation */
export function fetchCancellationSettings(signal?: AbortSignal): Promise<CancellationSettings> {
  return httpRequest<CancellationSettings>('/admin/settings/cancellation', {
    method: 'GET',
    signal,
  })
}

/** PATCH /admin/settings/cancellation：只提交变化字段 */
export function updateCancellationSettings(
  payload: CancellationUpdatePayload,
  signal?: AbortSignal,
): Promise<CancellationSettings> {
  return httpRequest<CancellationSettings>('/admin/settings/cancellation', {
    method: 'PATCH',
    body: payload,
    signal,
  })
}
