import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      component: () => import('../views/ShellView.vue'),
      children: [
        {
          path: '',
          redirect: '/print',
        },
        {
          path: 'print',
          name: 'print',
          component: () => import('../views/PrintView.vue'),
        },
        {
          path: 'files',
          name: 'files',
          component: () => import('../views/FilesView.vue'),
        },
        {
          path: 'console',
          name: 'console',
          component: () => import('../views/ConsoleView.vue'),
        },
        {
          path: 'settings',
          name: 'settings',
          component: () => import('../views/SettingsView.vue'),
        },
      ],
    },
  ],
})

export default router
