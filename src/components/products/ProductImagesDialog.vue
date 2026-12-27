<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Bottom,
  Delete,
  Refresh,
  Star,
  StarFilled,
  Top,
  Upload,
} from '@element-plus/icons-vue'
import type { AdminProductImage, Product } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import {
  fetchProductImages,
  removeProductImage,
  reorderProductImages,
  updateProductImage,
  uploadProductImage,
} from '@/services/catalogService'
import {
  getAdminErrorMessage,
  isAbortedError,
  isAdminApiError,
} from '@/services/http'
import { createLatestGate } from '@/utils/abort'
import { formatFileSize } from '@/utils/assets'
import { showErrorToast } from '@/utils/feedback'

const props = defineProps<{
  modelValue: boolean
  product: Product | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  'images-changed': [images: AdminProductImage[]]
  'product-updated': [product: Product]
}>()

interface UploadResult {
  key: string
  name: string
  size: number
  note: string
  status: 'pending' | 'uploading' | 'success' | 'error'
  message: string
}

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const FRONTEND_HINT_MAX_BYTES = 5 * 1024 * 1024

const gate = createLatestGate()

const images = ref<AdminProductImage[]>([])
const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
const actionBusy = ref(false)
const actionLabel = ref('')
const uploadAlt = ref('')
const uploadAsPrimary = ref(false)
const uploadResults = ref<UploadResult[]>([])
const fileInputRef = ref<HTMLInputElement | null>(null)
const savingAltId = ref<number | null>(null)

const altDrafts = reactive<Record<number, string>>({})
const altServerValues = reactive<Record<number, string>>({})
let uploadSeq = 0

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

const imageUrls = computed(() => images.value.map((image) => image.url))
const primaryImage = computed(
  () => images.value.find((image) => image.isPrimary) ?? null,
)
const anyUploading = computed(() =>
  uploadResults.value.some((item) => item.status === 'uploading' || item.status === 'pending'),
)

function isCurrentProduct(productId: string): boolean {
  return Boolean(productId) && props.product?.id === productId
}

function syncAltDrafts(list: AdminProductImage[]): void {
  const ids = new Set(list.map((image) => image.id))
  for (const key of Object.keys(altDrafts)) {
    const id = Number(key)
    if (!ids.has(id)) {
      delete altDrafts[id]
      delete altServerValues[id]
    }
  }
  for (const image of list) {
    const prevServer = altServerValues[image.id]
    const draft = altDrafts[image.id]
    const dirty = draft !== undefined && prevServer !== undefined && draft !== prevServer
    if (!dirty) altDrafts[image.id] = image.altText
    altServerValues[image.id] = image.altText
  }
}

function resetDialogState(): void {
  gate.cancel()
  images.value = []
  loading.value = false
  loaded.value = false
  loadError.value = ''
  actionBusy.value = false
  actionLabel.value = ''
  uploadAlt.value = ''
  uploadAsPrimary.value = false
  uploadResults.value = []
  savingAltId.value = null
  for (const key of Object.keys(altDrafts)) delete altDrafts[Number(key)]
  for (const key of Object.keys(altServerValues)) delete altServerValues[Number(key)]
  if (fileInputRef.value) fileInputRef.value.value = ''
}

