<script setup lang="ts">
import { version as frontendVersion } from '../../package.json'
import { useAdmin, useSession } from '../context'
import { useAdminI18n } from '../i18n'

const { t } = useAdminI18n()
const { capabilities } = useAdmin()
const session = useSession()
const origin = window.location.origin
</script>

<template>
  <section class="fields settings-panel" :aria-label="t('settingsSession')">
    <div class="pairing">
      <div>
        <h2 aria-live="polite">{{ t(session.remembered ? 'sessionRemembered' : 'sessionTemporary') }}</h2>
        <p class="muted">{{ t(! session.canRemember ? 'sessionUnavailable' : session.remembered ? 'sessionRememberedHelp' : 'sessionTemporaryHelp') }}</p>
      </div>
      <button v-if="session.canRemember" type="button" :disabled="session.busy" :class="{ primary: ! session.remembered }"
        @click="session.updatePairing">{{ t(session.remembered ? 'forgetBrowser' : 'rememberBrowser') }}</button>
    </div>
    <dl>
      <dt>{{ t('sessionAddress') }}</dt><dd><code>{{ origin }}</code></dd>
      <dt>{{ t('adminFrontendVersion') }}</dt><dd><code>{{ frontendVersion }}</code></dd>
      <template v-if="capabilities?.serverVersion">
        <dt>{{ t('adminServerVersion') }}</dt><dd><code>{{ capabilities.serverVersion }}</code></dd>
      </template>
      <template v-if="capabilities?.cliVersion">
        <dt>{{ t('cliVersion') }}</dt><dd><code>{{ capabilities.cliVersion }}</code></dd>
      </template>
    </dl>
  </section>
</template>

<style scoped>
.pairing { display: flex; align-items: center; flex-wrap: wrap; gap: 1rem; }
.pairing > div { flex: 1 1 19rem; }
.pairing p { margin-top: .25rem; font-size: .9rem; }
dl { display: grid; grid-template-columns: auto 1fr; align-items: baseline; gap: .65rem 1.5rem; border-top: 1px solid var(--border); padding-top: 1rem; font-size: .9rem; }
dt { color: var(--muted); }
dd { overflow-wrap: anywhere; }
@media (max-width: 30rem) {
  dl { grid-template-columns: 1fr; gap: .15rem; }
  dd + dt { margin-top: .55rem; }
}
</style>
