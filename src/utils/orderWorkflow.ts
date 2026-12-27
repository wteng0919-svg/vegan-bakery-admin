import type {
  AdminOrder,
  FulfillmentStatus,
  OrderTransitionField,
  ProductionStatus,
} from '@/types'
import { formatDateTime } from './date'
import {
  getCancelReasonLabel,
  getFulfillmentStatusMeta,
  getPaymentMeta,
  getProductionMeta,
  type StatusTone,
} from './labels'

export interface OrderAction {
  key: string
  field: OrderTransitionField
  to: ProductionStatus | FulfillmentStatus
  /** 按钮文案 */
  label: string
  /** 面板/确认弹窗中的说明 */
  description: string
  confirmTitle: string
  confirmButton: string
  successMessage: string
  variant: 'primary' | 'secondary'
  /** 是否需要先填写快递公司与快递单号（express → shipped） */
  requiresTracking: boolean
  /** 终态动作（取货/送达/签收）的额外确认提醒 */
  finalReminder?: string
  statusKind: 'production' | 'fulfillment'
  statusLabel: '制作状态' | '履约状态'
  fromValue: string
  toValue: string
  fromLabel: string
  toLabel: string
}

export interface OrderPanelNote {
  tone: StatusTone
  title: string
  message: string
}

/** 确认弹窗提交给详情页的数据（由详情页转换为后端 transition 请求体） */
export interface OrderActionSubmitPayload {
  action: OrderAction
  note: string | null
  trackingCompany?: string
  trackingNo?: string
}

function buildProductionAction(
  order: AdminOrder,
  input: {
    key: string
    to: ProductionStatus
    label: string
    description: string
    confirmTitle: string
    confirmButton: string
    successMessage: string
    variant: 'primary' | 'secondary'
  },
): OrderAction {
  const from = String(order.productionStatus)
  const to = String(input.to)
  return {
    key: input.key,
    field: 'productionStatus',
    to: input.to,
    label: input.label,
    description: input.description,
    confirmTitle: input.confirmTitle,
    confirmButton: input.confirmButton,
    successMessage: input.successMessage,
    variant: input.variant,
    requiresTracking: false,
    statusKind: 'production',
    statusLabel: '制作状态',
    fromValue: from,
    toValue: to,
    fromLabel: getProductionMeta(from).label,
    toLabel: getProductionMeta(to).label,
  }
}

function buildFulfillmentAction(
  order: AdminOrder,
  input: {
    key: string
    to: FulfillmentStatus
    label: string
    description: string
    confirmTitle: string
    confirmButton: string
    successMessage: string
    variant?: 'primary' | 'secondary'
    requiresTracking?: boolean
    finalReminder?: string
  },
): OrderAction {
  const from = String(order.fulfillmentStatus)
  const to = String(input.to)
  return {
    key: input.key,
    field: 'fulfillmentStatus',
    to: input.to,
    label: input.label,
    description: input.description,
    confirmTitle: input.confirmTitle,
    confirmButton: input.confirmButton,
    successMessage: input.successMessage,
    variant: input.variant ?? 'primary',
    requiresTracking: Boolean(input.requiresTracking),
    finalReminder: input.finalReminder,
    statusKind: 'fulfillment',
    statusLabel: '履约状态',
    fromValue: from,
    toValue: to,
    fromLabel: getFulfillmentStatusMeta(from).label,
    toLabel: getFulfillmentStatusMeta(to).label,
  }
}

export function isOrderCancelled(order: AdminOrder): boolean {
  return order.productionStatus === 'cancelled' || order.fulfillmentStatus === 'cancelled'
}

/**
 * 履约动作是否已解锁（前端强制等待制作完成）：
 * - 自取 / 同城配送：制作状态必须为 ready；
 * - 全国快递：ready，或后端返回 not_applicable（视为不阻挡发货）。
 */
export function isFulfillmentUnlocked(order: AdminOrder): boolean {
  if (order.fulfillment === 'express') {
    return order.productionStatus === 'ready' || order.productionStatus === 'not_applicable'
  }
  return order.productionStatus === 'ready'
}

/**
 * 严格按业务规则生成当前唯一合法的下一步按钮，不提供任意状态下拉。
 * 返回顺序：制作动作在前，履约动作在后；需要物流单号的动作 requiresTracking = true。
 */
