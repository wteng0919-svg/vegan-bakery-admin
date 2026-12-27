/**
 * 金额工具：数据层一律使用整数「分」，展示统一为 ¥238.00。
 * 元 → 分转换只做字符串整数运算，禁止 parseFloat(x) * 100 之类的浮点乘法。
 */

/** 后端整型列（MySQL INT / INT32）上限，用于前端范围提示 */
export const MAX_CENTS = 2_147_483_647

/** 展示人民币金额，固定两位小数并带千分位，例如 ¥238.00 */
export function formatMoney(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0
  const sign = safe < 0 ? '-' : ''
  const abs = Math.abs(safe)
  const yuan = Math.floor(abs / 100)
  const fen = abs % 100
  return `${sign}¥${yuan.toLocaleString('en-US')}.${String(fen).padStart(2, '0')}`
}

/** 带符号的金额（用于定制价差）：+¥3.00 / -¥3.00 / ¥0.00 */
export function formatSignedMoney(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0
  if (safe === 0) return formatMoney(0)
  const sign = safe > 0 ? '+' : '-'
  return `${sign}${formatMoney(Math.abs(safe))}`
}

/** 优惠金额：有优惠显示 -¥20.00，否则 ¥0.00 */
export function formatDiscount(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0
  return safe > 0 ? `-${formatMoney(safe)}` : formatMoney(0)
}

/** 把整数分转为编辑框里的「元」字符串，例如 23800 → "238.00"（无浮点参与） */
export function centsToYuanInput(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0
  const sign = safe < 0 ? '-' : ''
  const abs = Math.abs(safe)
  const yuan = Math.floor(abs / 100)
  const fen = abs % 100
  return `${sign}${yuan}.${String(fen).padStart(2, '0')}`
}

export type YuanParseResult =
  | { ok: true; cents: number }
  | { ok: false; reason: 'empty' | 'format' | 'range' }

/**
 * 把「元」字符串精确转换为整数分。
 * 支持最多两位小数；0 元原样通过，交给后端校验，不在前端悄悄改写。
 */
export function parseYuanToCents(raw: string): YuanParseResult {
  const value = raw.trim()
  if (!value) return { ok: false, reason: 'empty' }
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return { ok: false, reason: 'format' }
  const [wholePart, fractionPart = ''] = value.split('.')
  const normalizedWhole = wholePart.replace(/^0+(?=\d)/, '')
  try {
    const cents = BigInt(normalizedWhole) * 100n + BigInt(fractionPart.padEnd(2, '0'))
    if (cents > BigInt(MAX_CENTS)) return { ok: false, reason: 'range' }
    return { ok: true, cents: Number(cents) }
  } catch {
    return { ok: false, reason: 'format' }
  }
}

export function yuanParseErrorMessage(result: Extract<YuanParseResult, { ok: false }>): string {
  if (result.reason === 'empty') return '请输入价格'
  if (result.reason === 'range') return '价格超出后端可保存范围'
  return '请输入正确的价格（元），最多两位小数，例如 238.00 或 238.5'
}
