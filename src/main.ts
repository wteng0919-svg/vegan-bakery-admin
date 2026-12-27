import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus, { ElMessage } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import '@/styles/tokens.css'
import '@/styles/element.css'
import '@/styles/base.css'
import '@/styles/settings.css'
import App from './App.vue'
import router from './router'
import { setUnauthorizedHandler } from '@/services/http'
import { useAuthStore } from '@/stores/auth'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
// Element Plus 中文 locale；主色由 styles/element.css 中的 CSS 变量覆盖为品牌谷香棕
app.use(ElementPlus, { locale: zhCn })

// 所有 /admin 业务请求遇到 401：统一清除本地会话并回到登录页
setUnauthorizedHandler(() => {
  const auth = useAuthStore(pinia)
  const hadSession = auth.hasSession
  auth.clearLocal()
  if (!hadSession) return

  const current = router.currentRoute.value
  const isProtected = current.matched.some((record) => record.meta.requiresAuth)
  if (!isProtected) return

  ElMessage.warning('登录已过期，请重新登录')
  const redirect =
    current.fullPath && current.fullPath !== '/' && current.path !== '/login'
      ? current.fullPath
      : undefined
  void router
    .replace({
      name: 'login',
      query: { ...(redirect ? { redirect } : {}), reason: 'expired' },
    })
    .catch(() => undefined)
})

app.use(router)
app.mount('#app')
