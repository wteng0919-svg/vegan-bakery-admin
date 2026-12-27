<script setup lang="ts">
import { computed } from 'vue'
import {
  CircleCheckFilled,
  InfoFilled,
  Lock,
  WarningFilled,
} from '@element-plus/icons-vue'
import type { AdminOrder } from '@/types'
import {
  getFulfillmentWaitingHint,
  getOrderPanelNote,
  type OrderAction,
  type OrderPanelNote,
} from '@/utils/orderWorkflow'

const props = defineProps<{
  order: AdminOrder
  actions: OrderAction[]
  /** 正在提交时禁用按钮，防止重复点击 */
  submitting?: boolean
  submittingActionKey?: string | null
  /** 仅 Vite 开发环境且 paymentStatus === 'refunding' 时为 true */
  showDevRefund?: boolean
  devRefunding?: boolean
}>()

const emit = defineEmits<{
  select: [action: OrderAction]
  'dev-refund': []
}>()

const waitingHint = computed(() => getFulfillmentWaitingHint(props.order))
const note = computed<OrderPanelNote | null>(() => getOrderPanelNote(props.order))
const noteIcon = computed(() => {
  if (!note.value) return InfoFilled
  if (note.value.tone === 'success') return CircleCheckFilled
  if (note.value.tone === 'danger' || note.value.tone === 'warn') return WarningFilled
  return InfoFilled
})

function handleSelect(action: OrderAction): void {
  if (props.submitting) return
  emit('select', action)
}
</script>

<template>
  <section class="action-panel panel" aria-label="订单处理">
    <div class="action-panel__head">
      <div>
        <h2 class="action-panel__title">订单处理</h2>
        <p class="action-panel__subtitle">只显示当前状态下合法的下一步</p>
      </div>
      <span v-if="actions.length > 0 && !submitting" class="action-panel__badge">可处理</span>
    </div>

    <div class="action-panel__body">
      <div v-if="actions.length > 0" class="action-list">
        <button
          v-for="action in actions"
          :key="action.key"
          type="button"
          class="action-btn"
          :class="[`action-btn--${action.variant}`, { 'is-busy': submitting && submittingActionKey === action.key }]"
          :disabled="submitting"
          @click="handleSelect(action)"
        >
          <span class="action-btn__head">
            <span class="action-btn__label">{{ action.label }}</span>
            <span v-if="action.requiresTracking" class="action-btn__flag">需填写快递信息</span>
            <span v-else-if="action.finalReminder" class="action-btn__flag">完成后结束订单</span>
          </span>
          <span class="action-btn__desc">{{ action.description }}</span>
        </button>
      </div>

      <div v-if="note && actions.length === 0" class="panel-note" :class="`tone-${note.tone}`" role="status">
        <el-icon class="panel-note__icon" :size="18" aria-hidden="true">
          <component :is="noteIcon" />
        </el-icon>
        <div class="panel-note__text">
          <p class="panel-note__title">{{ note.title }}</p>
          <p class="panel-note__message">{{ note.message }}</p>
        </div>
      </div>

      <div v-if="waitingHint" class="panel-hint" role="note">
        <el-icon :size="15" aria-hidden="true"><Lock /></el-icon>
        <span>{{ waitingHint }}</span>
      </div>

      <div v-if="showDevRefund" class="dev-refund">
        <div class="dev-refund__tag">
          <el-icon :size="13" aria-hidden="true"><WarningFilled /></el-icon>
          仅开发环境 · 非正式微信退款
        </div>
        <p class="dev-refund__title">开发环境模拟退款</p>
        <p class="dev-refund__text">
          仅用于联调「关单后到账」异常路径：调用后端模拟退款接口，把支付状态从「退款处理中」更新为「已退款」，不会发生真实资金退回。生产构建不显示此入口。
        </p>
        <el-button
          type="warning"
          plain
          :loading="devRefunding"
          :disabled="devRefunding"
          @click="emit('dev-refund')"
        >
          {{ devRefunding ? '正在处理…' : '开发环境模拟退款' }}
        </el-button>
      </div>

      <p class="action-panel__foot">
        每次操作都会写入订单事件；页面状态以后端返回的最新订单为准，不做本地猜测。
      </p>
    </div>
  </section>
</template>

<style scoped>
.action-panel {
  overflow: hidden;
}

.action-panel__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid var(--line-soft);
  background: linear-gradient(180deg, #fbf7f1 0%, var(--surface) 100%);
}

.action-panel__title {
  font-size: 16px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.35;
}

.action-panel__subtitle {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--text-soft);
}

.action-panel__badge {
  flex: none;
  padding: 2px 9px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.action-panel__body {
  padding: 14px 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.action-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.action-btn {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 11px 13px;
  border-radius: 10px;
  border: 1px solid transparent;
  text-align: left;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}

.action-btn:disabled {
  opacity: 0.6;
}

.action-btn--primary {
  background: var(--brand);
  border-color: var(--brand-dark);
  color: #fff9f1;
  box-shadow: 0 6px 16px -10px rgba(90, 52, 24, 0.65);
}

.action-btn--primary:hover:not(:disabled) {
  background: #97603a;
}

.action-btn--primary:active:not(:disabled) {
  background: var(--brand-dark);
}

.action-btn--primary .action-btn__desc {
  color: #f6e6d5;
}

.action-btn--secondary {
  background: var(--surface);
  border-color: var(--brand);
  color: var(--brand-dark);
}

.action-btn--secondary:hover:not(:disabled) {
  background: var(--brand-tint);
}

.action-btn--secondary .action-btn__desc {
  color: var(--text-soft);
}

.action-btn__head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 8px;
}

.action-btn__label {
  font-size: 15px;
  font-weight: 650;
  line-height: 1.4;
}

.action-btn__flag {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
}

.action-btn--primary .action-btn__flag {
  background: rgba(255, 248, 239, 0.18);
  color: #fff3e4;
}

.action-btn--secondary .action-btn__flag {
  background: var(--brand-soft);
  color: var(--brand-dark);
}

.action-btn__desc {
  font-size: 12.5px;
  line-height: 1.55;
}

.panel-note {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px solid var(--tone-line);
  background: var(--tone-bg);
  color: var(--tone-ink);
}

.panel-note__icon {
  flex: none;
  margin-top: 1px;
}

.panel-note__title {
  font-size: 13.5px;
  font-weight: 650;
}

.panel-note__message {
  margin-top: 2px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.panel-hint {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 9px 11px;
  border-radius: 9px;
  background: var(--surface-muted);
  border: 1px dashed var(--line-strong);
  color: var(--text-soft);
  font-size: 12.5px;
  line-height: 1.6;
}

.panel-hint .el-icon {
  flex: none;
  margin-top: 2px;
}

.dev-refund {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  padding: 12px;
  border-radius: 10px;
  border: 1px dashed var(--warn-line);
  background: #fffaf2;
}

.dev-refund__tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 4px;
  background: var(--warn-bg);
  color: var(--warn-ink);
  font-size: 11.5px;
  font-weight: 650;
}

.dev-refund__title {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text);
}

.dev-refund__text {
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.action-panel__foot {
  margin-top: 2px;
  padding-top: 10px;
  border-top: 1px dashed var(--line-soft);
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
}

@media (max-width: 480px) {
  .action-panel__head {
    padding: 14px 14px 10px;
  }
  .action-panel__body {
    padding: 12px 14px 14px;
  }
}
</style>
