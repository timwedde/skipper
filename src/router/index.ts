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
          redirect: '/printers',
        },
        {
          path: 'printers',
          name: 'printers',
          component: () => import('../views/PrintersView.vue'),
        },
        {
          path: 'printer/:printerId',
          children: [
            {
              path: '',
              redirect: (to) => `/printer/${to.params.printerId}/print`,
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
    },
  ],
})

export default router
