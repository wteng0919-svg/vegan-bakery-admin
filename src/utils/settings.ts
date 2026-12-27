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
import { centsToYuanInput, formatMoney, parseYuanToCents } from './money'
import { parseIntegerInput, sameStringArray } from './validators'

/** 经营设置金额字段后端上限（le=100_000_000 分） */
export const SETTINGS_MAX_CENTS = 100_000_000

export type SettingsMoneyResult =
  | { ok: true; cents: number }
  | { ok: false; message: string }

/**
 * 经营设置金额输入：复用 money.ts 的字符串整数运算，禁止浮点乘法。
 * 0 元合法时不改写；超过后端上限（¥1,000,000.00）时给出明确提示。
 */
export function parseSettingsMoney(
  raw: string,
  label: string,
  options: { allowZero?: boolean; maxCents?: number } = {},
): SettingsMoneyResult {
  const allowZero = options.allowZero ?? true
  const maxCents = options.maxCents ?? SETTINGS_MAX_CENTS
  const result = parseYuanToCents(raw)
  if (!result.ok) {
    if (result.reason === 'empty') return { ok: false, message: `请输入${label}（元）` }
    if (result.reason === 'range') return { ok: false, message: `${label}超出后端可保存范围` }
    return {
      ok: false,
      message: `请输入正确的${label}（元），最多两位小数且不能为负，例如 6.00 或 6`,
    }
  }
  if (!allowZero && result.cents === 0) {
    return { ok: false, message: `${label}必须大于 0` }
  }
  if (result.cents > maxCents) {
    return { ok: false, message: `${label}不能超过 ${formatMoney(maxCents)}` }
  }
  return { ok: true, cents: result.cents }
}

/** 展示整数分与元的对应关系，例如 ¥6.00（600 分） */
export function formatCentsDetail(cents: number): string {
  return `${formatMoney(cents)}（${cents} 分）`
}

/** 金额输入是否相对基线发生语义变化（非法输入视为已修改，交给校验提示） */
export function isMoneyInputDirty(raw: string, baselineCents: number): boolean {
  const parsed = parseYuanToCents(raw)
  if (parsed.ok) return parsed.cents !== baselineCents
  return raw.trim() !== centsToYuanInput(baselineCents)
}

function moneyComparable(raw: string): string {
  const parsed = parseYuanToCents(raw)
  return parsed.ok ? `cents:${parsed.cents}` : `raw:${raw.trim()}`
}

function intComparable(raw: string): string {
  const result = parseIntegerInput(raw, { min: -2_147_483_648, max: 2_147_483_647 })
  return result.ok ? `int:${result.value}` : `raw:${raw.trim()}`
}

/* ----------------------------- 门店资料 ----------------------------- */

export interface StoreFormValues {
  name: string
  address: string
  hours: string
  phone: string
  closedNote: string
  cityLabel: string
}

const STORE_FIELDS: (keyof StoreFormValues)[] = [
  'name',
  'address',
  'hours',
  'phone',
  'closedNote',
  'cityLabel',
]

/** PATCH /admin/settings/store：只返回发生变化的字段（全部 trim 后比较） */
export function buildStoreUpdatePayload(
  baseline: StoreSettings,
  values: StoreFormValues,
): StoreUpdatePayload {
  const payload: StoreUpdatePayload = {}
  for (const key of STORE_FIELDS) {
    const next = values[key].trim()
    if (next !== (baseline[key] ?? '')) {
      payload[key] = next
    }
  }
  return payload
}

/* ----------------------------- 配送片区 ----------------------------- */

export interface RegionFormValues {
  id: string
  name: string
  shortName: string
  description: string
  feeYuan: string
  capacityReduction: string
  sortOrder: string
  isActive: boolean
}

export interface RegionParsedValues {
  id: string
  name: string
  shortName: string
  description: string
  feeCents: number
  capacityReduction: number
  sortOrder: number
  isActive: boolean
}

/** 片区表单（新建/编辑）可比较快照：金额按整数分、排序/扣减按整数语义比较 */
export function regionFormComparable(values: RegionFormValues): string {
  return JSON.stringify({
    id: values.id.trim(),
    name: values.name.trim(),
    shortName: values.shortName.trim(),
    description: values.description.trim(),
    feeYuan: moneyComparable(values.feeYuan),
    capacityReduction: intComparable(values.capacityReduction),
    sortOrder: intComparable(values.sortOrder),
    isActive: values.isActive,
  })
}