async function loadImages(productId: string, mode: 'reset' | 'refresh' = 'reset'): Promise<void> {
  const token = gate.begin()
  loading.value = true
  if (mode === 'reset') {
    loadError.value = ''
    loaded.value = false
  }
  try {
    const result = await fetchProductImages(productId, token.signal)
    if (!token.isLatest()) return
    images.value = result
    syncAltDrafts(result)
    loaded.value = true
    loadError.value = ''
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    const message = getAdminErrorMessage(error, '图片列表加载失败，请稍后重试')
    if (mode === 'reset' || !loaded.value) {
      images.value = []
      loaded.value = false
      loadError.value = message
    } else {
      showErrorToast(`刷新图片失败：${message}`)
    }
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

watch(
  [() => props.modelValue, () => props.product?.id],
  ([open, productId]) => {
    if (!open) {
      gate.cancel()
      loading.value = false
      return
    }
    if (!productId) return
    resetDialogState()
    void loadImages(productId, 'reset')
  },
)

function handleBeforeClose(done: () => void): void {
  if (actionBusy.value) return
  done()
}

function retryLoad(): void {
  if (!props.product) return
  loadError.value = ''
  void loadImages(props.product.id, 'reset')
}

function manualRefresh(): void {
  if (actionBusy.value || !props.product) return
  void loadImages(props.product.id, loaded.value ? 'refresh' : 'reset')
}

/* ----------------------------- 上传 ----------------------------- */

function triggerFilePicker(): void {
  if (actionBusy.value) return
  fileInputRef.value?.click()
}

function uploadPrecheckNote(file: File): string {
  const notes: string[] = []
  if (file.type && !ALLOWED_MIME_TYPES.includes(file.type)) {
    notes.push(`前端提示：${file.type} 不在 JPEG / PNG / WebP 范围内，将由后端按真实内容校验`)
  } else if (!file.type) {
    notes.push('前端提示：未识别到文件类型，将由后端按真实内容校验')
  }
  if (file.size > FRONTEND_HINT_MAX_BYTES) {
    notes.push('前端提示：超过默认 5MB 上限，将由后端校验')
  }
  return notes.join('；')
}

function patchUploadResult(key: string, patch: Partial<UploadResult>): void {
  uploadResults.value = uploadResults.value.map((item) =>
    item.key === key ? { ...item, ...patch } : item,
  )
}

function onFileInputChange(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (files.length > 0) void uploadFiles(files)
}

async function uploadFiles(files: File[]): Promise<void> {
  if (actionBusy.value || !props.product || files.length === 0) return
  const productId = props.product.id
  const altText = uploadAlt.value.trim()
  const setPrimary = uploadAsPrimary.value

  actionBusy.value = true
  savingAltId.value = null
  const newItems: UploadResult[] = files.map((file) => {
    uploadSeq += 1
    return {
      key: `upload-${uploadSeq}`,
      name: file.name || '未命名文件',
      size: file.size,
      note: uploadPrecheckNote(file),
      status: 'pending',
      message: '等待上传',
    }
  })
  uploadResults.value = [...newItems, ...uploadResults.value]

  let successCount = 0
  let failCount = 0
  for (let index = 0; index < files.length; index += 1) {
    if (!isCurrentProduct(productId)) break
    const file = files[index]!
    const item = newItems[index]!
    patchUploadResult(item.key, { status: 'uploading', message: '上传中…' })
    actionLabel.value = `正在上传第 ${index + 1} / ${files.length} 张：${item.name}`
    try {
      // 逐个顺序上传，每次只提交一个 file 字段；多选时仅第一张按「设为主图」处理
      const uploaded = await uploadProductImage(productId, {
        file,
        altText: altText || undefined,
        isPrimary: setPrimary && index === 0,
      })
      if (!isCurrentProduct(productId)) break
      successCount += 1
      patchUploadResult(item.key, {
        status: 'success',
        message: `上传成功 · ${uploaded.width}×${uploaded.height}px · ${formatFileSize(uploaded.sizeBytes)}`,
      })
      // 重新读取图片列表，确保主图标记与后端一致（不会保留两个主图）
      const latest = await fetchProductImages(productId)
      if (!isCurrentProduct(productId)) break
      images.value = latest
      syncAltDrafts(latest)
      emit('images-changed', latest)
    } catch (error) {
      if (isAbortedError(error)) {
        patchUploadResult(item.key, { status: 'error', message: '请求已取消' })
        failCount += 1
        break
      }
      failCount += 1
      const message = getAdminErrorMessage(error, '图片上传失败，请稍后重试')
      patchUploadResult(item.key, { status: 'error', message })
      if (isAdminApiError(error) && error.code === 'UNAUTHORIZED') break
    }
  }

  actionBusy.value = false
  actionLabel.value = ''

  if (successCount > 0 && failCount === 0) {
    ElMessage.success(`已成功上传 ${successCount} 张图片`)
  } else if (successCount > 0 && failCount > 0) {
    ElMessage.warning(`成功上传 ${successCount} 张，${failCount} 张失败，请查看上传结果中的真实原因`)
  } else if (failCount > 0) {
    ElMessage.error(`上传失败（${failCount} 张），请查看上传结果中的真实原因`)
  }
}

function clearUploadResults(): void {
  if (actionBusy.value) return
  uploadResults.value = []
}

/* ----------------------------- 说明文字 ----------------------------- */

function altDraftOf(image: AdminProductImage): string {
  return altDrafts[image.id] ?? image.altText
}

function setAltDraft(image: AdminProductImage, value: string): void {
  altDrafts[image.id] = value
}

function isAltDirty(image: AdminProductImage): boolean {
  return (altDrafts[image.id] ?? image.altText).trim() !== image.altText
}

async function saveAlt(image: AdminProductImage): Promise<void> {
  if (actionBusy.value || !props.product || !isAltDirty(image)) return
  const productId = props.product.id
  const nextAlt = (altDrafts[image.id] ?? '').trim()
  actionBusy.value = true
  savingAltId.value = image.id
  try {
    const updated = await updateProductImage(productId, image.id, { altText: nextAlt })
    if (!isCurrentProduct(productId)) return
    images.value = images.value.map((item) =>
      item.id === image.id ? { ...item, altText: updated.altText } : item,
    )
    altDrafts[image.id] = updated.altText
    altServerValues[image.id] = updated.altText
    emit('images-changed', images.value)
    ElMessage.success('图片说明已保存')
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(getAdminErrorMessage(error, '图片说明保存失败，请稍后重试'))
    }
  } finally {
    actionBusy.value = false
    savingAltId.value = null
  }
}

/* ----------------------------- 主图 ----------------------------- */

async function reloadLatestImages(productId: string): Promise<AdminProductImage[] | null> {
  const latest = await fetchProductImages(productId)
  if (!isCurrentProduct(productId)) return null
  images.value = latest
  syncAltDrafts(latest)
  emit('images-changed', latest)
  return latest
}

async function setPrimary(image: AdminProductImage): Promise<void> {
  if (actionBusy.value || !props.product || image.isPrimary) return
  const productId = props.product.id
  actionBusy.value = true
  actionLabel.value = '正在设置主图…'
  try {
    await updateProductImage(productId, image.id, { isPrimary: true })
    const latest = await reloadLatestImages(productId)
    if (latest) ElMessage.success('已设为商品主图，原主图已自动取消')
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(getAdminErrorMessage(error, '设置主图失败，请稍后重试'))
    }
  } finally {
    actionBusy.value = false
    actionLabel.value = ''
  }
}

