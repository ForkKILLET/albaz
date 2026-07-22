import { inject, type InjectionKey, type ShallowRef } from 'vue'

import type { PostStore } from '#store/blog'

export const kHeaderEl = Symbol('HeaderEl') as InjectionKey<ShallowRef<HTMLElement| null>>
export const kPostStore = Symbol('PostStore') as InjectionKey<PostStore>

export const mustInject = <T>(key: InjectionKey<T>): T => {
  const value = inject(key)
  if (value === undefined) {
    throw new Error(`Missing Vue injection: ${key.description ?? 'unknown'}`)
  }
  return value
}