export function buildRegionCreatePayload(
  values: RegionParsedValues,
): DeliveryRegionCreatePayload {
  return {
    id: values.id.trim(),
    name: values.name.trim(),
    shortName: values.shortName.trim(),
    description: values.description.trim(),
    feeCents: values.feeCents,
    capacityReduction: values.capacityReduction,
    sortOrder: values.sortOrder,
    isActive: values.isActive,
  }
}

export function buildRegionUpdatePayload(
  baseline: DeliveryRegionSettings,
  values: RegionParsedValues,
): DeliveryRegionUpdatePayload {
  const payload: DeliveryRegionUpdatePayload = {}
  const name = values.name.trim()
  if (name !== baseline.name) payload.name = name

  const shortName = values.shortName.trim()
  if (shortName !== baseline.shortName) payload.shortName = shortName

  const description = values.description.trim()
  if (description !== (baseline.description ?? '')) payload.description = description

  if (values.feeCents !== baseline.feeCents) payload.feeCents = values.feeCents
  if (values.capacityReduction !== baseline.capacityReduction) {
    payload.capacityReduction = values.capacityReduction
  }
  if (values.sortOrder !== baseline.sortOrder) payload.sortOrder = values.sortOrder
  if (values.isActive !== baseline.isActive) payload.isActive = values.isActive
  return payload
}

/* ----------------------------- 全国快递 ----------------------------- */

export interface ExpressFormValues {
  shippingFeeYuan: string
  shippingLabel: string
  feeNote: string
  shipNote: string
  provinces: string[]
}

export interface ExpressParsedValues {
  shippingFeeCents: number
  shippingLabel: string
  feeNote: string
  shipNote: string
  provinces: string[]
}

/** PATCH /admin/settings/express：顺序敏感比较 provinces，仅换顺序也会提交 */
export function buildExpressUpdatePayload(
  baseline: ExpressSettings,
  values: ExpressParsedValues,
): ExpressUpdatePayload {
  const payload: ExpressUpdatePayload = {}
  if (values.shippingFeeCents !== baseline.shippingFeeCents) {
    payload.shippingFeeCents = values.shippingFeeCents
  }
  const shippingLabel = values.shippingLabel.trim()
  if (shippingLabel !== (baseline.shippingLabel ?? '')) {
    payload.shippingLabel = shippingLabel
  }
  const feeNote = values.feeNote.trim()
  if (feeNote !== (baseline.feeNote ?? '')) payload.feeNote = feeNote

  const shipNote = values.shipNote.trim()
  if (shipNote !== (baseline.shipNote ?? '')) payload.shipNote = shipNote

  if (!sameStringArray(values.provinces, baseline.provinces ?? [])) {
    payload.provinces = [...values.provinces]
  }
  return payload
}

/* ----------------------------- 自动满减 ----------------------------- */

export interface PromotionParsedValues {
  label: string
  thresholdCents: number
  discountCents: number
  isActive: boolean
}

export function buildPromotionUpdatePayload(
  baseline: PromotionSettings,
  values: PromotionParsedValues,
): PromotionUpdatePayload {
  const payload: PromotionUpdatePayload = {}
  const label = values.label.trim()
  if (label !== baseline.label) payload.label = label
  if (values.thresholdCents !== baseline.thresholdCents) {
    payload.thresholdCents = values.thresholdCents
  }
  if (values.discountCents !== baseline.discountCents) {
    payload.discountCents = values.discountCents
  }
  if (values.isActive !== baseline.isActive) payload.isActive = values.isActive
  return payload
}

/* ----------------------------- 取消说明 ----------------------------- */

export interface CancellationFormValues {
  short: string
  full: string
}

export function buildCancellationUpdatePayload(
  baseline: CancellationSettings,
  values: CancellationFormValues,
): CancellationUpdatePayload {
  const payload: CancellationUpdatePayload = {}
  const short = values.short.trim()
  if (short !== (baseline.short ?? '')) payload.short = short
  const full = values.full.trim()
  if (full !== (baseline.full ?? '')) payload.full = full
  return payload
}