async function unsetPrimary(image: AdminProductImage): Promise<void> {
  if (actionBusy.value || !props.product || !image.isPrimary) return
  // 仅剩一张时绝不发送会触发 422 的取消主图请求
  if (images.value.length <= 1) return
  try {
    await ElMessageBox.confirm(
      `取消「${image.altText || `图片 #${image.id}`}」的主图标记后，后端会按当前图片顺序自动把下一张展示图片设为主图；商品仍会保留一张主图。`,
      '确认取消主图标记？',
      {
        confirmButtonText: '确认取消主图',
        cancelButtonText: '取消',
        type: 'warning',
        distinguishCancelAndClose: true,
      },
    )
  } catch {
    return
  }
  if (images.value.length <= 1) return
  const productId = props.product.id
  actionBusy.value = true
  actionLabel.value = '正在取消主图标记…'
  try {
    await updateProductImage(productId, image.id, { isPrimary: false })
    const latest = await reloadLatestImages(productId)
    if (latest) ElMessage.success('已取消原主图，后端已自动选择新的主图')
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(getAdminErrorMessage(error, '取消主图失败，请稍后重试'))
    }
  } finally {
    actionBusy.value = false
    actionLabel.value = ''
  }
}

/* ----------------------------- 排序 ----------------------------- */

async function moveImage(index: number, delta: number): Promise<void> {
  if (actionBusy.value || !props.product) return
  const target = index + delta
  if (target < 0 || target >= images.value.length) return
  const productId = props.product.id
  const nextIds = images.value.map((image) => image.id)
  const current = nextIds[index]!
  nextIds[index] = nextIds[target]!
  nextIds[target] = current

  actionBusy.value = true
  actionLabel.value = delta < 0 ? '正在保存图片顺序（上移）…' : '正在保存图片顺序（下移）…'
  try {
    // PUT images/order 必须包含当前全部展示图片且不重复；以后端返回的最新顺序为准
    const latest = await reorderProductImages(productId, nextIds)
    if (!isCurrentProduct(productId)) return
    images.value = latest
    syncAltDrafts(latest)
    emit('images-changed', latest)
    ElMessage.success('图片顺序已保存')
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(getAdminErrorMessage(error, '图片排序保存失败，顺序未改变，请稍后重试'))
    }
  } finally {
    actionBusy.value = false
    actionLabel.value = ''
  }
}

