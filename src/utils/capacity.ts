import type {
  Fulfillment,
  Inventory,
  SkuDailyCapacity,
  SlotCapacity,
} from '@/types'
import { addDaysKey, diffDaysKey, formatDateKeyDotWeekday, isValidDateKey, shanghaiTodayKey } from './date'

export const MAX_CAPACITY_RANGE_DAYS = 91
export const MAX_CAPACITY_RANGE_DIFF = MAX_CAPACITY_RANGE_DAYS - 1

/** 默认未来七天：按 Asia/Shanghai 的今天起连续 7 个日历日（含首尾） */
export function defaultDateRange(now: Date = new Date()): { dateFrom: string; dateTo: string } {
  const dateFrom = shanghaiTodayKey(now)
  return { dateFrom, dateTo: addDaysKey(dateFrom, 6) }
}

export function validateCapacityDateRange(dateFrom: string, dateTo: string): string {
  if (!isValidDateKey(dateFrom) || !isValidDateKey(dateTo)) {
    return '请选择有效的日期范围（YYYY-MM-DD）'
  }
  const diff = diffDaysKey(dateFrom, dateTo)
  if (!Number.isFinite(diff) || diff < 0) return '结束日期不能早于开始日期'
  if (diff > MAX_CAPACITY_RANGE_DIFF) {
    return `单次最多查询或维护 ${MAX_CAPACITY_RANGE_DAYS} 天，请缩小日期范围`
  }
  return ''
}

/* ----------------------------- 时段容量 ----------------------------- */

export interface SlotTemplateOption {
  startTime: string
  endTime: string
  label: string
}

export type SlotTemplateCatalog = Record<string, SlotTemplateOption[]>

export function slotTemplateKey(option: Pick<SlotTemplateOption, 'startTime' | 'endTime'>): string {
  return `${option.startTime}|${option.endTime}`
}

export function slotTemplateLabel(startTime: string, endTime: string): string {
  if (!startTime && !endTime) return '全天发货（无具体时段）'
  return `${startTime}–${endTime}`
}

export function slotRowLabel(row: Pick<SlotCapacity, 'startTime' | 'endTime'>): string {
  return slotTemplateLabel(row.startTime, row.endTime)
}

/** 从后端返回的容量行归纳已有规则（只归纳，不凭空创建新时段） */
export function mergeSlotTemplates(
  catalog: SlotTemplateCatalog,
  rows: SlotCapacity[],
): SlotTemplateCatalog {
  const next: SlotTemplateCatalog = {}
  for (const [key, list] of Object.entries(catalog)) {
    next[key] = [...list]
  }
  for (const row of rows) {
    const list = next[row.fulfillment] ?? (next[row.fulfillment] = [])
    if (!list.some((item) => item.startTime === row.startTime && item.endTime === row.endTime)) {
      list.push({
        startTime: row.startTime,
        endTime: row.endTime,
        label: slotRowLabel(row),
      })
    }
  }
  for (const list of Object.values(next)) {
    list.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime))
  }
  return next
}

export function slotRemaining(row: SlotCapacity): number {
  if (row.isClosed) return 0
  return Math.max(0, row.capacity - row.reservedQuantity - row.confirmedQuantity)
}

export function slotOccupied(row: SlotCapacity): number {
  return row.reservedQuantity + row.confirmedQuantity
}

export interface SlotTotals {
  count: number
  capacity: number
  reserved: number
  confirmed: number
  remaining: number
  closed: number
}

export function summarizeSlots(rows: SlotCapacity[]): SlotTotals {
  const totals: SlotTotals = {
    count: rows.length,
    capacity: 0,
    reserved: 0,
    confirmed: 0,
    remaining: 0,
    closed: 0,
  }
  for (const row of rows) {
    totals.capacity += row.capacity
    totals.reserved += row.reservedQuantity
    totals.confirmed += row.confirmedQuantity
    totals.remaining += slotRemaining(row)
    if (row.isClosed) totals.closed += 1
  }
  return totals
}

export interface DayGroup<T> {
  date: string
  title: string
  items: T[]
}

export function groupSlotsByDate(rows: SlotCapacity[]): (DayGroup<SlotCapacity> & { totals: SlotTotals })[] {
  const order: Record<string, number> = { pickup: 0, local_delivery: 1, express: 2 }
  const map = new Map<string, SlotCapacity[]>()
  for (const row of rows) {
    const list = map.get(row.slotDate) ?? []
    list.push(row)
    map.set(row.slotDate, list)
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, items]) => {
      const sorted = [...items].sort(
        (a, b) =>
          (order[a.fulfillment] ?? 9) - (order[b.fulfillment] ?? 9) ||
          a.startTime.localeCompare(b.startTime) ||
          a.endTime.localeCompare(b.endTime),
      )
      return {
        date,
        title: formatDateKeyDotWeekday(date),
        items: sorted,
        totals: summarizeSlots(sorted),
      }
    })
}

export interface CapacityImpact {
  dateFrom: string
  dateTo: string
  totalDays: number
  existingRows: number
  missingDays: number
  closedExisting: number
  reservedTotal: number
  confirmedTotal: number
  occupiedTotal: number
  maxOccupied: number
  currentCapacityValues: number[]
  currentCapacityMin: number | null
  currentCapacityMax: number | null
  newValue: number
  lowered: boolean
  belowOccupied: boolean
  isClosed: boolean
}

