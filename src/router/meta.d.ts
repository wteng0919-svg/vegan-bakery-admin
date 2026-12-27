import 'vue-router'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    requiresAuth?: boolean
    /** 所属一级导航，用于侧栏高亮与顶栏面包屑 */
    navKey?: 'orders' | 'categories' | 'products' | 'capacity' | 'settings'
    /** 面包屑中的上级页面 */
    parent?: { title: string; to: string }
  }
}

export {}
