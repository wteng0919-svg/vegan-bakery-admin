<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import type { CancellationSettings } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import {
  fetchCancellationSettings,
  updateCancellationSettings,
} from '@/services/settingsService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import {
  buildCancellationUpdatePayload,
  type CancellationFormValues,
} from '@/utils/settings'

const emit = defineEmits<{
  'dirty-change': [value: boolean]
}>()

const FIELD_LABELS: Record<string, string> = {
  short: '简短说明 short',
  full: '完整说明 full',
}

const gate = createLatestGate()
const formRef = ref<FormInstance>()

const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const saving = ref(false)
const baseline = ref<CancellationSettings | null>(null)
const submitErrorMessage = ref('')
const submitErrorField = ref('')
const noChanges = ref(false)

const form = reactive<CancellationFormValues>({
  short: '',
  full: '',
})

const dirty = computed(() => {
  const source = baseline.value
  if (!source) return false
  return (
    form.short.trim() !== (source.short ?? '') || form.full.trim() !== (source.full ?? '')
  )
})

const submitErrorText = computed(() => {
  if (!submitErrorMessage.value) return ''
  const label = FIELD_LABELS[submitErrorField.value]
  return label ? `${submitErrorMessage.value}（字段：${label}）` : submitErrorMessage.value
})

watch(
  dirty,
  (value) => {
    emit('dirty-change', value)
  },
  { immediate: true },
)

function serverFieldError(field: string): string | undefined {
  if (!submitErrorMessage.value || submitErrorField.value !== field) return undefined
  return submitErrorMessage.value
}

function clearFeedback(): void {
  if (submitErrorMessage.value) {
    submitErrorMessage.value = ''
    submitErrorField.value = ''
  }
  if (noChanges.value) noChanges.value = false
}

function requiredRule(label: string, maxLength: number) {
  return {
    validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
      const raw = value ?? ''
      const text = raw.trim()
      if (!text) {
        callback(new Error(`请填写${label}`))
        return
      }
      if (raw.length > maxLength || text.length > maxLength) {
        callback(new Error(`${label}最多 ${maxLength} 个字`))
        return
      }
      callback()
    },
    trigger: 'blur',
  }
}

const rules: FormRules = {
  short: [requiredRule('简短说明', 200)],
  full: [requiredRule('完整说明', 2000)],
}

function applyForm(source: CancellationSettings): void {
  form.short = source.short ?? ''
  form.full = source.full ?? ''
}

