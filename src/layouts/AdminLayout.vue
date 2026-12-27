<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Expand, Fold, Menu, Refresh, SwitchButton } from '@element-plus/icons-vue'
import SidebarNav from '@/components/layout/SidebarNav.vue'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { getRoleLabel } from '@/utils/labels'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const ui = useUiStore()

const adminName = computed(() => auth.adminName)
const roleLabel = computed(() => getRoleLabel(auth.admin?.role ?? ''))
const avatarChar = computed(() => adminName.value.trim().slice(0, 1) || '管')
const currentTitle = computed(() => route.meta.title ?? '运营后台')
const parentCrumb = computed(() => route.meta.parent ?? null)

watch(
  () => route.fullPath,
  () => {
    ui.mobileNavOpen = false
  },
)

async function handleLogout(): Promise<void> {
  try {
    await ElMessageBox.confirm(
      '退出只清除当前标签页的本地登录会话，不会调用服务端注销接口（后端令牌在有效期内仍然有效）。关闭标签页也会自动清除登录状态。',
      '退出登录',
      {
        confirmButtonText: '退出登录',
        cancelButtonText: '取消',
        type: 'warning',
        distinguishCancelAndClose: true,
      },
    )
  } catch {
    return
  }
  auth.clearLocal()
  ElMessage.success('已退出登录，本地会话已清除')
  await router.replace({ name: 'login' })
}
</script>

<template>
  <div class="admin-shell" :class="{ 'sidebar-collapsed': ui.sidebarCollapsed }">
    <aside class="sidebar" aria-label="侧边导航">
      <SidebarNav :collapsed="ui.sidebarCollapsed" />
      <button
        type="button"
        class="collapse-btn"
        :aria-label="ui.sidebarCollapsed ? '展开侧栏' : '收起侧栏'"
        :title="ui.sidebarCollapsed ? '展开侧栏' : '收起侧栏'"
        @click="ui.toggleSidebar()"
      >
        <el-icon :size="16">
          <Expand v-if="ui.sidebarCollapsed" />
          <Fold v-else />
        </el-icon>
        <span v-if="!ui.sidebarCollapsed">收起侧栏</span>
      </button>
    </aside>

    <el-drawer
      v-model="ui.mobileNavOpen"
      direction="ltr"
      size="264px"
      :with-header="false"
      class="mobile-nav-drawer"
      modal-class="mobile-nav-modal"
      aria-label="侧边导航"
    >
      <SidebarNav :collapsed="false" @navigate="ui.mobileNavOpen = false" />
    </el-drawer>

    <div class="main-column">
      <header class="topbar">
        <div class="topbar__left">
          <button
            type="button"
            class="icon-btn mobile-menu-btn"
            aria-label="打开导航菜单"
            @click="ui.mobileNavOpen = true"
          >
            <el-icon :size="20"><Menu /></el-icon>
          </button>
          <nav class="breadcrumb" aria-label="面包屑">
            <template v-if="parentCrumb">
              <RouterLink :to="parentCrumb.to" class="breadcrumb__link breadcrumb__parent">
                {{ parentCrumb.title }}
              </RouterLink>
              <span class="breadcrumb__sep breadcrumb__parent" aria-hidden="true">/</span>
            </template>
            <span class="breadcrumb__current" aria-current="page">{{ currentTitle }}</span>
          </nav>
        </div>

        <div class="topbar__right">
          <el-tooltip content="刷新当前页面数据" placement="bottom" :show-after="350">
            <button
              type="button"
              class="topbar-btn"
              :disabled="ui.refreshing"
              aria-label="刷新当前页面数据"
              @click="ui.triggerRefresh()"
            >
              <el-icon :size="16" :class="{ 'is-spinning': ui.refreshing }"><Refresh /></el-icon>
              <span class="topbar-btn__text">刷新</span>
            </button>
          </el-tooltip>

          <div class="user-chip" :title="`${adminName} · ${roleLabel}`">
            <span class="user-chip__avatar" aria-hidden="true">{{ avatarChar }}</span>
            <span class="user-chip__meta">
              <span class="user-chip__name">{{ adminName }}</span>
              <span class="user-chip__role">{{ roleLabel }}</span>
            </span>
          </div>

          <el-tooltip
            content="退出登录：仅清除当前标签页的本地会话，不调用服务端注销"
            placement="bottom-end"
            :show-after="350"
          >
            <button
              type="button"
              class="topbar-btn topbar-btn--logout"
              aria-label="退出登录（仅清除本地会话）"
              @click="handleLogout"
            >
              <el-icon :size="16"><SwitchButton /></el-icon>
              <span class="topbar-btn__text">退出</span>
            </button>
          </el-tooltip>
        </div>
      </header>

      <main id="main-content" class="content" tabindex="-1">
        <div v-if="auth.validationWarning" class="validation-banner">
          <el-alert
            type="warning"
            :closable="false"
            show-icon
            :title="`暂时无法校验登录状态：${auth.validationWarning}。页面数据可能无法加载，请稍后刷新。`"
          />
        </div>
        <router-view />
      </main>
    </div>
  </div>
