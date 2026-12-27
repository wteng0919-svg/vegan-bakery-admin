<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import type { StoreSettings } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import { fetchStoreSettings, updateStoreSettings } from '@/services/settingsService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { buildStoreUpdatePayload, type StoreFormValues } from '@/utils/settings'

const emit = defineEmits<{
  'dirty-change': [value: boolean]
}>()

const FIELD_LABELS: Record<string, string> = {
  name: '门店名称',
  address: '门店地址',
  hours: '营业时间',
  phone: '联系电话',
  closedNote: '店休说明',
  cityLabel: '城市标签',
}

const gate = createLatestGate()
const formRef = ref<FormInstance>()

const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const saving = ref(false)
const baseline = ref<StoreSettings | null>(null)
const submitErrorMessage = ref('')
const submitErrorField = ref('')
const noChanges = ref(false)

const form = reactive<StoreFormValues>({
  name: '',
  address: '',
  hours: '',
  phone: '',
  closedNote: '',
  cityLabel: '',
})

const dirty = computed(() => {
  if (!baseline.value) return false
  return Object.keys(buildStoreUpdatePayload(baseline.value, form)).length > 0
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

function requiredTrimmedRule(label: string, maxLength: number) {
  return {
    validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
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

function optionalTrimmedRule(label: string, maxLength: number) {
  return {
    validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
      if ((value ?? '').trim().length > maxLength) {
        callback(new Error(`${label}最多 ${maxLength} 个字符`))
        return
      }
      callback()
    },
    trigger: 'blur',
  }
}

const rules: FormRules = {
  name: [requiredTrimmedRule('门店名称', 128)],
  address: [requiredTrimmedRule('门店地址', 255)],
  hours: [optionalTrimmedRule('营业时间', 128)],
  phone: [optionalTrimmedRule('联系电话', 64)],
  closedNote: [optionalTrimmedRule('店休说明', 255)],
  cityLabel: [optionalTrimmedRule('城市标签', 64)],
}

function applyForm(source: StoreSettings): void {
  form.name = source.name ?? ''
  form.address = source.address ?? ''
  form.hours = source.hours ?? ''
  form.phone = source.phone ?? ''
  form.closedNote = source.closedNote ?? ''
  form.cityLabel = source.cityLabel ?? ''
}

function clearFeedback(): void {
  if (submitErrorMessage.value) {
    submitErrorMessage.value = ''
    submitErrorField.value = ''
  }
  if (noChanges.value) noChanges.value = false
}

async function loadData(): Promise<void> {
  const token = gate.begin()
  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  try {
    const result = await fetchStoreSettings(token.signal)
    if (!token.isLatest()) return
    baseline.value = { ...result }
    applyForm(result)
    clearFeedback()
    loaded.value = true
    void nextTick(() => formRef.value?.clearValidate())
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    errorMessage.value = getAdminErrorMessage(error, '门店资料加载失败，请稍后重试')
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

  const payload = buildStoreUpdatePayload(baseline.value, form)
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
    // 后端返回更新后的门店对象；直接作为新基线，不做乐观成功
    const updated = await updateStoreSettings(payload)
    baseline.value = { ...updated }
    applyForm(updated)
    ElMessage.success('门店资料已保存，公共结算配置将使用新资料')
  } catch (error) {
    if (isAbortedError(error)) return
    submitErrorMessage.value = getAdminErrorMessage(error, '门店资料保存失败，请稍后重试')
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
  <section class="panel settings-panel" aria-label="门店资料">
    <div class="settings-panel__header">
      <div class="settings-panel__titles">
        <h2 class="settings-panel__title">门店资料</h2>
        <p class="settings-panel__subtitle">
          维护顾客端公共结算配置中的默认自取门店展示信息。保存只影响保存后的公共配置、新报价与新订单，历史订单中的门店快照不会被回写。
        </p>
      </div>
      <div class="settings-panel__state">
        <span v-if="loaded && dirty" class="settings-state-chip is-dirty">有未保存修改</span>
        <span v-else-if="loaded" class="settings-state-chip is-saved">已同步后端</span>
      </div>
    </div>
    <div class="settings-panel__divider" />

    <div v-if="loading && !loaded" class="settings-skeleton" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载门店资料…</span>
      <el-skeleton animated :rows="5" />
    </div>
    <div v-else-if="errorMessage && !loaded" class="settings-error">
      <ErrorState
        title="门店资料加载失败"
        :message="errorMessage"
        retry-label="重新加载门店资料"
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

        <div class="settings-readonly-strip">
          <span class="settings-readonly-strip__label">门店 id</span>
          <span class="mono">{{ baseline.id }}</span>
          <span class="settings-readonly-strip__hint">
            创建后不可修改，用于历史订单快照与配置一致性；保存时不会提交 id。
          </span>
        </div>

        <el-form
          ref="formRef"
          :model="form"
          :rules="rules"
          label-position="top"
          :disabled="saving"
          class="settings-form"
          @submit.prevent="handleSave"
        >
          <div class="settings-form-grid">
            <el-form-item label="门店名称（必填）" prop="name" :error="serverFieldError('name')">
              <el-input
                v-model="form.name"
                maxlength="128"
                show-word-limit
                placeholder="展示在顾客端自取门店卡片中的名称"
                autocomplete="off"
                aria-label="门店名称"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">对应 /checkout/options 的 store.name；必填，最多 128 字。</p>
            </el-form-item>

            <el-form-item label="联系电话（选填）" prop="phone" :error="serverFieldError('phone')">
              <el-input
                v-model="form.phone"
                maxlength="64"
                show-word-limit
                placeholder="展示用联系电话，可填写真实号码或说明"
                autocomplete="off"
                aria-label="联系电话"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">
                对应 store.phone。当前为展示文本，不做电话号码格式强限制，按实际门店情况填写即可（最多 64 字）。
              </p>
            </el-form-item>

            <el-form-item
              label="门店地址（必填）"
              prop="address"
              class="span-2"
              :error="serverFieldError('address')"
            >
              <el-input
                v-model="form.address"
                maxlength="255"
                show-word-limit
                placeholder="顾客自取时看到的具体门店地址"
                autocomplete="off"
                aria-label="门店地址"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">对应 store.address；必填，最多 255 字。</p>
            </el-form-item>

            <el-form-item label="营业时间（选填）" prop="hours" :error="serverFieldError('hours')">
              <el-input
                v-model="form.hours"
                maxlength="128"
                show-word-limit
                placeholder="例如：10:00–19:00"
                autocomplete="off"
                aria-label="营业时间"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">对应 store.hours；展示文本，可留空，最多 128 字。</p>
            </el-form-item>

            <el-form-item
              label="城市标签 cityLabel（选填）"
              prop="cityLabel"
              :error="serverFieldError('cityLabel')"
            >
              <el-input
                v-model="form.cityLabel"
                maxlength="64"
                show-word-limit
                placeholder="例如：西安（后台内部标签）"
                autocomplete="off"
                aria-label="城市标签"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">
                对应后台字段 cityLabel；当前公共 /checkout/options 的 store 未返回该字段，是否对外展示以真实接口为准。
              </p>
            </el-form-item>

            <el-form-item
              label="店休说明（选填）"
              prop="closedNote"
              class="span-2"
              :error="serverFieldError('closedNote')"
            >
              <el-input
                v-model="form.closedNote"
                type="textarea"
                :rows="2"
                maxlength="255"
                show-word-limit
                placeholder="例如：每周一店休"
                aria-label="店休说明"
                @input="clearFeedback"
              />
              <p class="settings-field-hint">
                对应 store.closedNote；展示在顾客端门店营业时间之后，可清空，最多 255 字。
              </p>
            </el-form-item>
          </div>

          <p class="settings-form-note">
            保存时只提交发生变化的字段：name、address、hours、phone、closedNote、cityLabel；不提交 id。保存成功后
            /checkout/options 的 store 会反映最新名称、地址、营业时间、电话与店休说明；cityLabel 当前不在公共
            store 返回结构中。
          </p>
        </el-form>
      </div>

      <div class="settings-panel__footer">
        <span class="settings-panel__footer-hint">修改仅影响保存后的新配置、新报价与新订单</span>
        <el-button :disabled="saving || !dirty" @click="discardChanges">放弃修改</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSave">
          {{ saving ? '正在保存…' : '保存修改' }}
        </el-button>
      </div>
    </template>
  </section>
</template>
