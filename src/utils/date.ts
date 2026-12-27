/**
 * 日期时间工具
 * - 业务日期（时段、发货日、产能日期）按 Asia/Shanghai 取「今天」，用本地日历键 YYYY-MM-DD 传递与计算，
 *   绝不用 toISOString().slice(0, 10) 截取 UTC 日期。
 * - 时间戳（订单创建、支付、事件等 UTC ISO 字符串）按浏览器本地时区显示。
 */

export const BUSINESS_TIME_ZONE = 'Asia/Shanghai'
export const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

interface DateParts {
  year: number
  month: number
  day: number
}

/** 严格解析 YYYY-MM-DD，并校验是真实存在的日历日期 */
export function parseDateKey(key: string): DateParts | null {
  const match = DATE_KEY_PATTERN.exec(key)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

export function isValidDateKey(value: unknown): value is string {
  return typeof value === 'string' && parseDateKey(value) !== null
}

/** 按 Asia/Shanghai 时区获取今天的日历日期 YYYY-MM-DD（与浏览器所在时区无关） */
export function shanghaiTodayKey(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const lookup: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== 'literal') lookup[part.type] = part.value
  }
  return `${lookup.year}-${lookup.month}-${lookup.day}`
}

/** 纯日历加减：先用 UTC 承载年月日，再取回日历字段，不受本地时区影响 */
export function addDaysKey(key: string, delta: number): string {
  const parts = parseDateKey(key)
  if (!parts) return key
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + delta))
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`
}

/** 两个日历日期相差的天数（to - from），按 UTC 承载避免夏令时干扰 */
export function diffDaysKey(fromKey: string, toKey: string): number {
  const from = parseDateKey(fromKey)
  const to = parseDateKey(toKey)
  if (!from || !to) return Number.NaN
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day)
  const toUtc = Date.UTC(to.year, to.month - 1, to.day)
  return Math.round((toUtc - fromUtc) / 86_400_000)
}

/** 0 = 周日 … 6 = 周六 */
export function weekdayIndex(key: string): number {
  const parts = parseDateKey(key)
  if (!parts) return 0
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()
}

export function weekdayLabel(key: string): string {
  return WEEKDAY_LABELS[weekdayIndex(key)] ?? ''
}

/** 预约/业务日期展示：2026-12-25 周五（直接使用日历键，不做 UTC 转换） */
export function formatDateKeyWithWeekday(key: string | null | undefined): string {
  if (!key || !isValidDateKey(key)) return '—'
  return `${key} ${weekdayLabel(key)}`
}

/** 中文月日 + 星期：12月25日 周五 */
export function formatDateKeyMonthDay(key: string | null | undefined): string {
  if (!key || !isValidDateKey(key)) return '—'
  const parts = parseDateKey(key)
  if (!parts) return '—'
  return `${parts.month}月${parts.day}日 ${weekdayLabel(key)}`
}

/** 产能日卡片标题：2026-12-25 · 周五 */
export function formatDateKeyDotWeekday(key: string): string {
  if (!isValidDateKey(key)) return key
  return `${key} · ${weekdayLabel(key)}`
}

/** 一个时间区间（含首尾）的日期列表 */
export function eachDateKey(fromKey: string, toKey: string): string[] {
  const total = diffDaysKey(fromKey, toKey)
  if (!Number.isFinite(total) || total < 0) return []
  const days: string[] = []
  for (let index = 0; index <= total; index += 1) {
    days.push(addDaysKey(fromKey, index))
  }
  return days
}

/** 时间戳按浏览器本地时区显示：YYYY-MM-DD HH:mm（可带秒）；空值显示 — */
export function formatDateTime(
  iso: string | null | undefined,
  options: { seconds?: boolean } = {},
): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const base = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  return options.seconds ? `${base}:${pad2(date.getSeconds())}` : base
}

/** 仅本地时间 HH:mm */
export function formatLocalTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/** 当前时间是否已晚于某时间戳（用于未支付预占到期提示，仅作展示） */
export function isPastIso(iso: string | null | undefined, nowMs: number = Date.now()): boolean {
  if (!iso) return false
  const ms = Date.parse(iso)
  return !Number.isNaN(ms) && ms <= nowMs
}
