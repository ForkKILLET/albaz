<script setup lang="ts">
import { ref } from 'vue'
import AdminWorkspace from './components/AdminWorkspace.vue'
import LanguageSwitch from './components/LanguageSwitch.vue'
import { createAdminClient } from './api'
import type { AdminClient } from './api'
import { clearSession, saveSession } from './session'
import { useAdminI18n, type UiMessage } from './i18n'

const props = defineProps<{ initialToken: string }>()
const { t, describeError } = useAdminI18n()
const token = ref(props.initialToken)
const client = ref<AdminClient>()
const error = ref<UiMessage>()
const connecting = ref(false)

const connect = async () => {
  if (! token.value.trim()) return
  connecting.value = true
  error.value = undefined
  try {
    const candidate = createAdminClient(token.value.trim())
    await candidate.capabilities()
    saveSession(token.value.trim())
    client.value = candidate
    token.value = ''
  }
  catch (cause) {
    clearSession()
    error.value = describeError(cause)
  }
  finally { connecting.value = false }
}

if (props.initialToken) void connect()
</script>

<template>
  <AdminWorkspace v-if="client" :client="client" />
  <main v-else class="session-panel">
    <div class="actions session-heading"><span class="crumb">~ / {{ t('admin') }}</span><LanguageSwitch /></div>
    <h1>{{ t('appTitle') }}</h1>
    <p class="muted">{{ t('connectIntro') }}</p>
    <form class="fields" @submit.prevent="connect">
      <label>{{ t('sessionToken') }}
        <input v-model="token" type="password" required autocomplete="off" :disabled="connecting" />
      </label>
      <p v-if="error" class="error" role="alert">{{ error() }}</p>
      <p v-if="connecting" role="status">{{ t('connecting') }}</p>
      <button class="primary" :disabled="connecting || ! token.trim()">{{ t('connect') }}</button>
      <i18n-t keypath="connectHelp" tag="p" class="muted" scope="global"><template #command><code>albaz admin</code></template></i18n-t>
    </form>
  </main>
</template>

<style scoped>
.session-heading { justify-content: space-between; }
</style>
