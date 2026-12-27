<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import type { FormInstance, FormRules } from 'element-plus'
import type { AdminCategory, CategoryCreatePayload, CategoryUpdatePayload } from '@/types'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createAdminCategory, updateAdminCategory } from '@/services/catalogService'
import {
  CATEGORY_ID_PATTERN,
  integerErrorText,
  parseIntegerInput,
} from '@/utils/validators'

const props = defineProps<{
  modelValue: boolean
  category: AdminCategory | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [category: AdminCategory, mode: 'create' | 'edit']
}>()

const INT_MIN = -2_147_483_648
const INT_MAX = 2_147_483_647

const formRef = ref<FormInstance>()
const saving = ref(false)
const submitError = ref('')
const noChanges = ref(false)

const form = reactive({
  id: '',
  name: '',
  description: '',
  sortOrder: '0',
  isActive: true,
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const isEdit = computed(() => props.category !== null)

const idRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if (isEdit.value) {
      callback()
      return
    }
    const text = (value ?? '').trim()
    if (!text) {
      callback()
      return
    }
    if (!CATEGORY_ID_PATTERN.test(text)) {
      callback(
        new Error(
          '分类标识只能使用小写字母、数字、下划线、连字符，且以字母或数字开头，最长 32 位',
        ),
      )
      return
    }
    callback()
  },
  trigger: 'blur',
}

const nameRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const text = (value ?? '').trim()
    if (!text) {
      callback(new Error('请填写分类名称'))
      return
    }
    if (text.length > 64) {
      callback(new Error('分类名称最多 64 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const descriptionRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    if ((value ?? '').trim().length > 255) {
      callback(new Error('分类描述最多 255 个字符'))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const sortOrderRule = {
  validator: (_rule: unknown, value: string, callback: (error?: Error) => void): void => {
    const result = parseIntegerInput(value ?? '', { min: INT_MIN, max: INT_MAX })
    if (!result.ok) {
      callback(new Error(integerErrorText(result, '排序', '整数')))
      return
    }
    callback()
  },
  trigger: 'blur',
}

const rules: FormRules = {
  id: [idRule],
  name: [nameRule],
  description: [descriptionRule],
  sortOrder: [sortOrderRule],
}

function initForm(): void {
  const category = props.category
  if (category) {
    form.id = category.id
    form.name = category.name
    form.description = category.description ?? ''
    form.sortOrder = String(category.sortOrder)
    form.isActive = category.isActive
  } else {
    form.id = ''
    form.name = ''
    form.description = ''
    form.sortOrder = '0'
    form.isActive = true
  }
}

watch(
  [() => props.modelValue, () => props.category?.id],
  ([open]) => {
    if (!open) return
    initForm()
    submitError.value = ''
    noChanges.value = false
    void nextTick(() => formRef.value?.clearValidate())
  },
)

function handleBeforeClose(done: () => void): void {
  if (saving.value) return
  done()
}

function onFieldInput(): void {
  if (submitError.value) submitError.value = ''
  if (noChanges.value) noChanges.value = false
}

function buildCreatePayload(): CategoryCreatePayload {
  const payload: CategoryCreatePayload = {
    name: form.name.trim(),
    description: form.description.trim(),
    sortOrder: (parseIntegerInput(form.sortOrder, { min: INT_MIN, max: INT_MAX }) as { ok: true; value: number }).value,
    isActive: form.isActive,
  }
  const id = form.id.trim()
  if (id) payload.id = id
  return payload
}

function buildUpdatePayload(category: AdminCategory): CategoryUpdatePayload {
  const payload: CategoryUpdatePayload = {}
  const name = form.name.trim()
  if (name !== category.name) payload.name = name

  const description = form.description.trim()
  if (description !== (category.description ?? '')) payload.description = description

  const sortOrder = parseIntegerInput(form.sortOrder, { min: INT_MIN, max: INT_MAX })
  if (sortOrder.ok && sortOrder.value !== category.sortOrder) payload.sortOrder = sortOrder.value

  if (form.isActive !== category.isActive) payload.isActive = form.isActive
  return payload
}

async function confirmDisableIfNeeded(category: AdminCategory): Promise<boolean> {
  if (!category.isActive || form.isActive) return true
  try {
    await ElMessageBox.confirm(
      `停用分类「${category.name}」后：公共导航将不再展示该分类，该分类下的 ${category.productCount} 个商品也不会向顾客销售；分类记录、商品记录及历史订单数据都会保留，可随时重新启用。`,
      `确认停用分类「${category.name}」？`,
      {
        confirmButtonText: '确认停用分类',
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

async function handleSubmit(): Promise<void> {
  if (saving.value) return
  if (!formRef.value) return
  let valid = false
  try {
    valid = await formRef.value.validate()
  } catch {
    valid = false
  }
  if (!valid) return

  if (props.category) {
    const payload = buildUpdatePayload(props.category)
    if (Object.keys(payload).length === 0) {
      noChanges.value = true
      submitError.value = ''
      return
    }
    if (!(await confirmDisableIfNeeded(props.category))) return

    saving.value = true
    submitError.value = ''
    noChanges.value = false
    try {
      const updated = await updateAdminCategory(props.category.id, payload)
      emit('saved', updated, 'edit')
      visible.value = false
    } catch (error) {
      if (isAbortedError(error)) return
      submitError.value = getAdminErrorMessage(error, '分类保存失败，请稍后重试')
    } finally {
      saving.value = false
    }
    return
  }

  saving.value = true
  submitError.value = ''
  noChanges.value = false
  try {
    const created = await createAdminCategory(buildCreatePayload())
    emit('saved', created, 'create')
    visible.value = false
  } catch (error) {
    if (isAbortedError(error)) return
    submitError.value = getAdminErrorMessage(error, '分类创建失败，请稍后重试')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="isEdit && category ? `编辑分类 · ${category.name}` : '新建分类'"
    width="600px"
    :close-on-click-modal="false"
    :close-on-press-escape="!saving"
    :show-close="!saving"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <el-alert
      v-if="submitError"
      class="dialog-alert"
      type="error"
      show-icon
      :title="submitError"
      @close="submitError = ''"
    />
    <el-alert
      v-if="noChanges"
      class="dialog-alert"
      type="info"
      :closable="false"
      show-icon
      title="没有需要保存的修改。调整任意字段后再保存，只会提交发生变化的字段。"
    />

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-position="top"
      :disabled="saving"
      class="category-form"
      @submit.prevent="handleSubmit"
    >
      <el-form-item :label="isEdit ? '分类标识 id（创建后不可修改）' : '分类标识 id（选填，不填由后端生成）'" prop="id">
        <el-input
          v-model="form.id"
          :readonly="isEdit"
          :disabled="isEdit && !saving"
          maxlength="32"
          placeholder="例如 seasonal-cakes；留空由后端自动生成 cat-xxxxxxxx"
          autocomplete="off"
          class="mono-input"
          aria-label="分类标识 id"
          @input="onFieldInput"
        />
        <p class="field-hint">
          只能使用小写字母、数字、下划线、连字符，且以字母或数字开头，最长 32 位；创建后不可修改。留空时由后端自动生成
          <span class="mono">cat-xxxxxxxx</span>。
        </p>
      </el-form-item>

      <el-form-item label="分类名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="64"
          show-word-limit
          placeholder="展示在顾客端分类导航中的名称"
          autocomplete="off"
          aria-label="分类名称"
          @input="onFieldInput"
        />
      </el-form-item>

      <el-form-item label="分类描述（选填）" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="2"
          maxlength="255"
          show-word-limit
          placeholder="一句话说明该分类包含的商品"
          aria-label="分类描述"
          @input="onFieldInput"
        />
      </el-form-item>

      <div class="form-grid">
        <el-form-item label="排序值" prop="sortOrder">
          <el-input
            v-model="form.sortOrder"
            inputmode="numeric"
            placeholder="数值越小越靠前，例如 10"
            autocomplete="off"
            aria-label="分类排序值"
            @input="onFieldInput"
          />
          <p class="field-hint">后台与公共导航按「排序值, id」升序排列；仅提交整数。</p>
        </el-form-item>

        <el-form-item label="启用状态">
          <div class="active-box">
            <el-switch
              v-model="form.isActive"
              aria-label="分类启用状态"
              @change="onFieldInput"
            />
            <span class="active-box__label" :class="form.isActive ? 'is-on' : 'is-off'">
              {{ form.isActive ? '启用（公共导航展示）' : '停用（公共端隐藏）' }}
            </span>
          </div>
          <p class="field-hint">
            停用后公共导航不再展示该分类，其下商品也不会向顾客销售；后台记录与历史数据保留，可随时重新启用。
          </p>
        </el-form-item>
      </div>

      <p class="form-note">
        分类不支持物理删除。保存后以后端返回值为准；重复分类 id 会返回 409 并在此弹窗中显示原因。
      </p>

      <button type="submit" class="sr-only" tabindex="-1" :disabled="saving">保存分类</button>
    </el-form>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="saving" @click="visible = false">取消</el-button>
        <el-button type="primary" :loading="saving" :disabled="saving" @click="handleSubmit">
          {{
            saving
              ? '正在保存…'
              : isEdit
                ? '保存修改'
                : '创建分类'
          }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.dialog-alert {
  margin-bottom: 12px;
}

.category-form :deep(.el-form-item) {
  margin-bottom: 15px;
}

.mono-input :deep(.el-input__inner) {
  font-family: var(--font-mono);
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 14px;
}

.field-hint {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
}

.active-box {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 32px;
}

.active-box__label {
  font-size: 13px;
  font-weight: 600;
}

.active-box__label.is-on {
  color: var(--success-ink);
}

.active-box__label.is-off {
  color: var(--muted-ink);
}

.form-note {
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--surface-muted);
  border: 1px dashed var(--line);
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 640px) {
  .form-grid {
    grid-template-columns: 1fr;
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
