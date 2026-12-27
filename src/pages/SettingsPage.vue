<script setup lang="ts">
import { nextTick, onMounted, reactive, ref, watch } from 'vue'
import {
  onBeforeRouteLeave,
  onBeforeRouteUpdate,
  useRoute,
  useRouter,
} from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { Discount, Document, Location, Refresh, Shop, Van } from '@element-plus/icons-vue'
import PageHeader from '@/components/common/PageHeader.vue'
import CancellationSettingsPanel from '@/components/settings/CancellationSettingsPanel.vue'
import DeliveryRegionsPanel from '@/components/settings/DeliveryRegionsPanel.vue'
import ExpressSettingsPanel from '@/components/settings/ExpressSettingsPanel.vue'
import PromotionsPanel from '@/components/settings/PromotionsPanel.vue'
import StoreSettingsPanel from '@/components/settings/StoreSettingsPanel.vue'
import { usePageRefresh } from '@/composables/usePageRefresh'

type TabKey = 'store' | 'regions' | 'express' | 'promotions' | 'cancellation'

const TAB_ORDER: TabKey[] = ['store', 'regions', 'express', 'promotions', 'cancellation']
const TAB_LABELS: Record<TabKey, string> = {
  store: '门店资料',
  regions: '配送片区',
  express: '全国快递',
  promotions: '自动满减',
  cancellation: '取消说明',
}

const route = useRoute()
const router = useRouter()

function resolveTab(raw: unknown): TabKey {
  const value = Array.isArray(raw) ? raw[0] : raw
  return typeof value === 'string' && (TAB_ORDER as string[]).includes(value)
    ? (value as TabKey)
    : 'store'
}

const activeTab = ref<TabKey>(resolveTab(route.query.tab))
const dirtyMap = reactive<Record<TabKey, boolean>>({
  store: false,
  regions: false,
  express: false,
  promotions: false,
  cancellation: false,
})

const storePanelRef = ref<InstanceType<typeof StoreSettingsPanel> | null>(null)
const regionsPanelRef = ref<InstanceType<typeof DeliveryRegionsPanel> | null>(null)
const expressPanelRef = ref<InstanceType<typeof ExpressSettingsPanel> | null>(null)
const promotionsPanelRef = ref<InstanceType<typeof PromotionsPanel> | null>(null)
const cancellationPanelRef = ref<InstanceType<typeof CancellationSettingsPanel> | null>(null)

const refreshing = ref(false)

interface RefreshablePanel {
  refresh: () => Promise<void>
  discardChanges: () => void
}

function getPanel(tab: TabKey): RefreshablePanel | null {
  if (tab === 'store') return storePanelRef.value
  if (tab === 'regions') return regionsPanelRef.value
  if (tab === 'express') return expressPanelRef.value
  if (tab === 'promotions') return promotionsPanelRef.value
  return cancellationPanelRef.value
}

function setDirty(tab: TabKey, value: boolean): void {
  dirtyMap[tab] = value
}

function discardPanel(tab: TabKey): void {
  getPanel(tab)?.discardChanges()
  dirtyMap[tab] = false
}

function syncTabQuery(tab: TabKey): void {
  if (route.name !== 'settings') return
  if (route.query.tab === tab) return
  void router
    .replace({ name: 'settings', query: { ...route.query, tab } })
    .catch(() => undefined)
}

async function confirmDiscard(
  title: string,
  message: string,
  confirmText: string,
): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, title, {
      confirmButtonText: confirmText,
      cancelButtonText: '取消',
      type: 'warning',
      distinguishCancelAndClose: true,
    })
    return true
  } catch {
    return false
  }
}

async function handleBeforeLeave(
  newName: string | number,
  oldName: string | number,
): Promise<boolean> {
  const from = oldName as TabKey
  const to = newName as TabKey
  if (from === to) return true
  if (!dirtyMap[from]) return true
  const ok = await confirmDiscard(
    '放弃未保存的修改？',
    `「${TAB_LABELS[from]}」有未保存的修改，切换到「${TAB_LABELS[to]}」后这些修改会被放弃。是否继续？`,
    '放弃修改并切换',
  )
  if (!ok) return false
  discardPanel(from)
  return true
}

watch(
  () => route.query.tab,
  (raw) => {
    if (route.name !== 'settings') return
    const next = resolveTab(raw)
    if (next !== activeTab.value) activeTab.value = next
  },
)

watch(activeTab, (tab) => {
  syncTabQuery(tab)
})

onMounted(() => {
  syncTabQuery(activeTab.value)
})

onBeforeRouteUpdate(async (to) => {
  if (to.name !== 'settings') return true
  const nextTab = resolveTab(to.query.tab)
  if (nextTab === activeTab.value) return true
  const from = activeTab.value
  if (!dirtyMap[from]) return true
  const ok = await confirmDiscard(
    '放弃未保存的修改？',
    `「${TAB_LABELS[from]}」有未保存的修改，切换标签后这些修改会被放弃。是否继续？`,
    '放弃修改并切换',
  )
  if (!ok) return false
  discardPanel(from)
  return true
})

onBeforeRouteLeave(async () => {
  const dirtyTab = TAB_ORDER.find((tab) => dirtyMap[tab])
  if (!dirtyTab) return true
  return confirmDiscard(
    '离开经营设置？',
    `「${TAB_LABELS[dirtyTab]}」有未保存的修改，离开后将放弃这些修改。是否继续？`,
    '放弃修改并离开',
  )
})

