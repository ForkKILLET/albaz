<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import CommitHistory from '../components/CommitHistory.vue'
import PendingChanges from '../components/PendingChanges.vue'
import PublishChanges from '../components/PublishChanges.vue'
import { useAdmin } from '../context'
import { useAdminI18n } from '../i18n'
import { postLocation } from '../post-route'

const { capabilities, snapshot } = useAdmin()
const { t } = useAdminI18n()
const route = useRoute()
const view = computed(() => ! capabilities.value?.git || route.query.view === 'publish' ? 'publish' : route.query.view === 'history' ? 'history' : 'pending')
const focusedPost = computed(() => typeof route.query.post === 'string' ? route.query.post : undefined)
const article = computed(() => capabilities.value?.publish && snapshot.value?.manifest.posts.find(post => post.id === focusedPost.value))
</script>

<template>
  <div class="page-heading"><h1>{{ t('versions') }}</h1></div>
  <template v-if="capabilities?.git || capabilities?.projectSettings">
    <nav :aria-label="t('versions')" class="section-tabs">
      <RouterLink v-if="capabilities.git" :to="{ name: 'versions' }" custom v-slot="{ href, navigate }">
        <a :href="href" class="section-tab" :aria-current="view === 'pending' ? 'page' : undefined" @click="navigate">{{ t('pendingChanges') }}</a>
      </RouterLink>
      <RouterLink v-if="capabilities.git" :to="{ name: 'versions', query: { view: 'history' } }" custom v-slot="{ href, navigate }">
        <a :href="href" class="section-tab" :aria-current="view === 'history' ? 'page' : undefined" @click="navigate">{{ t('commitHistory') }}</a>
      </RouterLink>
      <RouterLink :to="{ name: 'versions', query: { view: 'publish' } }" custom v-slot="{ href, navigate }">
        <a :href="href" class="section-tab" :aria-current="view === 'publish' ? 'page' : undefined" @click="navigate">{{ t('publication') }}</a>
      </RouterLink>
    </nav>
    <CommitHistory v-if="view === 'history' && capabilities.git" :initial-commit="typeof route.query.commit === 'string' ? route.query.commit : undefined" />
    <section v-else-if="view === 'publish'" class="fields" :aria-label="t('publication')">
      <header>
        <div class="actions publication-heading">
          <h2>{{ t('publication') }}</h2>
          <div v-if="article || capabilities.projectSettings" class="actions">
            <RouterLink v-if="article" class="button" :to="postLocation(article.route.path)">{{ t('returnToPost') }}</RouterLink>
            <RouterLink v-if="capabilities.projectSettings" class="button" :to="{ name: 'settings', query: { view: 'deployment' } }">{{ t('settings') }}</RouterLink>
          </div>
        </div>
        <i18n-t v-if="article" keypath="publicationReviewingPost" tag="p" scope="global" class="publication-context muted">
          <template #title><strong>{{ article.title || article.route.path }}</strong></template>
        </i18n-t>
      </header>
      <PublishChanges v-if="capabilities.publish" :focused-post="focusedPost" />
      <p v-else-if="! capabilities.git" class="muted">{{ t('gitUnavailable') }}</p>
      <p v-else-if="capabilities.projectSettings" class="muted">{{ t('enablePublicationInSettings') }}</p>
      <i18n-t v-else keypath="publicationNotConfigured" tag="p" scope="global" class="muted">
        <template #config><code>deployment.using: git</code></template>
      </i18n-t>
    </section>
    <PendingChanges v-else />
  </template>
  <p v-else class="muted">{{ t('gitUnavailable') }}</p>
</template>

<style scoped>
.publication-heading { justify-content: space-between; }
.publication-context { margin-block-start: .25rem; overflow-wrap: anywhere; }
.publication-context strong { color: var(--color-fg); font-weight: 600; }
</style>
