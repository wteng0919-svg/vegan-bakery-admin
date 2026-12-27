import type { OrderEvent } from '@/types'
import { formatDateTime } from './date'
import {
  getCancelReasonLabel,
  getFulfillmentStatusMeta,
  getProductionMeta,
  type StatusTone,
} from './labels'
import { formatMoney } from './money'

export interface EventDisplay {
  label: string
  tone: StatusTone
  timestamp: string
  actor: string
  details: string[]
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function actorLabel(event: OrderEvent): string {
  const actorId = asString(event.actorId)
  switch (event.actorType) {
    case 'customer':
      return '顾客'
    case 'admin':
      return actorId ? `管理员 ${actorId}` : '管理员'
    case 'system':
      return '系统'
    case 'payment_provider':
      return actorId === 'mock' ? '支付回调（开发环境模拟）' : '支付回调'
    default:
      return event.actorType || '系统'
  }
}

function moneyDetail(amountCents: number | null): string[] {
  return amountCents === null ? [] : [`金额 ${formatMoney(amountCents)}`]
}

/**
 * 把后端 order_events 转成可读的时间线条目。
 * 只展示已知字段，不透出原始 JSON / 堆栈。
 */
export function describeOrderEvent(event: OrderEvent): EventDisplay {
  const payload = event.payload ?? {}
  const base = {
    timestamp: formatDateTime(event.createdAt, { seconds: true }),
    actor: actorLabel(event),
  }
  const note = asString(payload.note)
  const noteDetail = note ? [`备注：${note}`] : []

  switch (event.eventType) {
    case 'order_created': {
      return {
        ...base,
        label: '顾客提交订单',
        tone: 'accent',
        details: moneyDetail(asNumber(payload.totalCents)),
      }
    }
    case 'payment_succeeded':
    case 'payment.succeeded': {
      const simulated = payload.simulated === true
      return {
        ...base,
        label: simulated ? '支付成功（开发环境模拟支付）' : '支付成功',
        tone: 'success',
        details: moneyDetail(asNumber(payload.amountCents)),
      }
    }
    case 'payment_after_close': {
      return {
        ...base,
        label: '关单后到账 · 转入待退款',
        tone: 'danger',
        details: [
          ...moneyDetail(asNumber(payload.amountCents)),
          '订单已关闭或超时，款项未恢复容量与库存，等待退款处理',
        ],
      }
    }
    case 'refund_completed': {
      return {
        ...base,
        label: '退款完成',
        tone: 'info',
        details: [...moneyDetail(asNumber(payload.amountCents)), ...noteDetail],
      }
    }
    case 'order_cancelled': {
      const reason = asString(payload.reason) ?? asString(payload.cancelReason)
      return {
        ...base,
        label: '订单已取消',
        tone: 'muted',
        details: reason ? [`取消原因：${getCancelReasonLabel(reason)}`] : [],
      }
    }
    case 'order_expired': {
      return {
        ...base,
        label: '超时未支付 · 自动取消',
        tone: 'muted',
        details: ['预占的时段、产能与库存已释放'],
      }
    }
    case 'production_status_changed': {
      const fromRaw = asString(payload.from)
      const toRaw = asString(payload.to)
      return {
        ...base,
        label: '制作状态更新',
        tone: 'accent',
        details: [
          fromRaw && toRaw
            ? `${getProductionMeta(fromRaw).label} → ${getProductionMeta(toRaw).label}`
            : toRaw
              ? `更新为「${getProductionMeta(toRaw).label}」`
              : '',
          ...noteDetail,
        ].filter(Boolean),
      }
    }
    case 'fulfillment_status_changed': {
      const fromRaw = asString(payload.from)
      const toRaw = asString(payload.to)
      const details: string[] = []
      if (fromRaw && toRaw) {
        details.push(
          `${getFulfillmentStatusMeta(fromRaw).label} → ${getFulfillmentStatusMeta(toRaw).label}`,
        )
      } else if (toRaw) {
        details.push(`更新为「${getFulfillmentStatusMeta(toRaw).label}」`)
      }
      const trackingCompany = asString(payload.trackingCompany)
      const trackingNo = asString(payload.trackingNo)
      if (toRaw === 'shipped' && (trackingCompany || trackingNo)) {
        details.push(`物流：${[trackingCompany, trackingNo].filter(Boolean).join(' · ')}`)
      }
      details.push(...noteDetail)
      return {
        ...base,
        label: '履约状态更新',
        tone: 'accent',
        details,
      }
    }
    default: {
      return {
        ...base,
        label: `订单事件（${event.eventType || '未知'}）`,
        tone: 'muted',
        details: noteDetail,
      }
    }
  }
}
