import { onBeforeUnmount, onMounted } from 'vue'
import { useUiStore } from '@/stores/ui'

/**
 * 页面在挂载时向顶栏注册刷新处理器，离开页面时注销。
 * 顶栏刷新按钮只会触发当前页面重新获取真实后端数据。
 */
export function usePageRefresh(handler: () => Promise<void> | void): void {
  const ui = useUiStore()
  let unregister: (() => void) | null = null

  onMounted(() => {
    unregister = ui.registerRefreshHandler(handler)
  })

  onBeforeUnmount(() => {
    unregister?.()
    unregister = null
  })
}