/* ----------------------------- 移除 ----------------------------- */

async function removeImage(image: AdminProductImage): Promise<void> {
  if (actionBusy.value || !props.product) return
  try {
    await ElMessageBox.confirm(
      `确认从「${props.product.name}」的商品展示中移除这张图片？只会从商品展示中撤下，磁盘文件和历史订单中的图片仍会保留，其他展示图片不受影响。`,
      '确认移除展示图片？',
      {
        confirmButtonText: '确认移除展示图片',
        cancelButtonText: '取消',
        type: 'warning',
        distinguishCancelAndClose: true,
      },
    )
  } catch {
    return
  }
  const productId = props.product.id
  actionBusy.value = true
  actionLabel.value = '正在移除展示图片…'
  try {
    // DELETE 返回更新后的完整后台商品
    const updated = await removeProductImage(productId, image.id)
    if (!isCurrentProduct(productId)) return
    const latestImages = updated.images ?? []
    images.value = latestImages
    syncAltDrafts(latestImages)
    emit('product-updated', updated)
    ElMessage.success('已从商品展示中移除图片，文件与历史订单图片仍保留')
  } catch (error) {
    if (!isAbortedError(error)) {
      showErrorToast(getAdminErrorMessage(error, '移除图片失败，请稍后重试'))
    }
  } finally {
    actionBusy.value = false
    actionLabel.value = ''
  }
}

function contentTypeLabel(contentType: string): string {
  if (contentType === 'image/jpeg') return 'JPEG'
  if (contentType === 'image/png') return 'PNG'
  if (contentType === 'image/webp') return 'WebP'
  return contentType || '—'
}

function uploadStatusText(status: UploadResult['status']): string {
  if (status === 'pending') return '等待上传'
  if (status === 'uploading') return '上传中…'
  if (status === 'success') return '成功'
  return '失败'
}

