<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { PromotionChannel, PromotionSettings } from '@/types'
import ErrorState from '@/components/common/ErrorState.vue'
import PromotionRuleCard from '@/components/settings/PromotionRuleCard.vue'
import { fetchPromotions } from '@/services/settingsService'
import { getAdminErrorMessage, isAbortedError } from '@/services/http'
import { createLatestGate } from '@/utils/abort'

const emit = defineEmits<{
  'dirty-change': [value: boolean]
}>()

const CHANNEL_ORDER: PromotionChannel[] = ['local', 'express']

const gate = createLatestGate()
const localCardRef = ref<InstanceType<typeof PromotionRuleCard> | null>(null)
const expressCardRef = ref<InstanceType<typeof PromotionRuleCard> | null>(null)

const rules = ref<PromotionSettings[]>([])
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')

const localDirty = ref(false)
const expressDirty = ref(false)
const dirty = computed(() => localDirty.value || expressDirty.value)

const localRule = computed(() => rules.value.find((rule) => rule.channel === 'local') ?? null)
const expressRule = computed(() => rules.value.find((rule) => rule.channel === 'express') ?? null)
const hasUnexpectedRules = computed(() =>
  rules.value.some((rule) => !CHANNEL_ORDER.includes(rule.channel as PromotionChannel)),
)

watch(
  dirty,
  (value) => {
    emit('dirty-change', value)
  },
  { immediate: true },
)

function sortRules(list: PromotionSettings[]): PromotionSettings[] {
  return [...list].sort((a, b) => {
    const left = CHANNEL_ORDER.indexOf(a.channel as PromotionChannel)
    const right = CHANNEL_ORDER.indexOf(b.channel as PromotionChannel)
    return (left < 0 ? 99 : left) - (right < 0 ? 99 : right)
  })
}

async function loadData(): Promise<void> {
  const token = gate.begin()
  loading.value = true
  loaded.value = false
  errorMessage.value = ''
  localDirty.value = false
  expressDirty.value = false
  try {
    const result = await fetchPromotions(token.signal)
    if (!token.isLatest()) return
    rules.value = sortRules(result)
    loaded.value = true
  } catch (error) {
    if (!token.isLatest() || isAbortedError(error)) return
    errorMessage.value = getAdminErrorMessage(error, '自动满减规则加载失败，请稍后重试')
  } finally {
    if (token.isLatest()) loading.value = false
  }
}

function retryLoad(): void {
  void loadData()
}

function setCardDirty(channel: PromotionChannel, value: boolean): void {
  if (channel === 'local') localDirty.value = value
  else expressDirty.value = value
}

function handleSaved(updated: PromotionSettings): void {
  // 只替换对应通道的规则对象，另一张卡片的基线保持不变
  rules.value = rules.value.map((rule) =>
    rule.channel === updated.channel ? updated : rule,
  )
}

function discardChanges(): void {
  localCardRef.value?.discardChanges()
  expressCardRef.value?.discardChanges()
  localDirty.value = false
  expressDirty.value = false
}

async function refresh(): Promise<void> {
  if (localCardRef.value?.isSaving() || expressCardRef.value?.isSaving()) return
  await loadData()
}

void loadData()

onBeforeUnmount(() => {
  gate.cancel()
})

defineExpose({ refresh, discardChanges })
</script>

<template>
  <section class="panel settings-panel" aria-label="自动满减">
    <div class="settings-panel__header">
      <div class="settings-panel__titles">
        <h2 class="settings-panel__title">自动满减</h2>
        <p class="settings-panel__subtitle">
          当前每个销售通道维护一条自动满减规则（西安鲜作 / 全国寄送），两条规则独立保存。保存后只影响新的公共配置、新报价与新订单；历史订单金额不会被回写。
        </p>
      </div>
      <div class="settings-panel__state">
        <span v-if="loaded && dirty" class="settings-state-chip is-dirty">有未保存修改</span>
        <span v-else-if="loaded" class="settings-state-chip is-saved">已同步后端</span>
      </div>
    </div>
    <div class="settings-panel__divider" />

    <div v-if="loading && !loaded" class="settings-skeleton" aria-busy="true" aria-live="polite">
      <span class="sr-only">正在加载自动满减规则…</span>
      <el-skeleton animated :rows="6" />
    </div>
    <div v-else-if="errorMessage && !loaded" class="settings-error">
      <ErrorState
        title="自动满减规则加载失败"
        :message="errorMessage"
        retry-label="重新加载满减规则"
        @retry="retryLoad"
      />
    </div>

    <div v-else-if="loaded" class="settings-panel__body">
      <div class="promotion-grid">
        <PromotionRuleCard
          v-if="localRule"
          ref="localCardRef"
          :rule="localRule"
          channel="local"
          title="西安鲜作"
          description="本地鲜作通道：到店自取 / 同城配送"
          @saved="handleSaved"
          @dirty-change="(value) => setCardDirty('local', value)"
        />
        <PromotionRuleCard
          v-if="expressRule"
          ref="expressCardRef"
          :rule="expressRule"
          channel="express"
          title="全国寄送"
          description="全国快递通道"
          @saved="handleSaved"
          @dirty-change="(value) => setCardDirty('express', value)"
        />
      </div>

      <el-alert
        v-if="!localRule || !expressRule"
        class="settings-alert promotion-missing"
        type="info"
        :closable="false"
        show-icon
        :title="`当前后端未返回${!localRule ? '「西安鲜作」' : ''}${!localRule && !expressRule ? '与' : ''}${!expressRule ? '「全国寄送」' : ''}的满减规则；本页不提供创建、删除或叠加规则的假功能。`"
      />
      <el-alert
        v-if="hasUnexpectedRules"
        class="settings-alert promotion-missing"
        type="warning"
        :closable="false"
        show-icon
        title="后端返回了 local / express 之外的满减通道记录，本页不展示也不修改这些记录。"
      />

      <p class="settings-form-note promotion-note">
        本轮只维护每通道一条自动满减规则，不提供优惠码、规则叠加、会员价、新增第三通道规则或删除规则的功能。门槛与优惠金额以后端整数分保存；停用规则后公共配置不返回该规则，新报价不再计算，旧订单金额保持快照。
      </p>
    </div>
  </section>
</template>

<style scoped>
.promotion-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  align-items: start;
}

.promotion-missing {
  margin-top: 12px;
}

.promotion-note {
  margin-top: 14px;
}

@media (max-width: 1000px) {
  .promotion-grid {
    grid-template-columns: 1fr;
  }
}
</style>
