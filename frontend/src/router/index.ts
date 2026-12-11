import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import WaterfallView from '@/views/WaterfallView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    // 资源瀑布使用专用视图：在通用模块兜底路由之前精确匹配。
    { path: '/waterfall', name: 'waterfall', component: WaterfallView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
