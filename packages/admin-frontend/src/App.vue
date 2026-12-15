<script setup lang="ts">
import { provide, ref } from 'vue'
import Favicon from '@albaz/frontend-shared/Favicon.vue'
import AdminWorkspace from './components/AdminWorkspace.vue'
import LanguageSwitch from './components/LanguageSwitch.vue'
import { ApiError, createAdminClient } from './api'
import type { AdminClient } from './api'
import { sessionContext } from './context'
import { clearRemembered, clearSession, getRemembered, saveRemembered, saveSession } from './session'
import { useAdminI18n, type UiMessage } from './i18n'

const props = defineProps<{ initialToken: string }>()
const { t, message, describeError } = useAdminI18n()
const token = ref(props.initialToken)
const client = ref<AdminClient>()
const error = ref<UiMessage>()
const feedback = ref<UiMessage>()
const connecting = ref(false)
const scope = ref<string>()
const remembered = ref(false)
const remember = ref(false)
let activeCredential = ''

const useCredential = async (credential: string, persistent = false) => {
  const candidate = createAdminClient(credential)
  try {
    await candidate.capabilities()
  }
  catch (cause) {
    if (cause instanceof ApiError && cause.status === 401) {
      if (persistent && scope.value) clearRemembered(scope.value)
      else clearSession()
    }
    throw cause
  }
  remembered.value = persistent
  if (persistent) clearSession()
  else saveSession(credential)
  activeCredential = credential
  client.value = createAdminClient(() => activeCredential)
  token.value = ''
}

const rememberBrowser = async (candidate: AdminClient) => {
  if (! scope.value || remembered.value) return
  const previous = getRemembered(scope.value)
  if (previous) {
    try { await createAdminClient(previous).revokeSession() }
    catch (cause) { if (! (cause instanceof ApiError) || cause.status !== 401) throw cause }
  }
  const paired = await candidate.rememberSession()
  saveRemembered(scope.value, paired.token)
  activeCredential = paired.token
  remembered.value = true
  clearSession()
}

const connect = async (initial = false) => {
  if (connecting.value) return
  connecting.value = true
  error.value = undefined
  feedback.value = undefined
  try {
    const info = await createAdminClient('').sessionInfo()
    scope.value = info.scope ?? undefined
    const credential = token.value.trim()
    const paired = scope.value && getRemembered(scope.value)
    if (credential) {
      try { await useCredential(credential) }
      catch (cause) {
        if (! initial || ! paired || ! (cause instanceof ApiError) || cause.status !== 401) throw cause
        await useCredential(paired, true)
      }
      if (remember.value && ! remembered.value && client.value) {
        try { await rememberBrowser(client.value) }
        catch (cause) { error.value = describeError(cause) }
      }
    }
    else if (paired) await useCredential(paired, true)
  }
  catch (cause) { error.value = describeError(cause) }
  finally { connecting.value = false }
}

const updatePairing = async () => {
  if (! client.value || ! scope.value || connecting.value) return
  connecting.value = true
  error.value = undefined
  try {
    if (remembered.value) {
      if (! window.confirm(t('confirmForgetBrowser'))) return
      try { await client.value.revokeSession() }
      catch (cause) { if (! (cause instanceof ApiError) || cause.status !== 401) throw cause }
      clearRemembered(scope.value)
      client.value = undefined
      activeCredential = ''
      remembered.value = false
      remember.value = false
      feedback.value = message('sessionForgotten')
    }
    else await rememberBrowser(client.value)
  }
  catch (cause) { error.value = describeError(cause) }
  finally { connecting.value = false }
}

provide(sessionContext, {
  get canRemember() { return !! scope.value },
  get remembered() { return remembered.value },
  get busy() { return connecting.value },
  updatePairing,
})

void connect(true)
</script>

<template>
  <Favicon />
  <AdminWorkspace v-if="client" :client="client">
    <template #session-feedback><p v-if="error" role="alert" class="error">{{ error() }}</p></template>
  </AdminWorkspace>
  <main v-else class="session-panel">
    <div class="actions session-heading"><span class="crumb">~ / {{ t('admin') }}</span><LanguageSwitch /></div>
    <h1>{{ t('appTitle') }}</h1>
    <p class="muted">{{ t('connectIntro') }}</p>
    <form class="fields" @submit.prevent="connect()">
      <label>{{ t('sessionToken') }}
        <input v-model="token" type="password" required autocomplete="off" :disabled="connecting" />
      </label>
      <label v-if="scope" class="checkbox-label"><input v-model="remember" type="checkbox" :disabled="connecting" /><span>{{ t('rememberBrowser') }}</span></label>
      <p v-if="error" class="error" role="alert">{{ error() }}</p>
      <p v-if="feedback" role="status">{{ feedback() }}</p>
      <p v-if="connecting" role="status">{{ t('connecting') }}</p>
      <button class="primary" :disabled="connecting || ! token.trim()">{{ t('connect') }}</button>
      <i18n-t keypath="connectHelp" tag="p" class="muted" scope="global"><template #command><code>albaz admin</code></template></i18n-t>
    </form>
  </main>
</template>

<style scoped>
.session-heading { justify-content: space-between; }
</style>