onBeforeUnmount(() => {
  gate.cancel()
})
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="product ? `管理商品图片 · ${product.name}` : '管理商品图片'"
    width="960px"
    :close-on-click-modal="false"
    :close-on-press-escape="!actionBusy"
    :show-close="!actionBusy"
    :before-close="handleBeforeClose"
    append-to-body
  >
    <template v-if="product">
      <div class="identity-strip">
        <span>商品 ID · <span class="mono">{{ product.id }}</span></span>
        <span>展示图片 · {{ loaded ? images.length : '—' }} 张</span>
        <span v-if="primaryImage">当前主图 · #{{ primaryImage.id }}</span>
        <span v-else>当前主图 · 暂无</span>
        <span>商品状态 · {{ product.isActive ? '已上架' : '草稿 / 已下架' }}</span>
      </div>

      <div v-if="loading && !loaded" class="loading-box" aria-busy="true" aria-live="polite">
        <span class="sr-only">正在读取商品图片…</span>
        <el-skeleton animated :rows="5" />
      </div>

      <div v-else-if="loadError && !loaded" class="load-error">
        <ErrorState
          title="商品图片加载失败"
          :message="loadError"
          retry-label="重新读取图片"
          @retry="retryLoad"
        />
      </div>

      <template v-else-if="loaded">
        <el-alert type="info" :closable="false" show-icon class="dialog-alert">
          <template #title>
            图片直接使用后端返回的相对 URL（<span class="mono">/media/products/…</span>），不在前端拼接磁盘路径。
          </template>
          支持 JPEG / PNG / WebP，不接受 SVG；后端默认单文件上限 5MB，格式与大小最终以后端校验为准。未上传图片时商品使用品牌占位图，上架前建议上传真实图片。
        </el-alert>

        <!-- 上传区 -->
        <section class="upload-panel" aria-label="上传商品图片">
          <div class="upload-panel__head">
            <h3 class="section-title">上传图片</h3>
            <p class="section-hint">
              可多选文件，系统会逐个顺序上传并显示每个进度与结果（一次只提交一个 file 字段）。多选并勾选设为主图时，仅第一张会按主图上传。
            </p>
          </div>
          <div class="upload-panel__form">
            <el-input
              v-model="uploadAlt"
              maxlength="255"
              show-word-limit
              :disabled="actionBusy"
              placeholder="图片说明 altText（选填，≤255 字；应用于本次所选文件，上传后可逐张修改）"
              aria-label="上传图片说明 altText"
            />
            <div class="upload-panel__row">
              <el-checkbox v-model="uploadAsPrimary" :disabled="actionBusy">
                设为主图（多选时仅第一张生效）
              </el-checkbox>
              <input
                ref="fileInputRef"
                class="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                :disabled="actionBusy"
                aria-label="选择要上传的商品图片"
                @change="onFileInputChange"
              />
              <el-button
                type="primary"
                :icon="Upload"
                :loading="actionBusy && anyUploading"
                :disabled="actionBusy"
                @click="triggerFilePicker"
              >
                选择图片并上传
              </el-button>
            </div>
            <p class="upload-panel__hint">
              接受 image/jpeg、image/png、image/webp；SVG、伪装扩展名或过大文件会被后端拒绝并在此显示真实错误原因，不影响已经成功上传的文件。
            </p>
          </div>

          <div v-if="actionLabel" class="action-bar" role="status" aria-live="polite">
            <span class="action-bar__dot" aria-hidden="true"></span>
            {{ actionLabel }}
          </div>

          <div v-if="uploadResults.length > 0" class="upload-results">
            <div class="upload-results__head">
              <span class="upload-results__title">上传进度与结果（{{ uploadResults.length }}）</span>
              <el-button
                link
                size="small"
                :disabled="actionBusy"
                @click="clearUploadResults"
              >
                清空记录
              </el-button>
            </div>
            <ul class="upload-result-list">
              <li
                v-for="item in uploadResults"
                :key="item.key"
                class="upload-result"
                :class="`is-${item.status}`"
              >
                <div class="upload-result__main">
                  <span class="upload-result__name break-anywhere">{{ item.name }}</span>
                  <span class="upload-result__meta num">
                    {{ formatFileSize(item.size) }} · {{ uploadStatusText(item.status) }}
                  </span>
                </div>
                <el-progress
                  v-if="item.status === 'uploading' || item.status === 'pending'"
                  :percentage="100"
                  :indeterminate="true"
                  :duration="1.5"
                  :show-text="false"
                  :stroke-width="4"
                  class="upload-result__progress"
                />
                <p
                  v-if="item.message"
                  class="upload-result__message"
                  :class="{ 'is-error': item.status === 'error', 'is-ok': item.status === 'success' }"
                >
                  {{ item.message }}
                </p>
                <p v-if="item.note" class="upload-result__note">{{ item.note }}</p>
              </li>
            </ul>
          </div>
        </section>

        <!-- 图片列表 -->
        <section class="images-section" aria-label="当前展示图片">
          <div class="images-section__head">
            <h3 class="section-title">
              当前展示图片
              <span class="count-chip">{{ images.length }}</span>
            </h3>
            <el-button
              :icon="Refresh"
              size="small"
              :loading="loading && loaded"
              :disabled="actionBusy"
              @click="manualRefresh"
            >
              刷新图片
            </el-button>
          </div>

          <div v-if="images.length === 0" class="images-empty">
            <p class="images-empty__title">该商品还没有展示图片</p>
            <p class="images-empty__text">
              点击上方「选择图片并上传」上传真实商品图。上传前商品卡使用品牌占位图；上架前建议至少上传一张并设为主图。
            </p>
          </div>

          <div v-else class="image-list">
            <article
              v-for="(image, index) in images"
              :key="image.id"
              class="image-card"
              :class="{ 'is-primary': image.isPrimary }"
              :aria-label="`图片 ${image.id}${image.isPrimary ? ' 主图' : ''}`"
            >
              <div class="image-card__thumb-wrap">
                <el-image
                  class="image-card__thumb"
                  :src="image.url"
                  :alt="image.altText || `${product.name} 图片 ${index + 1}`"
                  :preview-src-list="imageUrls"
                  :initial-index="index"
                  fit="cover"
                  preview-teleported
                  hide-on-click-modal
                />
                <span v-if="image.isPrimary" class="primary-badge">
                  <el-icon :size="12"><StarFilled /></el-icon>
                  主图
                </span>
                <span class="order-badge num">#{{ image.sortOrder }}</span>
              </div>

              <div class="image-card__body">
                <div class="image-card__meta-row">
                  <span class="meta-chip">图片 ID <span class="num">{{ image.id }}</span></span>
                  <span class="meta-chip">排序 <span class="num">{{ image.sortOrder }}</span></span>
                  <span class="meta-chip num">{{ image.width }} × {{ image.height }} px</span>
                  <span class="meta-chip num">{{ formatFileSize(image.sizeBytes) }}</span>
                  <span class="meta-chip">{{ contentTypeLabel(image.contentType) }}</span>
                  <span class="image-card__path mono break-anywhere">{{ image.url }}</span>
                </div>

                <div class="image-card__alt-row">
                  <el-input
                    :model-value="altDraftOf(image)"
                    maxlength="255"
                    :disabled="actionBusy"
                    placeholder="图片说明 altText（可留空，最多 255 字）"
                    :aria-label="`图片 ${image.id} 的 altText`"
                    @update:model-value="(value: string) => setAltDraft(image, value)"
                  />
                  <el-button
                    type="primary"
                    plain
                    size="small"
                    :loading="savingAltId === image.id"
                    :disabled="actionBusy || !isAltDirty(image)"
                    @click="saveAlt(image)"
                  >
                    保存说明
                  </el-button>
                </div>

                <div class="image-card__actions">
                  <el-button
                    v-if="!image.isPrimary"
                    size="small"
                    type="primary"
                    plain
                    :icon="Star"
                    :disabled="actionBusy"
                    @click="setPrimary(image)"
                  >
                    设为图片主图
                  </el-button>
                  <el-button
                    v-else
                    size="small"
                    :icon="StarFilled"
                    :disabled="actionBusy || images.length <= 1"
                    :title="
                      images.length <= 1
                        ? '至少保留一张主图，仅剩一张时不能取消主图'
                        : '取消后后端会按排序自动选择下一张为主图'
                    "
                    @click="unsetPrimary(image)"
                  >
                    取消主图
                  </el-button>
                  <el-button
                    size="small"
                    :icon="Top"
                    :disabled="actionBusy || index === 0"
                    :aria-label="`上移图片 ${image.id}`"
                    @click="moveImage(index, -1)"
                  >
                    上移
                  </el-button>
                  <el-button
                    size="small"
                    :icon="Bottom"
                    :disabled="actionBusy || index === images.length - 1"
                    :aria-label="`下移图片 ${image.id}`"
                    @click="moveImage(index, 1)"
                  >
                    下移
                  </el-button>
                  <el-button
                    size="small"
                    type="danger"
                    plain
                    :icon="Delete"
                    :disabled="actionBusy"
                    @click="removeImage(image)"
                  >
                    移除展示
                  </el-button>
                </div>
                <p v-if="image.isPrimary && images.length <= 1" class="image-card__hint">
                  仅剩一张展示图片：取消主图按钮已禁用，不会发送会触发 422 的取消主图请求。
                </p>
              </div>
            </article>
          </div>

          <p class="images-note">
            说明：上移 / 下移会立即调用 <span class="mono">PUT /admin/products/{productId}/images/order</span>
            提交当前全部 {{ images.length }} 个 imageIds（包含全部展示图片且不重复），以后端返回顺序为准；各操作期间会锁定按钮防止并发提交不同修改。移除只会从商品展示中撤下，不删除磁盘文件，历史订单图片仍可访问。
          </p>
        </section>
      </template>
    </template>

    <template #footer>
      <div class="dialog-footer">
        <el-button :disabled="actionBusy" @click="visible = false">完成</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.identity-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 8px;
  margin-bottom: 12px;
  font-size: 12px;
  color: var(--text-soft);
}

