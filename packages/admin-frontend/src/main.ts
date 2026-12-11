import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import '@albaz/frontend-shared/style.css'
import './style.css'
import App from './App.vue'
import PostsView from './views/PostsView.vue'
import EditView from './views/EditView.vue'
import { readSession } from './session'

const session = readSession(new URL(window.location.href), sessionStorage)
history.replaceState(history.state, '', session.cleanUrl)

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'posts', component: PostsView },
    { path: '/new', name: 'create', component: EditView },
    { path: '/posts/:id', name: 'edit', component: EditView, props: true },
    { path: '/:path(.*)*', redirect: '/' },
  ],
})

createApp(App, { initialToken: session.token }).use(router).mount('#app')