</template>

<style scoped>
.admin-shell {
  display: flex;
  min-height: 100vh;
  background: var(--bg);
}

.sidebar {
  position: fixed;
  inset: 0 auto 0 0;
  z-index: 40;
  width: var(--sidebar-w);
  display: flex;
  flex-direction: column;
  background: var(--sidebar-bg);
  transition: width 0.18s ease;
  overflow: hidden;
}

.sidebar-collapsed .sidebar {
  width: var(--sidebar-w-collapsed);
}

.sidebar :deep(.sidebar-nav) {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.collapse-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 40px;
  width: 100%;
  border: 0;
  border-top: 1px solid var(--sidebar-line);
  background: rgba(0, 0, 0, 0.14);
  color: var(--sidebar-text-soft);
  font-size: 12.5px;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
  flex: none;
}

.collapse-btn:hover {
  background: rgba(0, 0, 0, 0.24);
  color: #fff3e4;
}

.collapse-btn:focus-visible {
  outline: 2px solid #e7c08f;
  outline-offset: -3px;
}

.main-column {
  flex: 1;
  min-width: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  margin-left: var(--sidebar-w);
  transition: margin-left 0.18s ease;
}

.sidebar-collapsed .main-column {
  margin-left: var(--sidebar-w-collapsed);
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  height: var(--topbar-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 24px;
  background: rgba(255, 253, 249, 0.94);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--line);
}

.topbar__left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.topbar__right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.breadcrumb {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 14px;
}

.breadcrumb__link {
  color: var(--text-soft);
  font-weight: 500;
  white-space: nowrap;
}

.breadcrumb__link:hover {
  color: var(--brand);
}

.breadcrumb__sep {
  color: var(--text-faint);
}

.breadcrumb__current {
  color: var(--text);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex: none;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text-regular);
}

.icon-btn:hover {
  border-color: var(--line-strong);
  color: var(--brand);
  background: var(--brand-tint);
}

.mobile-menu-btn {
  display: none;
}

.topbar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 11px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--surface);
  color: var(--text-regular);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  transition:
    border-color 0.15s ease,
    color 0.15s ease,
    background-color 0.15s ease;
}

.topbar-btn:hover:not(:disabled) {
  border-color: var(--line-strong);
  color: var(--brand);
  background: var(--brand-tint);
}

.topbar-btn:disabled {
  opacity: 0.65;
  cursor: wait;
}

.topbar-btn--logout:hover:not(:disabled) {
  color: var(--danger-ink);
  border-color: var(--danger-line);
  background: var(--danger-bg);
}

.is-spinning {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.user-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 200px;
  padding: 3px 10px 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--line-soft);
  background: var(--surface-muted);
}

.user-chip__avatar {
  width: 28px;
  height: 28px;
  flex: none;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--brand-soft);
  color: var(--brand-dark);
  font-size: 13px;
  font-weight: 650;
}

.user-chip__meta {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
  min-width: 0;
}

.user-chip__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-chip__role {
  font-size: 11px;
  color: var(--text-soft);
  white-space: nowrap;
}

.content {
  flex: 1;
  width: 100%;
  max-width: calc(var(--content-max) + 52px);
  margin: 0 auto;
  padding: 20px 26px 44px;
  min-width: 0;
  outline: none;
}

.validation-banner {
  margin-bottom: 14px;
}

@media (max-width: 960px) {
  .sidebar {
    display: none;
  }
  .main-column,
  .sidebar-collapsed .main-column {
    margin-left: 0;
  }
  .mobile-menu-btn {
    display: inline-flex;
  }
  .topbar {
    padding: 0 14px;
  }
  .content {
    padding: 16px 16px 36px;
  }
}

@media (max-width: 640px) {
  .topbar {
    padding: 0 10px;
    gap: 6px;
  }
  .topbar__left {
    gap: 6px;
  }
  .breadcrumb__parent {
    display: none;
  }
  .topbar__right {
    gap: 4px;
  }
  .topbar-btn {
    width: 34px;
    height: 34px;
    padding: 0;
  }
  .topbar-btn__text {
    display: none;
  }
  .user-chip {
    padding: 2px 8px 2px 3px;
    gap: 6px;
    max-width: 116px;
  }
  .user-chip__avatar {
    width: 26px;
    height: 26px;
    font-size: 12px;
  }
  .user-chip__name {
    font-size: 12px;
  }
  .user-chip__role {
    font-size: 10.5px;
  }
  .content {
    padding: 14px 12px 32px;
  }
}
</style>