.identity-strip > span {
  padding: 2px 8px;
  border-radius: 5px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.loading-box {
  padding: 6px 4px 14px;
}

.load-error {
  padding: 4px 0 12px;
}

.dialog-alert {
  margin-bottom: 12px;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 650;
  color: var(--text);
}

.section-hint {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
}

.count-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 12px;
  font-weight: 650;
}

.upload-panel {
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface-muted);
  margin-bottom: 14px;
}

.upload-panel__form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
}

.upload-panel__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.upload-panel__hint {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-soft);
}

.action-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 9px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--brand-tint);
  border: 1px solid var(--line-soft);
  color: var(--brand-dark);
  font-size: 12.5px;
  font-weight: 600;
}

.action-bar__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--brand);
  animation: pulse 1s ease-in-out infinite;
  flex: none;
}

@keyframes pulse {
  0%,
  100% {
    opacity: 0.35;
  }
  50% {
    opacity: 1;
  }
}

.upload-results {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px dashed var(--line);
}

.upload-results__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.upload-results__title {
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text-regular);
}

.upload-result-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
}

.upload-result {
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--line-soft);
  background: var(--surface);
  font-size: 12px;
  line-height: 1.55;
}

.upload-result.is-success {
  border-color: var(--success-line);
  background: var(--success-bg);
}