function buildImpact(
  rows: { capacity: number; reservedQuantity: number; confirmedQuantity: number; isClosed: boolean }[],
  params: { dateFrom: string; dateTo: string; newValue: number; isClosed: boolean },
): CapacityImpact {
  const diff = diffDaysKey(params.dateFrom, params.dateTo)
  const totalDays = Number.isFinite(diff) && diff >= 0 ? diff + 1 : 0
  let reservedTotal = 0
  let confirmedTotal = 0
  let maxOccupied = 0
  let closedExisting = 0
  const capacityValues = new Set<number>()
  for (const row of rows) {
    reservedTotal += row.reservedQuantity
    confirmedTotal += row.confirmedQuantity
    maxOccupied = Math.max(maxOccupied, row.reservedQuantity + row.confirmedQuantity)
    capacityValues.add(row.capacity)
    if (row.isClosed) closedExisting += 1
  }
  const currentCapacityValues = [...capacityValues].sort((a, b) => a - b)
  const existingRows = rows.length
  return {
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    totalDays,
    existingRows,
    missingDays: Math.max(0, totalDays - existingRows),
    closedExisting,
    reservedTotal,
    confirmedTotal,
    occupiedTotal: reservedTotal + confirmedTotal,
    maxOccupied,
    currentCapacityValues,
    currentCapacityMin: currentCapacityValues.length ? currentCapacityValues[0]! : null,
    currentCapacityMax: currentCapacityValues.length
      ? currentCapacityValues[currentCapacityValues.length - 1]!
      : null,
    newValue: params.newValue,
    lowered: rows.some((row) => params.newValue < row.capacity),
    belowOccupied: params.newValue < maxOccupied,
    isClosed: params.isClosed,
  }
}

/** 计算时段容量批量修改的影响（基于刚读取到的真实时段容量行） */
export function buildSlotImpact(
  rows: SlotCapacity[],
  params: {
    dateFrom: string
    dateTo: string
    fulfillment: Fulfillment
    startTime: string
    endTime: string
    newValue: number
    isClosed: boolean
  },
): CapacityImpact {
  const matched = rows.filter(
    (row) =>
      row.fulfillment === params.fulfillment &&
      row.startTime === params.startTime &&
      row.endTime === params.endTime,
  )
  return buildImpact(matched, params)
}

/* ----------------------------- SKU 日产能 ----------------------------- */

export function dailyRemaining(row: SkuDailyCapacity): number {
  if (row.isClosed) return 0
  return Math.max(0, row.totalQuantity - row.reservedQuantity - row.confirmedQuantity)
}

export function dailyOccupied(row: SkuDailyCapacity): number {
  return row.reservedQuantity + row.confirmedQuantity
}

export interface SkuDailyTotals {
  count: number
  totalQuantity: number
  reserved: number
  confirmed: number
  remaining: number
  closed: number
}

export function summarizeSkuDaily(rows: SkuDailyCapacity[]): SkuDailyTotals {
  const totals: SkuDailyTotals = {
    count: rows.length,
    totalQuantity: 0,
    reserved: 0,
    confirmed: 0,
    remaining: 0,
    closed: 0,
  }
  for (const row of rows) {
    totals.totalQuantity += row.totalQuantity
    totals.reserved += row.reservedQuantity
    totals.confirmed += row.confirmedQuantity
    totals.remaining += dailyRemaining(row)
    if (row.isClosed) totals.closed += 1
  }
  return totals
}

export function groupSkuDailyByDate(
  rows: SkuDailyCapacity[],
): (DayGroup<SkuDailyCapacity> & { totals: SkuDailyTotals })[] {
  const order: Record<string, number> = { pickup: 0, local_delivery: 1, express: 2 }
  const map = new Map<string, SkuDailyCapacity[]>()
  for (const row of rows) {
    const list = map.get(row.capacityDate) ?? []
    list.push(row)
    map.set(row.capacityDate, list)
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, items]) => {
      const sorted = [...items].sort(
        (a, b) =>
          a.skuId.localeCompare(b.skuId) ||
          (order[a.fulfillment] ?? 9) - (order[b.fulfillment] ?? 9),
      )
      return {
        date,
        title: formatDateKeyDotWeekday(date),
        items: sorted,
        totals: summarizeSkuDaily(sorted),
      }
    })
}

/** 计算 SKU 日产能批量修改的影响（基于刚读取到的真实日产能行，已按 skuId 查询） */
export function buildSkuDailyImpact(
  rows: SkuDailyCapacity[],
  params: {
    dateFrom: string
    dateTo: string
    skuId: string
    fulfillment: Fulfillment
    newValue: number
    isClosed: boolean
  },
): CapacityImpact {
  const matched = rows
    .filter((row) => row.skuId === params.skuId && row.fulfillment === params.fulfillment)
    .map((row) => ({
      capacity: row.totalQuantity,
      reservedQuantity: row.reservedQuantity,
      confirmedQuantity: row.confirmedQuantity,
      isClosed: row.isClosed,
    }))
  return buildImpact(matched, params)
}

/* ----------------------------- 可售库存 ----------------------------- */

export interface InventorySkuInfo {
  skuId: string
  productName: string
  specLabel: string
  code: string
  /** 后台商品接口返回的 trackInventory；旧接口未返回时为 undefined（仍逐个探测库存接口兜底） */
  trackInventory?: boolean
}

export function inventoryRemaining(inventory: Inventory): number {
  return Math.max(0, inventory.stockQuantity - inventory.reservedQuantity - inventory.soldQuantity)
}

export function inventoryOccupied(inventory: Inventory): number {
  return inventory.reservedQuantity + inventory.soldQuantity
}
