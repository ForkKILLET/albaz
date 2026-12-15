import { onMounted, ref, shallowRef, type Ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { AdminProjectSettings, AdminUpdateProject } from '@albaz/schema'
import { ApiError } from './api'
import { useAdmin } from './context'
import { useAdminI18n, type UiMessage } from './i18n'

export const useProjectSettings = (dirty: Ref<boolean>, readDraft: (settings: AdminProjectSettings) => void, enabled = true) => {
  const { client, refresh } = useAdmin()
  const { t, message, describeError } = useAdminI18n()
  const settings = shallowRef<AdminProjectSettings>()
  const busy = ref(enabled)
  const stale = ref(false)
  const error = shallowRef<UiMessage>()
  const leave = () => (! settings.value || ! busy.value) && (! dirty.value || window.confirm(t('confirmDiscard')))
  onBeforeRouteLeave(leave)
  onBeforeRouteUpdate(leave)

  const reset = () => {
    if (settings.value) readDraft(settings.value)
    stale.value = false
    error.value = undefined
  }
  const load = async () => {
    busy.value = true
    error.value = undefined
    try {
      settings.value = await client.projectSettings()
      reset()
    }
    catch (cause) { error.value = describeError(cause) }
    finally { busy.value = false }
  }
  const save = async (patch: Omit<AdminUpdateProject, 'expectedRevision'>) => {
    if (! settings.value?.writable || busy.value || stale.value || ! dirty.value) return false
    busy.value = true
    error.value = undefined
    try {
      settings.value = await client.updateProjectSettings({ ...patch, expectedRevision: settings.value.revision })
      reset()
      await refresh()
      return true
    }
    catch (cause) {
      stale.value = cause instanceof ApiError && cause.code === 'project_config_changed'
      error.value = stale.value ? message('projectSettingsConflict') : describeError(cause)
      return false
    }
    finally { busy.value = false }
  }
  if (enabled) onMounted(load)
  return { settings, busy, stale, error, load, reset, save }
}
