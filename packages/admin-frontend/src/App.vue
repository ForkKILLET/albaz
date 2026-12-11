<script setup lang="ts">
import { ref } from 'vue'
import AdminWorkspace from './components/AdminWorkspace.vue'
import { createAdminClient, errorMessage } from './api'
import type { AdminClient } from './api'
import { clearSession, saveSession } from './session'

const props = defineProps<{ initialToken: string }>()
const token = ref(props.initialToken)
const client = ref<AdminClient>()
const error = ref('')
const connecting = ref(false)

const connect = async () => {
  if (! token.value.trim()) return
  connecting.value = true
  error.value = ''
  try {
    const candidate = createAdminClient(token.value.trim())
    await candidate.capabilities()
    saveSession(token.value.trim())
    client.value = candidate
    token.value = ''
  }
  catch (cause) {
    clearSession()
    error.value = errorMessage(cause)
  }
  finally { connecting.value = false }
}

if (props.initialToken) void connect()
</script>

<template>
  <AdminWorkspace v-if="client" :client="client" />
  <main v-else class="session-panel">
    <div class="crumb"><span>~</span> / admin</div>
    <h1>Albaz Admin</h1>
    <p class="muted">Connect to the local blog management server.</p>
    <form class="fields" @submit.prevent="connect">
      <label>Session token
        <input v-model="token" type="password" required autocomplete="off" :disabled="connecting" />
      </label>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="connecting" role="status">Connecting…</p>
      <button class="primary" :disabled="connecting || ! token.trim()">Connect</button>
      <p class="muted">Run <code>albaz admin</code> and open the launch URL to connect automatically.</p>
    </form>
  </main>
</template>
