<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import type { PromotionChannel, PromotionSettings, PromotionUpdatePayload } from '@/types'
import StatusTag from '@/components/common/StatusTag.vue'
import { updatePromotion } from '@/services/settingsService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { centsToYuanInput, formatMoney } from '@/utils/money'
import {
  buildPromotionUpdatePayload,
  formatCentsDetail,
  isMoneyInputDirty,
  parseSettingsMoney,
} from '@/utils/settings'

const props = defineProps<{
  rule: PromotionSettings
  channel: PromotionChannel
  title: string
  description?: string
}>()

const emit = defineEmits<{
  saved: [rule: PromotionSettings]
  'dirty-change': [value: boolean]
}>()

const FIELD_LABELS: Record<string, string> = {
  label: '满减文案',
  thresholdCents: '使用门槛',
  discountCents: '优惠金额',
  isActive: '启用状态',
}

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitErrorMessage = ref('')
const submitErrorField = ref('')
const noChanges = ref(false)
const baseline = ref<PromotionSettings>({ ...props.rule })

const form = reactive({
  label: '',
  thresholdYuan: '',
  discountYuan: '',
  isActive: true,
})

const dirty = computed(() => {
  const source = baseline.value
  return (
    form.label.trim() !== source.label ||
    isMoneyInputDirty(form.thresholdYuan, source.thresholdCents) ||
    isMoneyInputDirty(form.discountYuan, source.discountCents) ||
    form.isActive !== source.isActive
  )
})

const submitErrorText = computed(() => {
  if (!submitErrorMessage.value) return ''
  const label = FIELD_LABELS[submitErrorField.value]
  return label ? `${submitErrorMessage.value}（字段：${label}）` : submitErrorMessage.value
})

const savedStatusMeta = computed(() =>
  baseline.value.isActive
    ? ({ label: '当前启用中', tone: 'success' } as const)
    : ({ label: '当前已停用', tone: 'muted' } as const),
)

watch(
  dirty,
  (value) => {
    emit('dirty-change', value)
  },
  { immediate: true },
)

watch(
  () => props.rule,
  (rule) => {
    applyRule(rule)
    clearFeedback()
    void nextTick(() => formRef.value?.clearValidate())
  },
)

function applyRule(rule: PromotionSettings): void {
  baseline.value = { ...rule }
  form.label = rule.label ?? ''
  form.thresholdYuan = centsToYuanInput(rule.thresholdCents)
  form.discountYuan = centsToYuanInput(rule.discountCents)
  form.isActive = Boolean(rule.isActive)
}

applyRule(props.rule)

function serverFieldError(formField: string): string | undefined {
  if (!submitErrorMessage.value) return undefined
  const map: Record<string, string> = {
    label: 'label',
    thresholdYuan: 'thresholdCents',
    discountYuan: 'discountCents',
    isActive: 'isActive',
  }
  return map[formField] === submitErrorField.value ? submitErrorMessage.value : undefined
}

function clearFeedback(): void {
  if (submitErrorMessage.value) {
    submitErrorMessage.value = ''
    submitErrorField.value = ''
  }
  if (noChanges.value) noChanges.value = false
}

const labelRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const text = (value ?? '').trim()
    if (!text) {
      callback(new Error('请填写满减文案'))
      return
    }
    if (text.length > 128) {
      callback(new Error('满减文案最多 128 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const thresholdRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseSettingsMoney(value ?? '', '使用门槛')
    if (!result.ok) {
      callback(new Error(result.message))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const discountRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const discount = parseSettingsMoney(value ?? '', '优惠金额')
    if (!discount.ok) {
      callback(new Error(discount.message))
      return
    }
    const threshold = parseSettingsMoney(form.thresholdYuan, '使用门槛')
    if (threshold.ok && discount.cents > threshold.cents) {
      callback(
        new Error(
          `优惠金额不能大于门槛金额（当前门槛 ${formatMoney(threshold.cents)}，优惠 ${formatMoney(discount.cents)}）`,
        ),
      )
      return
    }
    callback()
  },
  trigger: 'blur',
}

const rules: FormRules = {
  label: [labelRule],
  thresholdYuan: [thresholdRule],
  discountYuan: [discountRule],
}

function discardChanges(): void {
  if (saving.value) return
  applyRule(baseline.value)
  clearFeedback()
  void nextTick(() => formRef.value?.clearValidate())
}

function isSaving(): boolean {
  return saving.value
}

async function confirmDeactivateIfNeeded(payload: PromotionUpdatePayload): Promise<boolean> {
  if (payload.isActive !== false || !baseline.value.isActive) return true
  try {
    await ElMessageBox.confirm(
      `停用后：顾客端 /checkout/options 不再返回「${props.title}」的满减规则，新试算（Quote）不再计算这个满减；历史订单金额保持不变，规则记录会保留并可随时重新启用。是否确认停用并保存？`,
      `确认停用「${props.title}」满减规则？`,
      {
        confirmButtonText: '确认停用并保存',
        cancelButtonText: '取消',
        type: 'warning',
        distinguishCancelAndClose: true,
      },
    )
    return true
  } catch {
    return false
  }
}

async function handleSave(): Promise<void> {
  if (saving.value || !formRef.value) return
  let valid = false
  try {
    valid = await formRef.value.validate()
  } catch {
    valid = false
  }
  if (!valid) {
    noChanges.value = false
    return
  }

  const threshold = parseSettingsMoney(form.thresholdYuan, '使用门槛')
  const discount = parseSettingsMoney(form.discountYuan, '优惠金额')
  if (!threshold.ok || !discount.ok) {
    submitErrorMessage.value = '金额输入尚未通过校验，请检查使用门槛与优惠金额。'
    submitErrorField.value = ''
    return
  }

  const payload = buildPromotionUpdatePayload(baseline.value, {
    label: form.label.trim(),
    thresholdCents: threshold.cents,
    discountCents: discount.cents,
    isActive: form.isActive,
  })
  if (Object.keys(payload).length === 0) {
    submitErrorMessage.value = ''
    submitErrorField.value = ''
    noChanges.value = true
    return
  }
  if (!(await confirmDeactivateIfNeeded(payload))) return

  saving.value = true
  submitErrorMessage.value = ''
  submitErrorField.value = ''
  noChanges.value = false
  try {
    // 返回对象作为新基线并通知父面板更新对应卡片
    const updated = await updatePromotion(props.channel, payload)
    baseline.value = { ...updated }
    form.label = updated.label
    form.thresholdYuan = centsToYuanInput(updated.thresholdCents)
    form.discountYuan = centsToYuanInput(updated.discountCents)
    form.isActive = Boolean(updated.isActive)
    emit('saved', updated)
    ElMessage.success(`「${props.title}」自动满减规则已保存`)
  } catch (error) {
    if (isAbortedError(error)) return
    submitErrorMessage.value = getAdminErrorMessage(error, '满减规则保存失败，请稍后重试')
    submitErrorField.value = isAdminApiError(error) ? error.field ?? '' : ''
  } finally {
    saving.value = false
  }
}

defineExpose({ discardChanges, isSaving })
</script>

<template>
  <section class="promotion-card panel" :aria-label="`${title} 自动满减规则`">
    <header class="promotion-card__head">
      <div class="promotion-card__titles">
        <h3 class="promotion-card__title">
          {{ title }}
          <span class="channel-chip mono">{{ channel }}</span>
        </h3>
        <p v-if="description" class="promotion-card__desc">{{ description }}</p>
      </div>
      <div class="promotion-card__state">
        <StatusTag :meta="savedStatusMeta" />
        <span v-if="dirty" class="settings-state-chip is-dirty">有未保存修改</span>
        <span v-else class="settings-state-chip is-saved">已同步后端</span>
      </div>
    </header>
    <div class="promotion-card__divider" />

    <div class="promotion-card__body">
      <el-alert
        v-if="submitErrorText"
        class="settings-alert"
        type="error"
        show-icon
        :title="submitErrorText"
        @close="clearFeedback"
      />
      <el-alert
        v-if="noChanges"
        class="settings-alert"
        type="info"
        :closable="false"
        show-icon
        title="没有需要保存的修改。调整任意字段后再保存，只会提交发生变化的字段。"
      />
      <el-alert
        v-if="baseline.isActive && !form.isActive"
        class="settings-alert"
        type="warning"
        :closable="false"
        show-icon
        title="已关闭（尚未保存）：保存后顾客端 /checkout/options 不再返回该规则，新报价不再计算此满减；历史订单金额不变，规则记录保留，可随时重新启用。"
      />
      <el-alert
        v-else-if="!baseline.isActive && form.isActive"
        class="settings-alert"
        type="info"
        :closable="false"
        show-icon
        title="已开启（尚未保存）：保存后该满减规则会重新出现在公共配置中，并对新报价生效。"
      />

      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        :disabled="saving"
        class="settings-form"
        @submit.prevent="handleSave"
      >
        <el-form-item label="规则文案 label（必填）" prop="label" :error="serverFieldError('label')">
          <el-input
            v-model="form.label"
            maxlength="128"
            show-word-limit
            placeholder="例如：西安鲜作满 ¥268 减 ¥20"
            autocomplete="off"
            :aria-label="`${title}满减文案`"
            @input="clearFeedback"
          />
          <p class="settings-field-hint">
            对应 promotions[].label，展示在顾客端满减提示中；请与实际使用门槛、优惠金额保持一致，最多 128 字。
          </p>
        </el-form-item>

        <div class="promotion-card__money-grid">
          <el-form-item
            label="使用门槛（元）"
            prop="thresholdYuan"
            :error="serverFieldError('thresholdYuan')"
          >
            <el-input
              v-model="form.thresholdYuan"
              inputmode="decimal"
              maxlength="16"
              placeholder="例如 268.00"
              autocomplete="off"
              :aria-label="`${title}满减门槛（元）`"
              @input="clearFeedback"
            >
              <template #suffix>元</template>
            </el-input>
            <p class="settings-field-hint">
              对应 thresholdCents；按元输入，精确转整数分（0 元合法）。当前后端：{{ formatCentsDetail(baseline.thresholdCents) }}。
            </p>
          </el-form-item>

          <el-form-item
            label="优惠金额（元）"
            prop="discountYuan"
            :error="serverFieldError('discountYuan')"
          >
            <el-input
              v-model="form.discountYuan"
              inputmode="decimal"
              maxlength="16"
              placeholder="例如 20.00"
              autocomplete="off"
              :aria-label="`${title}满减优惠（元）`"
              @input="clearFeedback"
            >
              <template #suffix>元</template>
            </el-input>
            <p class="settings-field-hint">
              对应 discountCents；不能大于使用门槛，且非负。当前后端：{{ formatCentsDetail(baseline.discountCents) }}。
            </p>
          </el-form-item>
        </div>

        <el-form-item label="启用状态" :error="serverFieldError('isActive')">
          <div class="settings-switch-row">
            <el-switch
              v-model="form.isActive"
              :disabled="saving"
              :aria-label="`${title}满减启用状态`"
              @change="clearFeedback"
            />
            <span class="settings-switch-row__label" :class="form.isActive ? 'is-on' : 'is-off'">
              {{ form.isActive ? '启用（新报价参与满减）' : '停用（公共配置不返回）' }}
            </span>
          </div>
          <p class="settings-field-hint">
            停用后 /checkout/options 不再返回此规则，新 Quote 不再计算这个满减；历史订单金额不变。重新启用后对新报价生效。
          </p>
        </el-form-item>
      </el-form>
    </div>

    <footer class="promotion-card__footer">
      <el-button :disabled="saving || !dirty" @click="discardChanges">放弃修改</el-button>
      <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSave">
        {{ saving ? '正在保存…' : '保存修改' }}
      </el-button>
    </footer>
  </section>
</template>

<style scoped>
.promotion-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.promotion-card__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 14px 16px 11px;
}

.promotion-card__titles {
  flex: 1 1 220px;
  min-width: 0;
}

.promotion-card__title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  font-size: 15px;
  font-weight: 650;
  color: var(--text);
  line-height: 1.45;
}

.channel-chip {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  color: var(--text-soft);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.6;
}

.promotion-card__desc {
  margin-top: 2px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-soft);
}

.promotion-card__state {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  flex: none;
}

.promotion-card__divider {
  height: 1px;
  background: var(--line-soft);
}

.promotion-card__body {
  padding: 13px 16px 4px;
  flex: 1;
}

.promotion-card__money-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 12px;
}

.promotion-card__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 16px 14px;
  border-top: 1px solid var(--line-soft);
  background: var(--surface-muted);
}

.promotion-card__footer .el-button {
  margin-left: 0;
}

@media (max-width: 520px) {
  .promotion-card__money-grid {
    grid-template-columns: 1fr;
  }
  .promotion-card__footer .el-button {
    flex: 1 1 120px;
  }
}
</style>
