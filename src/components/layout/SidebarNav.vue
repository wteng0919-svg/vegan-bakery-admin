<script setup lang="ts">
import { computed, type Component } from 'vue'
import { useRoute } from 'vue-router'
import { Calendar, CollectionTag, Goods, Setting, Tickets } from '@element-plus/icons-vue'

defineProps<{
  collapsed: boolean
}>()

defineEmits<{
  navigate: []
}>()

interface NavItem {
  key: 'orders' | 'categories' | 'products' | 'capacity' | 'settings'
  label: string
  hint: string
  to: string
  icon: Component
}

// 侧栏只列本轮真实实现的功能，不放无功能的占位入口
const navItems: NavItem[] = [
  { key: 'orders', label: '订单工作台', hint: '查看与处理顾客订单', to: '/orders', icon: Tickets },
  { key: 'products', label: '商品与 SKU', hint: '新建、SKU、定制项与图片', to: '/products', icon: Goods },
  { key: 'categories', label: '商品分类', hint: '分类与启停管理', to: '/categories', icon: CollectionTag },
  { key: 'capacity', label: '产能与库存', hint: '时段、日产能与库存', to: '/capacity', icon: Calendar },
  { key: 'settings', label: '经营设置', hint: '门店、片区、快递、满减与取消说明', to: '/settings', icon: Setting },
]

const route = useRoute()
const activeKey = computed(() => route.meta.navKey ?? null)
</script>

<template>
  <div class="sidebar-nav" :class="{ 'is-collapsed': collapsed }">
    <div class="brand">
      <div class="brand__mark" aria-hidden="true">素</div>
      <div v-if="!collapsed" class="brand__text">
        <span class="brand__name">素屿·暖焙</span>
        <span class="brand__sub">运营后台</span>
      </div>
    </div>

    <nav class="nav" aria-label="后台主导航">
      <p v-if="!collapsed" class="nav__label">日常运营</p>
      <RouterLink
        v-for="item in navItems"
        :key="item.key"
        :to="item.to"
        class="nav__item"
        :class="{ 'is-active': activeKey === item.key }"
        :aria-current="activeKey === item.key ? 'page' : undefined"
        :title="collapsed ? `${item.label} · ${item.hint}` : item.hint"
        @click="$emit('navigate')"
      >
        <el-icon :size="18" class="nav__icon"><component :is="item.icon" /></el-icon>
        <span v-if="!collapsed" class="nav__text">{{ item.label }}</span>
        <span v-if="!collapsed && activeKey === item.key" class="nav__marker" aria-hidden="true" />
      </RouterLink>
    </nav>

    <div v-if="!collapsed" class="sidebar-foot">
      <p class="sidebar-foot__title">素屿·暖焙 · 运营后台</p>
      <p class="sidebar-foot__text">订单、商品、分类、产能与经营设置均读取真实后端数据</p>
    </div>
  </div>
</template>

<style scoped>
.sidebar-nav {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 100%;
  padding: 18px 12px 16px;
  color: var(--sidebar-text);
  background: linear-gradient(180deg, var(--sidebar-bg) 0%, var(--sidebar-bg-deep) 100%);
}

.sidebar-nav.is-collapsed {
  padding-left: 10px;
  padding-right: 10px;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 6px 20px;
  min-width: 0;
}

.is-collapsed .brand {
  justify-content: center;
  padding-left: 0;
  padding-right: 0;
}

.brand__mark {
  width: 38px;
  height: 38px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: linear-gradient(150deg, #f7e3c9 0%, #e7be90 100%);
  color: var(--brand-deep);
  font-size: 19px;
  font-weight: 700;
  letter-spacing: 0;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.35);
}

.brand__text {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
  min-width: 0;
}

.brand__name {
  font-size: 16px;
  font-weight: 650;
  color: #fff6ea;
  letter-spacing: 0.04em;
  white-space: nowrap;
}

.brand__sub {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--sidebar-text-soft);
  letter-spacing: 0.16em;
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
}

.nav__label {
  padding: 4px 12px 6px;
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--sidebar-text-soft);
  opacity: 0.85;
}

.nav__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 42px;
  padding: 0 12px;
  border-radius: 10px;
  color: var(--sidebar-text);
  font-size: 14px;
  font-weight: 500;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.is-collapsed .nav__item {
  justify-content: center;
  padding: 0;
}

.nav__item:hover {
  background: rgba(255, 255, 255, 0.07);
  color: #fff8ef;
}

.nav__item.is-active {
  background: rgba(240, 214, 184, 0.16);
  color: #fff7ec;
  font-weight: 600;
}

.nav__item.is-active .nav__icon {
  color: #e7b987;
}

.nav__item:focus-visible {
  outline: 2px solid #e7c08f;
  outline-offset: 2px;
}

.nav__icon {
  flex: none;
}

.nav__text {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
}

.nav__marker {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #e7b987;
  flex: none;
}

.sidebar-foot {
  margin-top: auto;
  padding: 12px 10px 2px;
  border-top: 1px solid var(--sidebar-line);
}

.sidebar-foot__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--sidebar-text);
}

.sidebar-foot__text {
  margin-top: 2px;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--sidebar-text-soft);
}
</style>
