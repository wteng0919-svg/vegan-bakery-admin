import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import AdminLayout from '@/layouts/AdminLayout.vue'
import { useAuthStore } from '@/stores/auth'

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/pages/LoginPage.vue'),
    meta: { title: '管理员登录' },
  },
  {
    path: '/',
    component: AdminLayout,
    meta: { requiresAuth: true },
    children: [
      {
        path: '',
        redirect: { name: 'orders' },
      },
      {
        path: 'orders',
        name: 'orders',
        component: () => import('@/pages/OrdersPage.vue'),
        meta: { title: '订单工作台', navKey: 'orders' },
      },
      {
        path: 'orders/:orderNo',
        name: 'order-detail',
        component: () => import('@/pages/OrderDetailPage.vue'),
        props: true,
        meta: {
          title: '订单详情',
          navKey: 'orders',
          parent: { title: '订单工作台', to: '/orders' },
        },
      },
      {
        path: 'categories',
        name: 'categories',
        component: () => import('@/pages/CategoriesPage.vue'),
        meta: { title: '商品分类', navKey: 'categories' },
      },
      {
        path: 'products',
        name: 'products',
        component: () => import('@/pages/ProductsPage.vue'),
        meta: { title: '商品与 SKU 管理', navKey: 'products' },
      },
      {
        path: 'capacity',
        name: 'capacity',
        component: () => import('@/pages/CapacityPage.vue'),
        meta: { title: '产能与库存', navKey: 'capacity' },
      },
      {
        path: 'settings',
        name: 'settings',
        component: () => import('@/pages/SettingsPage.vue'),
        meta: { title: '经营设置', navKey: 'settings' },
      },
      {
        path: ':pathMatch(.*)*',
        name: 'not-found',
        component: () => import('@/pages/NotFoundPage.vue'),
        meta: { title: '页面不存在' },
      },
    ],
  },
]

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  },
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()

  if (to.name === 'login') {
    if (!auth.hasSession) return true
    const valid = await auth.ensureValidated()
    // 已登录（会话有效）访问登录页，直接回到后台首页
    return valid ? { name: 'orders' } : true
  }

  const requiresAuth = to.matched.some((record) => record.meta.requiresAuth)
  if (!requiresAuth) return true

  if (!auth.hasSession) {
    return {
      name: 'login',
      query: to.fullPath && to.fullPath !== '/' ? { redirect: to.fullPath } : {},
    }
  }

  const valid = await auth.ensureValidated()
  if (!valid) {
    return {
      name: 'login',
      query: { redirect: to.fullPath, reason: 'expired' },
    }
  }

  return true
})

router.afterEach((to) => {
  const title = to.meta.title ? `${to.meta.title} · 素屿·暖焙运营后台` : '素屿·暖焙运营后台'
  document.title = title
})

export default router
