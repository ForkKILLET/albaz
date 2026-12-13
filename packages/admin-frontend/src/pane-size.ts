import { ref } from 'vue'

export const limitPaneSize = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)))

export const usePaneSize = (name: string, initial: number, min: number, max: number) => {
  const key = `albaz.admin.${name}`
  const saved = Number(localStorage.getItem(key) ?? initial)
  const bounds = { min, max }
  const size = ref(Number.isFinite(saved) ? limitPaneSize(saved, min, max) : initial)
  const remember = () => localStorage.setItem(key, String(size.value))
  return { size, bounds, remember }
}