export function getOrderActions(order: AdminOrder): OrderAction[] {
  // 规则 A：仅已支付、未取消、履约未完成的订单才可推进
  if (order.paymentStatus !== 'paid') return []
  if (isOrderCancelled(order)) return []
  if (order.fulfillmentStatus === 'completed') return []

  const actions: OrderAction[] = []
  const isExpress = order.fulfillment === 'express'

  // 规则 B：制作状态
  if (order.productionStatus === 'pending') {
    if (isExpress) {
      // 全国寄送不显示「开始制作」
      actions.push(
        buildProductionAction(order, {
          key: 'production:pack-ready',
          to: 'ready',
          label: '备货完成',
          description:
            '常温商品已打包备货完成。制作状态将从「待制作」更新为「已备好」，之后可填写快递信息发货。',
          confirmTitle: '确认备货完成',
          confirmButton: '确认备货完成',
          successMessage: '已标记备货完成',
          variant: 'primary',
        }),
      )
    } else {
      actions.push(
        buildProductionAction(order, {
          key: 'production:start',
          to: 'in_progress',
          label: '开始制作',
          description: '制作状态将从「待制作」更新为「制作中」，表示已开始制作这笔订单。',
          confirmTitle: '确认开始制作',
          confirmButton: '确认开始制作',
          successMessage: '已开始制作',
          variant: 'primary',
        }),
        buildProductionAction(order, {
          key: 'production:ready-direct',
          to: 'ready',
          label: '直接标记制作完成',
          description:
            '适用于商品已提前做好的情况：制作状态将从「待制作」直接更新为「已备好」。',
          confirmTitle: '确认直接标记制作完成',
          confirmButton: '确认制作完成',
          successMessage: '制作状态已更新为已备好',
          variant: 'secondary',
        }),
      )
    }
  } else if (order.productionStatus === 'in_progress') {
    actions.push(
      buildProductionAction(order, {
        key: 'production:finish',
        to: 'ready',
        label: '制作完成',
        description: '制作状态将从「制作中」更新为「已备好」，随后可进行取货或配送操作。',
        confirmTitle: '确认制作完成',
        confirmButton: '确认制作完成',
        successMessage: '制作已完成',
        variant: 'primary',
      }),
    )
  }
  // ready / cancelled / not_applicable：不显示制作按钮，本界面不主动设置 not_applicable

  // 规则 C：履约状态，必须先满足制作门槛
  if (isFulfillmentUnlocked(order)) {
    if (order.fulfillment === 'pickup') {
      if (order.fulfillmentStatus === 'unfulfilled') {
        actions.push(
          buildFulfillmentAction(order, {
            key: 'fulfillment:pickup-ready',
            to: 'ready_for_pickup',
            label: '已备好，开放取货',
            description:
              '履约状态将从「待履约」更新为「待取货」，表示商品已备好，顾客可按预约时段到店取货。',
            confirmTitle: '确认开放取货',
            confirmButton: '确认开放取货',
            successMessage: '已开放取货',
          }),
        )
      } else if (order.fulfillmentStatus === 'ready_for_pickup') {
        actions.push(
          buildFulfillmentAction(order, {
            key: 'fulfillment:pickup-complete',
            to: 'completed',
            label: '确认顾客已取货',
            description:
              '履约状态将从「待取货」更新为「已完成」。此操作完成后订单结束，不能撤销。',
            confirmTitle: '确认顾客已取货',
            confirmButton: '确认已取货',
            successMessage: '已确认顾客取货',
            finalReminder: '请先核对顾客已到店并实际取走商品，再确认取货。',
          }),
        )
      }
    } else if (order.fulfillment === 'local_delivery') {
      if (order.fulfillmentStatus === 'unfulfilled') {
        actions.push(
          buildFulfillmentAction(order, {
            key: 'fulfillment:delivery-start',
            to: 'out_for_delivery',
            label: '开始配送',
            description: '履约状态将从「待履约」更新为「配送中」。',
            confirmTitle: '确认开始配送',
            confirmButton: '确认开始配送',
            successMessage: '已开始配送',
          }),
        )
      } else if (order.fulfillmentStatus === 'out_for_delivery') {
        actions.push(
          buildFulfillmentAction(order, {
            key: 'fulfillment:delivery-complete',
            to: 'completed',
            label: '确认已送达',
            description:
              '履约状态将从「配送中」更新为「已完成」。此操作完成后订单结束，不能撤销。',
            confirmTitle: '确认已送达',
            confirmButton: '确认已送达',
            successMessage: '已确认送达',
            finalReminder: '请先确认顾客已实际收到商品，再标记送达。',
          }),
        )
      }
    } else if (order.fulfillment === 'express') {
      if (order.fulfillmentStatus === 'unfulfilled') {
        actions.push(
          buildFulfillmentAction(order, {
            key: 'fulfillment:express-ship',
            to: 'shipped',
            label: '填写快递并发货',
            description:
              '填写快递公司与快递单号后，履约状态将从「待履约」更新为「已发货」，并记录发货时间。',
            confirmTitle: '填写快递并发货',
            confirmButton: '确认发货',
            successMessage: '已发货',
            requiresTracking: true,
          }),
        )
      } else if (order.fulfillmentStatus === 'shipped') {
        actions.push(
          buildFulfillmentAction(order, {
            key: 'fulfillment:express-complete',
            to: 'completed',
            label: '确认已签收',
            description:
              '履约状态将从「已发货」更新为「已完成」。此操作完成后订单结束，不能撤销。',
            confirmTitle: '确认已签收',
            confirmButton: '确认已签收',
            successMessage: '已确认签收',
            finalReminder: '请先确认物流已签收或顾客已实际收到商品。',
          }),
        )
      }
    }
  }

  return actions
}

