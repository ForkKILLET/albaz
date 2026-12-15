import { createApp, watch } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import '@albaz/frontend-shared/style.css'
import './style.css'
import App from './App.vue'
import PostsView from './views/PostsView.vue'
import EditView from './views/EditView.vue'
import VersionsView from './views/VersionsView.vue'
import OverviewView from './views/OverviewView.vue'
import SettingsView from './views/SettingsView.vue'
import FileEditor from './views/FileEditor.vue'
import DeployedPostView from './views/DeployedPostView.vue'
import { readSession } from './session'
import { createAdminI18n, localeKey, resolveLocale } from './i18n'

const session = readSession(new URL(window.location.href), sessionStorage)
history.replaceState(history.state, '', session.cleanUrl)

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'posts', component: PostsView },
    { path: '/overview', name: 'overview', component: OverviewView },
    { path: '/new', name: 'create', component: EditView },
    { path: '/import', name: 'import', component: EditView,
      beforeEnter: route => typeof route.query.path === 'string' && route.query.path ? true : { name: 'posts' },
      props: route => ({ importPath: route.query.path }) },
    { path: '/post/:routePath+', name: 'edit', component: EditView,
      props: route => ({ routePath: (route.params.routePath as string[]).join('/') }) },
    { path: '/compare/:routePath+', name: 'deployed-post', component: DeployedPostView,
      props: route => ({ routePath: (route.params.routePath as string[]).join('/') }) },
    { path: '/versions', name: 'versions', component: VersionsView },
    { path: '/file/:path+', name: 'file', component: FileEditor,
      props: route => ({ path: (route.params.path as string[]).join('/'), fromWorkspace: route.query.from === 'workspace' }) },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/:path(.*)*', redirect: '/' },
  ],
})

const i18n = createAdminI18n(resolveLocale(localStorage.getItem(localeKey), navigator.languages))
watch(i18n.global.locale, locale => {
  document.documentElement.lang = locale
  document.title = i18n.global.t('appTitle') + (import.meta.env.DEV ? ' [dev]' : '')
}, { immediate: true })

createApp(App, { initialToken: session.token }).use(router).use(i18n).mount('#app')