async function loadData(): Promise<void> {
  const token = gate.begin()
  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  try {
    const result = await fetchCancellationSettings(token.signal)
    if (!token.isLatest()) return
    baseline.value = { ...result }
    applyForm(result)
    clearFeedback()
    loaded.value = true
    void nextTick(() => formRef.value?.clearValidate())
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    errorMessage.value = getAdminErrorMessage(error, '取消说明加载失败，请稍后重试')
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function retryLoad(): void {
  void loadData()
}

function discardChanges(): void {
  if (!baseline.value || saving.value) return
  applyForm(baseline.value)
  clearFeedback()
  void nextTick(() => formRef.value?.clearValidate())
}

async function refresh(): Promise<void> {
  if (saving.value) return
  await loadData()
}

async function handleSave(): Promise<void> {
  if (saving.value || !baseline.value || !formRef.value) return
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

  const payload = buildCancellationUpdatePayload(baseline.value, form)
  if (Object.keys(payload).length === 0) {
    submitErrorMessage.value = ''
    submitErrorField.value = ''
    noChanges.value = true
    return
  }

  saving.value = true
  submitErrorMessage.value = ''
  submitErrorField.value = ''
  noChanges.value = false
  try {
    // 返回值为后端去除首尾空白后的最新文案，作为新基线
    const updated = await updateCancellationSettings(payload)
    baseline.value = { ...updated }
    applyForm(updated)
    ElMessage.success('取消与退款说明已保存，新订单将使用新文案快照')
  } catch (error) {
    if (isAbortedError(error)) return
    submitErrorMessage.value = getAdminErrorMessage(error, '取消说明保存失败，请稍后重试')
    submitErrorField.value = isAdminApiError(error) ? error.field ?? '' : ''
  } finally {
    saving.value = false
  }
}

void loadData()

onBeforeUnmount(() => {
  gate.cancel()
})

defineExpose({ refresh, discardChanges })
</script>

<template>
  <section class="panel settings-panel" aria-label="取消与退款说明">
    <div class="settings-panel__header">
      <div class="settings-panel__titles">
        <h2 class="settings-panel__title">取消与退款说明</h2>
        <p class="settings-panel__subtitle">
          维护顾客端展示的取消说明。short 用于简短提示，full 是顾客结算与下单时看到的完整规则；新订单会把 full 保存为 cancelPolicy 快照，修改后不改变历史订单说明。
        </p>
      </div>
      <div class="settings-panel__state">
        <span v-if="loaded && dirty" class="settings-state-chip is-dirty">有未保存修改</span>
        <span v-else-if="loaded" class="settings-state-chip is-saved">已同步后端</span>
      </div>
    </div>
    <div class="settings-panel__divider" />

    <div v-if="loading && !loaded" class="settings-skeleton" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载取消与退款说明…</span>
      <el-skeleton animated :rows="5" />
    </div>
    <div v-else-if="errorMessage && !loaded" class="settings-error">
      <ErrorState
        title="取消与退款说明加载失败"
        :message="errorMessage"
        retry-label="重新加载取消说明"
        @retry="retryLoad"
      />
    </div>

    <template v-else-if="loaded && baseline">
      <div class="settings-panel__body">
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

        <el-alert type="info" :closable="false" show-icon class="settings-alert">
          <template #title>取消说明的生效范围</template>
          short 用于简短提示，full 是顾客端结算页与下单时展示的完整取消规则；新订单会把 full 保存为
          cancelPolicy 快照，修改后只影响后续新订单，旧订单的取消说明保持下单时快照不变。
        </el-alert>

        <el-alert type="warning" :closable="false" show-icon class="settings-alert">
          <template #title>正式上线前请核对文案</template>
          当前说明中可能仍包含「演示支付 / 前端模拟」等开发阶段表述。可按实际规则改为正式文案，但后台不会自动生成或替您确认新的退款政策，也不会使真实退款自动生效；正式上线前请结合实际支付与退款流程确认说明。
        </el-alert>

        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          label-position="top"
          :disabled="saving"
          class="settings-form"
          @submit.prevent="handleSave"
        >
          <el-form-item prop="short" :error="serverFieldError('short')">
            <template #label>
              <span class="label-row">
                <span>简短说明 short（必填，1–200 字）</span>
                <span
                  class="char-count"
                  :class="{ 'is-over': form.short.length > 200 }"
                  aria-live="polite"
                >
                  {{ form.short.length }} / 200 字
                </span>
              </span>
            </template>
            <el-input
              v-model="form.short"
              type="textarea"
              :rows="2"
              placeholder="用于简短提示场景的取消说明，必填"
              aria-label="简短说明 short"
              @input="clearFeedback"
            />
            <p class="settings-field-hint">
              必填，1–200 字，不能只填空格；对应 /checkout/options 的 cancellation.short。超过 200 字时字数会即时变红并阻止保存。
            </p>
          </el-form-item>

          <el-form-item prop="full" :error="serverFieldError('full')">
            <template #label>
              <span class="label-row">
                <span>完整说明 full（必填，1–2000 字）</span>
                <span
                  class="char-count"
                  :class="{ 'is-over': form.full.length > 2000 }"
                  aria-live="polite"
                >
                  {{ form.full.length }} / 2000 字
                </span>
              </span>
            </template>
            <el-input
              v-model="form.full"
              type="textarea"
              :autosize="{ minRows: 5, maxRows: 16 }"
              resize="vertical"
              placeholder="顾客结算和下单时看到的完整取消与退款说明，必填"
              aria-label="完整说明 full"
              @input="clearFeedback"
            />
            <p class="settings-field-hint">
              必填，1–2000 字，不能只填空格；对应 /checkout/options 的 cancellation.full，并会成为新订单的
              cancelPolicy 快照。文本框可随内容伸展，超过 2000 字时字数会即时变红并阻止保存。
            </p>
          </el-form-item>

          <p class="settings-form-note">
            保存时只提交发生变化的字段：short、full；空值或超长会被前后端校验拦截。保存成功后公共 /checkout/options
            的 cancellation 立即返回新文案，新订单保存新的 full 快照，历史订单不回写。
          </p>
        </el-form>
      </div>

      <div class="settings-panel__footer">
        <span class="settings-panel__footer-hint">修改仅影响保存后的新配置与新订单快照</span>
        <el-button :disabled="saving || !dirty" @click="discardChanges">放弃修改</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSave">
          {{ saving ? '正在保存…' : '保存修改' }}
        </el-button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 10px;
  width: 100%;
}

.char-count {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-soft);
  font-variant-numeric: tabular-nums;
}

.char-count.is-over {
  color: var(--danger-ink);
  font-weight: 700;
}
</style>