/**
 * 已支付且仍在处理中，但制作尚未达到 ready 时，给出履约动作被锁定的解释。
 */
export function getFulfillmentWaitingHint(order: AdminOrder): string | null {
  if (order.paymentStatus !== 'paid') return null
  if (isOrderCancelled(order) || order.fulfillmentStatus === 'completed') return null
  if (isFulfillmentUnlocked(order)) return null
  if (order.fulfillment === 'express') {
    return '备货完成后（制作状态达到「已备好」），才会显示「填写快递并发货」操作。'
  }
  if (order.fulfillment === 'pickup') {
    return '制作状态达到「已备好」后，才会显示「已备好，开放取货」操作。'
  }
  if (order.fulfillment === 'local_delivery') {
    return '制作状态达到「已备好」后，才会显示「开始配送」操作。'
  }
  return '制作完成后才会显示履约操作。'
}

/**
 * 当处理面板没有可执行动作时，解释「为什么不能操作」。
 * 有可执行动作时返回 null。
 */
export function getOrderPanelNote(order: AdminOrder): OrderPanelNote | null {
  const cancelReason = getCancelReasonLabel(order.cancelReason)

  if (order.paymentStatus === 'refunding') {
    return {
      tone: 'danger',
      title: '退款处理中',
      message: isOrderCancelled(order)
        ? `订单已关闭（${cancelReason}），款项在关单后到账，目前等待退款处理；没有可推进的制作或履约操作。`
        : '款项正在等待退款处理，当前没有可推进的制作或履约操作。',
    }
  }

  if (isOrderCancelled(order)) {
    const cancelledAt = order.cancelledAt ? `（${formatDateTime(order.cancelledAt)}）` : ''
    return {
      tone: 'muted',
      title: '订单已取消',
      message: `取消原因：${cancelReason}${cancelledAt}。已取消订单不能进入制作或履约，也不能恢复。`,
    }
  }

  if (order.paymentStatus === 'unpaid') {
    const expiry = order.reservationExpiresAt
      ? `预占有效期至 ${formatDateTime(order.reservationExpiresAt)}（本地时间），超时未支付将自动取消并释放名额。`
      : ''
    return {
      tone: 'warn',
      title: '等待顾客支付',
      message: `等待顾客支付，不能进入制作或履约。${expiry}后台不提供手动标记已支付。`,
    }
  }

  if (order.paymentStatus === 'refunded') {
    return {
      tone: 'muted',
      title: '订单已退款',
      message: '款项已退回，订单已关闭，没有后续制作或履约操作。',
    }
  }

  if (order.paymentStatus !== 'paid') {
    return {
      tone: 'muted',
      title: '当前不可流转',
      message: `支付状态为「${getPaymentMeta(String(order.paymentStatus)).label}」，仅已支付订单可以进入制作或履约。`,
    }
  }

  if (order.fulfillmentStatus === 'completed') {
    return {
      tone: 'success',
      title: '订单已完成',
      message: '顾客已取货，或商品已送达 / 签收。订单履约已完成，没有后续操作。',
    }
  }

  if (getOrderActions(order).length > 0) return null

  return {
    tone: 'muted',
    title: '暂无可执行的下一步',
    message: '当前状态组合下没有合法的流转动作，请刷新订单或联系技术同事核对状态。',
  }
}

/** 订单是否处于「需要店员处理」的状态（用于列表克制的视觉强调） */
export function isOrderActionable(order: AdminOrder): boolean {
  return getOrderActions(order).length > 0
}

/** 列表与移动端操作条上的下一步提示文案 */
export function getNextStepLabel(order: AdminOrder): string {
  const actions = getOrderActions(order)
  if (actions.length > 0) return actions[0]!.label
  if (getFulfillmentWaitingHint(order)) {
    if (order.productionStatus === 'in_progress') return '制作中 · 等待制作完成'
    if (order.fulfillment === 'express') return '待备货'
    return '待制作'
  }
  if (order.paymentStatus === 'unpaid' && !isOrderCancelled(order)) return '等待顾客支付'
  if (order.paymentStatus === 'refunding') return '退款处理中'
  if (isOrderCancelled(order)) return '已取消'
  if (order.fulfillmentStatus === 'completed') return '已完成'
  if (order.paymentStatus === 'refunded') return '已退款'
  return '无需处理'
}
