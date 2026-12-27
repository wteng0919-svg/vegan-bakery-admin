import { ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'

type RefreshHandler = () => Promise<void> | void

const SIDEBAR_KEY = 'suyu-admin.sidebar-collapsed.v1'

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

export const useUiStore = defineStore('ui', () => {
  const sidebarCollapsed = ref(readCollapsed())
  const mobileNavOpen = ref(false)
  const refreshHandler = shallowRef<RefreshHandler | null>(null)
  const refreshing = ref(false)

  function toggleSidebar(): void {
    sidebarCollapsed.value = !sidebarCollapsed.value
    try {
      window.localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed.value ? '1' : '0')
    } catch {
      // 偏好写入失败不影响使用
    }
  }

  function registerRefreshHandler(handler: RefreshHandler): () => void {
    refreshHandler.value = handler
    return () => {
      if (refreshHandler.value === handler) refreshHandler.value = null
    }
  }

  /** 顶栏刷新：调用当前页面注册的刷新函数；页面自行展示错误状态 */
  async function triggerRefresh(): Promise<void> {
    if (refreshing.value) return
    const handler = refreshHandler.value
    if (!handler) return
    refreshing.value = true
    try {
      await handler()
    } catch {
      // 页面负责展示错误，不在顶栏吞掉或伪造成功
    } finally {
      refreshing.value = false
    }
  }

  return {
    sidebarCollapsed,
    mobileNavOpen,
    refreshing,
    toggleSidebar,
    registerRefreshHandler,
    triggerRefresh,
  }
})
