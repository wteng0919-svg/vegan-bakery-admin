<script setup lang="ts">
import { ref } from 'vue'
import { Delete, Plus } from '@element-plus/icons-vue'

const props = withDefaults(
  defineProps<{
    modelValue: string[]
    /** 用于提示文案，例如「配料」「过敏原」 */
    itemLabel: string
    placeholder?: string
    maxItems?: number
    maxItemLength?: number
    disabled?: boolean
  }>(),
  {
    placeholder: '',
    maxItems: 50,
    maxItemLength: 200,
    disabled: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string[]]
}>()

const draft = ref('')
const inputError = ref('')

function addItem(): void {
  const text = draft.value.trim()
  if (!text) {
    inputError.value = `请输入${props.itemLabel}内容（空内容不会添加）`
    return
  }
  if (text.length > props.maxItemLength) {
    inputError.value = `单项最多 ${props.maxItemLength} 个字`
    return
  }
  if (props.modelValue.length >= props.maxItems) {
    inputError.value = `最多添加 ${props.maxItems} 项`
    return
  }
  if (props.modelValue.includes(text)) {
    inputError.value = `已存在相同${props.itemLabel}`
    return
  }
  emit('update:modelValue', [...props.modelValue, text])
  draft.value = ''
  inputError.value = ''
}

function removeItem(index: number): void {
  emit(
    'update:modelValue',
    props.modelValue.filter((_, itemIndex) => itemIndex !== index),
  )
}

function onDraftInput(): void {
  if (inputError.value) inputError.value = ''
}
</script>

<template>
  <div class="list-editor" :class="{ 'is-disabled': disabled }">
    <ul v-if="modelValue.length > 0" class="list-editor__items">
      <li v-for="(item, index) in modelValue" :key="`${index}-${item}`" class="list-editor__item">
        <span class="list-editor__index num">{{ index + 1 }}</span>
        <span class="list-editor__text">{{ item }}</span>
        <el-button
          link
          type="danger"
          size="small"
          :icon="Delete"
          :disabled="disabled"
          :aria-label="`移除第 ${index + 1} 项${itemLabel}：${item}`"
          @click="removeItem(index)"
        >
          移除
        </el-button>
      </li>
    </ul>
    <p v-else class="list-editor__empty">尚未添加{{ itemLabel }}。逐项添加后按顺序保存，不会按逗号拆词。</p>

    <div class="list-editor__add">
      <el-input
        v-model="draft"
        :maxlength="maxItemLength"
        :placeholder="placeholder || `输入一项${itemLabel}，按回车或点击添加`"
        :disabled="disabled || modelValue.length >= maxItems"
        :aria-label="`新增${itemLabel}`"
        @input="onDraftInput"
        @keydown.enter.prevent="addItem"
      >
        <template #suffix>
          <span class="list-editor__count num">{{ modelValue.length }}/{{ maxItems }}</span>
        </template>
      </el-input>
      <el-button
        :icon="Plus"
        :disabled="disabled || modelValue.length >= maxItems"
        @click="addItem"
      >
        添加
      </el-button>
    </div>
    <p v-if="inputError" class="list-editor__error" role="alert">{{ inputError }}</p>
    <p class="list-editor__hint">
      每项去除首尾空白后单独提交；空行不会提交，单项不超过 {{ maxItemLength }} 字，最多 {{ maxItems }} 项。
    </p>
  </div>
</template>

<style scoped>
.list-editor {
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 100%;
  min-width: 0;
}

.list-editor__items {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.list-editor__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--line-soft);
  background: var(--surface-muted);
  font-size: 12.5px;
  line-height: 1.5;
}

.list-editor__index {
  flex: none;
  width: 18px;
  height: 18px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 11px;
  font-weight: 650;
}

.list-editor__text {
  flex: 1;
  min-width: 0;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.list-editor__empty {
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px dashed var(--line);
  color: var(--text-soft);
  font-size: 12.5px;
  line-height: 1.55;
}

.list-editor__add {
  display: flex;
  align-items: center;
  gap: 8px;
}

.list-editor__add .el-input {
  flex: 1;
  min-width: 0;
}

.list-editor__count {
  font-size: 11.5px;
  color: var(--text-faint);
}

.list-editor__error {
  color: var(--danger-ink);
  font-size: 12px;
  line-height: 1.5;
}

.list-editor__hint {
  color: var(--text-soft);
  font-size: 12px;
  line-height: 1.5;
}
</style>
