<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import { Right } from '@element-plus/icons-vue'
import StatusTag from '@/components/common/StatusTag.vue'
import {
  getFulfillmentStatusMeta,
  getProductionMeta,
  type StatusMeta,
} from '@/utils/labels'
import type { OrderAction, OrderActionSubmitPayload } from '@/utils/orderWorkflow'

const props = defineProps<{
  modelValue: boolean
  action: OrderAction | null
  submitting: boolean
  errorMessage: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  submit: [payload: OrderActionSubmitPayload]
  'clear-error': []
}>()

const formRef = ref<FormInstance>()
const form = reactive({
  trackingCompany: '',
  trackingNo: '',
  note: '',
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const requiresTracking = computed(() => Boolean(props.action?.requiresTracking))

function trimmedRequiredRule(label: string, maxLength: number) {
  return {
    validator: (
      _rule: unknown,
      value: string,
      callback: (error?: Error) => void,
    ): void => {
      const text = (value ?? '').trim()
      if (!text) {
        callback(new Error(`请填写${label}`))
        return
      }
      if (text.length > maxLength) {
        callback(new Error(`${label}最多 ${maxLength} 个字符`))
        return
      }
      callback()
    },
    trigger: 'blur',
  }
}

const noteRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if ((value ?? '').length > 255) {
      callback(new Error('备注最多 255 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const rules = computed<FormRules>(() => ({
  trackingCompany: requiresTracking.value ? [trimmedRequiredRule('快递公司', 64)] : [],
  trackingNo: requiresTracking.value ? [trimmedRequiredRule('快递单号', 64)] : [],
  note: [noteRule],
}))

function metaFor(value: string): StatusMeta {
  if (!props.action) return { label: value, tone: 'muted' }
  return props.action.statusKind === 'production'
    ? getProductionMeta(value)
    : getFulfillmentStatusMeta(value)
}

const fromMeta = computed(() => metaFor(props.action?.fromValue ?? ''))
const toMeta = computed(() => metaFor(props.action?.toValue ?? ''))

function resetForm(): void {
  form.trackingCompany = ''
  form.trackingNo = ''
  form.note = ''
}

watch(
  () => [props.modelValue, props.action?.key] as const,
  ([open]) => {
    if (!open) return
    resetForm()
    emit('clear-error')
    void nextTick(() => {
      formRef.value?.clearValidate()
    })
  },
)

function handleBeforeClose(done: () => void): void {
  if (props.submitting) return
  done()
}

function onFieldInput(): void {
  if (props.errorMessage) emit('clear-error')
}

async function handleSubmit(): Promise<void> {
  if (props.submitting || !props.action) return
  const formEl = formRef.value
  if (!formEl) return
  let valid = false
  try {
    valid = await formEl.validate()
  } catch {
    valid = false
  }
  if (!valid) return

  const action = props.action
  const payload: OrderActionSubmitPayload = {
    action,
    note: form.note.trim() || null,
  }
  if (action.requiresTracking) {
    payload.trackingCompany = form.trackingCompany.trim()
    payload.trackingNo = form.trackingNo.trim()
  }
  emit('submit', payload)
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="action?.confirmTitle ?? '确认操作'"
    width="560px"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
    :before-close="handleBeforeClose"
    append-to-body
    class="order-action-dialog"
  >
    <template v-if="action">
      <p class="action-desc">{{ action.description }}</p>

      <div class="transition-box" aria-label="即将发生的状态变更">
        <div class="transition-box__side">
          <span class="transition-box__key">{{ action.statusLabel }}</span>
          <StatusTag :meta="fromMeta" />
        </div>
        <el-icon class="transition-box__arrow" :size="18" aria-hidden="true"><Right /></el-icon>
        <div class="transition-box__side transition-box__side--to">
          <span class="transition-box__key">更新为</span>
          <StatusTag :meta="toMeta" />
        </div>
      </div>

      <el-alert
        v-if="action.finalReminder"
        class="dialog-alert"
        type="warning"
        :closable="false"
        show-icon
        :title="action.finalReminder"
      />

      <el-alert
        v-if="errorMessage"
        class="dialog-alert"
        type="error"
        show-icon
        :title="errorMessage"
        @close="emit('clear-error')"
      />

      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        :disabled="submitting"
        class="action-form"
        @submit.prevent="handleSubmit"
      >
        <template v-if="action.requiresTracking">
          <div class="tracking-grid">
            <el-form-item label="快递公司" prop="trackingCompany">
              <el-input
                v-model="form.trackingCompany"
                placeholder="例如：顺丰速运"
                maxlength="64"
                clearable
                autocomplete="off"
                aria-label="快递公司"
                @input="onFieldInput"
              />
            </el-form-item>
            <el-form-item label="快递单号" prop="trackingNo">
              <el-input
                v-model="form.trackingNo"
                placeholder="请输入快递单号"
                maxlength="64"
                clearable
                autocomplete="off"
                aria-label="快递单号"
                @input="onFieldInput"
              />
            </el-form-item>
          </div>
          <p class="form-hint">
            快递公司与快递单号为必填项，各最多 64 个字符。发货后会记录快递信息与发货时间；物流轨迹查询暂未接入。
          </p>
        </template>

        <el-form-item label="备注（选填）" prop="note">
          <el-input
            v-model="form.note"
            type="textarea"
            :rows="2"
            maxlength="255"
            show-word-limit
            placeholder="填写给团队的备注，会记录在订单事件中"
            aria-label="操作备注（选填）"
            @input="onFieldInput"
          />
        </el-form-item>

        <button type="submit" class="sr-only" tabindex="-1" :disabled="submitting">
          提交确认
        </button>
      </el-form>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="submitting" @click="visible = false">取消</el-button>
        <el-button
          type="primary"
          :loading="submitting"
          :disabled="submitting || !action"
          @click="handleSubmit"
        >
          {{ submitting ? '正在提交…' : action?.confirmButton ?? '确认' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.action-desc {
  font-size: 14px;
  line-height: 1.7;
  color: var(--text-regular);
}

.transition-box {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
}

.transition-box__side {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.transition-box__key {
  font-size: 12px;
  color: var(--text-soft);
}

.transition-box__arrow {
  color: var(--brand);
  flex: none;
  margin-top: 14px;
}

.dialog-alert {
  margin-top: 12px;
}

.action-form {
  margin-top: 14px;
}

.action-form :deep(.el-form-item) {
  margin-bottom: 14px;
}

.tracking-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 12px;
}

.form-hint {
  margin: -4px 0 12px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 560px) {
  .tracking-grid {
    grid-template-columns: 1fr;
  }
  .transition-box {
    gap: 8px;
    padding: 10px 11px;
  }
  .dialog-footer {
    flex-direction: row-reverse;
  }
  .dialog-footer .el-button {
    flex: 1;
    margin-left: 0;
  }
}
</style>