async function refreshActivePanel(): Promise<void> {
  if (refreshing.value) return
  const tab = activeTab.value
  if (dirtyMap[tab]) {
    const ok = await confirmDiscard(
      '放弃未保存的修改并刷新？',
      `「${TAB_LABELS[tab]}」有未保存的修改，刷新将放弃这些修改并重新读取后端最新配置。是否继续？`,
      '放弃修改并刷新',
    )
    if (!ok) return
    discardPanel(tab)
  }
  await nextTick()
  const panel = getPanel(tab)
  if (!panel) return
  refreshing.value = true
  try {
    await panel.refresh()
  } finally {
    refreshing.value = false
  }
}

usePageRefresh(() => refreshActivePanel())
</script>

<template>
  <div class="page-stack settings-page">
    <PageHeader
      title="经营设置"
      description="维护门店资料、配送片区、全国快递、自动满减与取消说明。保存后立即影响顾客端公共配置、后续试算（Quote）与新订单；历史订单快照不会被回写。"
    >
      <template #actions>
        <el-button
          :icon="Refresh"
          :loading="refreshing"
          :disabled="refreshing"
          @click="refreshActivePanel"
        >
          刷新当前面板
        </el-button>
      </template>
    </PageHeader>

    <el-alert class="settings-intro" type="info" :closable="false" show-icon>
      <template #title>
        经营设置保存后立即影响顾客端公共配置、后续试算（Quote）与新订单；历史订单保存下单时的门店、运费、满减与取消说明快照，不会被回写。
      </template>
      预约窗口天数、未支付预占分钟数与业务时区由后端运行配置决定（只读，不在本页修改）。所有保存操作调用真实后端接口，以后端返回值为准。
    </el-alert>

    <el-tabs
      v-model="activeTab"
      class="settings-tabs"
      :before-leave="handleBeforeLeave"
    >
      <el-tab-pane name="store" lazy>
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Shop /></el-icon>
            门店资料
            <span
              v-if="dirtyMap.store"
              class="tab-dirty"
              title="有未保存修改"
              aria-label="门店资料有未保存修改"
            />
          </span>
        </template>
        <StoreSettingsPanel
          ref="storePanelRef"
          @dirty-change="setDirty('store', $event)"
        />
      </el-tab-pane>

      <el-tab-pane name="regions" lazy>
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Location /></el-icon>
            配送片区
            <span
              v-if="dirtyMap.regions"
              class="tab-dirty"
              title="有未保存修改"
              aria-label="配送片区有未保存修改"
            />
          </span>
        </template>
        <DeliveryRegionsPanel
          ref="regionsPanelRef"
          @dirty-change="setDirty('regions', $event)"
        />
      </el-tab-pane>

      <el-tab-pane name="express" lazy>
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Van /></el-icon>
            全国快递
            <span
              v-if="dirtyMap.express"
              class="tab-dirty"
              title="有未保存修改"
              aria-label="全国快递有未保存修改"
            />
          </span>
        </template>
        <ExpressSettingsPanel
          ref="expressPanelRef"
          @dirty-change="setDirty('express', $event)"
        />
      </el-tab-pane>

      <el-tab-pane name="promotions" lazy>
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Discount /></el-icon>
            自动满减
            <span
              v-if="dirtyMap.promotions"
              class="tab-dirty"
              title="有未保存修改"
              aria-label="自动满减有未保存修改"
            />
          </span>
        </template>
        <PromotionsPanel
          ref="promotionsPanelRef"
          @dirty-change="setDirty('promotions', $event)"
        />
      </el-tab-pane>

      <el-tab-pane name="cancellation" lazy>
        <template #label>
          <span class="tab-label">
            <el-icon :size="16"><Document /></el-icon>
            取消说明
            <span
              v-if="dirtyMap.cancellation"
              class="tab-dirty"
              title="有未保存修改"
              aria-label="取消说明有未保存修改"
            />
          </span>
        </template>
        <CancellationSettingsPanel
          ref="cancellationPanelRef"
          @dirty-change="setDirty('cancellation', $event)"
        />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.settings-page {
  gap: 14px;
}

.settings-intro :deep(.el-alert__description) {
  line-height: 1.65;
}

.settings-tabs :deep(.el-tabs__header) {
  margin: 0;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-sm);
  padding: 0 12px;
}

.settings-tabs :deep(.el-tabs__nav-wrap::after) {
  display: none;
}

.settings-tabs :deep(.el-tabs__item) {
  height: 50px;
  line-height: 50px;
  font-size: 14px;
  color: var(--text-soft);
}

.settings-tabs :deep(.el-tabs__item.is-active) {
  color: var(--brand-dark);
  font-weight: 650;
}

.settings-tabs :deep(.el-tabs__active-bar) {
  height: 3px;
  border-radius: 3px 3px 0 0;
  background-color: var(--brand);
}

.settings-tabs :deep(.el-tabs__content) {
  padding-top: 12px;
  overflow: visible;
}

.tab-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tab-dirty {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--wheat-strong);
  flex: none;
}

@media (max-width: 640px) {
  .settings-tabs :deep(.el-tabs__header) {
    padding: 0 4px;
    overflow-x: auto;
  }
  .settings-tabs :deep(.el-tabs__nav-wrap) {
    min-width: max-content;
  }
  .settings-tabs :deep(.el-tabs__item) {
    height: 46px;
    line-height: 46px;
    padding: 0 10px;
    font-size: 13px;
  }
}
</style>
