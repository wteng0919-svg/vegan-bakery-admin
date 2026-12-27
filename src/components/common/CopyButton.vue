<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { Check, CopyDocument } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'

const props = withDefaults(
  defineProps<{
    text: string
    /** 无障碍标签与悬停提示，例如「复制订单号」 */
    label?: string
    /** 复制成功后的轻提示 */
    message?: string
  }>(),
  {
    label: '复制',
    message: '已复制',
  },
)

const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-1000px'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const ok = document.execCommand('copy')
  document.body.removeChild(textarea)
  if (!ok) throw new Error('copy failed')
}

async function handleCopy(event: MouseEvent): Promise<void> {
  event.preventDefault()
  event.stopPropagation()
  if (!props.text) return
  try {
    await writeClipboard(props.text)
    copied.value = true
    ElMessage.success(props.message)
    if (resetTimer) clearTimeout(resetTimer)
    resetTimer = setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    ElMessage.warning('复制失败，请手动选择复制')
  }
}

onBeforeUnmount(() => {
  if (resetTimer) clearTimeout(resetTimer)
})
</script>

<template>
  <el-button
    class="copy-button"
    text
    size="small"
    :aria-label="label"
    :title="label"
    @click="handleCopy"
  >
    <el-icon :size="15">
      <Check v-if="copied" />
      <CopyDocument v-else />
    </el-icon>
  </el-button>
</template>

<style scoped>
.copy-button {
  padding: 4px;
  height: 26px;
  width: 26px;
  min-width: 26px;
  color: var(--text-soft);
  vertical-align: middle;
}

.copy-button:hover,
.copy-button:focus-visible {
  color: var(--brand);
  background: var(--brand-soft);
}
</style>
