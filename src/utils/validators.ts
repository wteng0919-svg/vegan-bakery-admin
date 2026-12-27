/** 后端整型列安全上限 */
export const MAX_SAFE_DB_INT = 2_147_483_647

export type IntegerParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'empty' | 'format' | 'range' }

/**
 * 解析整数输入框字符串：只接受纯数字，不用 parseFloat / Number 的宽松规则，
 * 也不自动把越界值悄悄改成其他值（范围交给校验提示，最终范围以后端为准）。
 */
export function parseIntegerInput(
  raw: string,
  options: { min?: number; max?: number } = {},
): IntegerParseResult {
  const min = options.min ?? 0
  const max = options.max ?? MAX_SAFE_DB_INT
  const value = raw.trim()
  if (!value) return { ok: false, reason: 'empty' }
  // 允许负号进入范围判断，让 -1 这类输入提示「需为 0–30 的整数」而不是「需为整数」
  if (!/^-?\d+$/.test(value)) return { ok: false, reason: 'format' }
  try {
    const parsed = BigInt(value)
    if (parsed < BigInt(min) || parsed > BigInt(max)) return { ok: false, reason: 'range' }
    const numberValue = Number(parsed)
    if (!Number.isSafeInteger(numberValue)) return { ok: false, reason: 'range' }
    return { ok: true, value: numberValue }
  } catch {
    return { ok: false, reason: 'format' }
  }
}

export function integerErrorText(
  result: Extract<IntegerParseResult, { ok: false }>,
  label: string,
  rangeText?: string,
): string {
  if (result.reason === 'empty') return `请输入${label}`
  if (result.reason === 'range') return rangeText ? `${label}需为${rangeText}` : `${label}超出可保存范围`
  return `${label}需为整数`
}

/** 字符串集合是否一致（与顺序无关，去重） */
export function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  const left = [...new Set(a)].sort()
  const right = [...new Set(b)].sort()
  return left.length === right.length && left.every((value, index) => value === right[index])
}