.upload-result.is-error {
  border-color: var(--danger-line);
  background: var(--danger-bg);
}

.upload-result__main {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 10px;
}

.upload-result__name {
  font-weight: 600;
  color: var(--text-regular);
  min-width: 0;
}

.upload-result__meta {
  font-size: 11.5px;
  color: var(--text-soft);
  flex: none;
}

.upload-result__progress {
  margin: 5px 0 2px;
}

.upload-result__message {
  margin-top: 2px;
  color: var(--text-regular);
  overflow-wrap: anywhere;
}

.upload-result__message.is-error {
  color: var(--danger-ink);
  font-weight: 600;
}

.upload-result__message.is-ok {
  color: var(--success-ink);
}

.upload-result__note {
  margin-top: 2px;
  color: var(--warn-ink);
  font-size: 11.5px;
  overflow-wrap: anywhere;
}

.images-section__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-bottom: 9px;
}

.images-empty {
  padding: 14px;
  border-radius: 10px;
  border: 1px dashed var(--line);
  background: var(--surface-muted);
}

.images-empty__title {
  font-size: 13.5px;
  font-weight: 650;
  color: var(--text-regular);
}

.images-empty__text {
  margin-top: 3px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--text-soft);
}

.image-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.image-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 11px 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}

.image-card.is-primary {
  border-color: var(--wheat-strong);
  background:
    linear-gradient(110deg, #fbf3e8 0%, rgba(255, 253, 249, 0) 52%),
    var(--surface);
}

.image-card__thumb-wrap {
  position: relative;
  width: 138px;
  height: 104px;
  flex: none;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--line);
  background: var(--surface-warm);
}

.image-card__thumb {
  width: 100%;
  height: 100%;
  display: block;
  cursor: zoom-in;
}

.primary-badge {
  position: absolute;
  top: 6px;
  left: 6px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--brand);
  color: #fff8ef;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.6;
}

.order-badge {
  position: absolute;
  right: 6px;
  bottom: 6px;
  padding: 0 6px;
  border-radius: 5px;
  background: rgba(47, 34, 25, 0.72);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.6;
}

.image-card__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.image-card__meta-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
}

.meta-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 5px;
  background: var(--surface-muted);
  border: 1px solid var(--line-soft);
  color: var(--text-soft);
  font-size: 11.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  max-width: 100%;
}

.meta-chip .num {
  color: var(--text-regular);
}

.image-card__path {
  font-size: 11px;
  color: var(--text-faint);
  width: 100%;
}

.image-card__alt-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.image-card__alt-row .el-input {
  flex: 1;
  min-width: 0;
}

.image-card__alt-row .el-button {
  flex: none;
  margin-left: 0;
}

.image-card__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.image-card__actions .el-button {
  margin-left: 0;
}

.image-card__hint {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-soft);
}

.images-note {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-soft);
  padding: 9px 11px;
  border-radius: 8px;
  background: var(--surface-muted);
  border: 1px dashed var(--line);
  overflow-wrap: anywhere;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

@media (max-width: 720px) {
  .image-card {
    flex-direction: column;
  }
  .image-card__thumb-wrap {
    width: 100%;
    height: 180px;
  }
  .image-card__alt-row {
    flex-wrap: wrap;
  }
  .image-card__alt-row .el-button {
    width: 100%;
  }
  .image-card__actions .el-button {
    flex: 1 1 110px;
  }
  .upload-panel__row .el-button {
    width: 100%;
  }
}
</style>
