import { openFileSystemAdmin } from '@albaz/admin-core'
import type { ContentStatusReport } from '@albaz/admin-core'
import type { ProjectConfig } from '@albaz/schema'

import { logger } from './logger'

const pendingContent = (
  report: ContentStatusReport,
): ContentStatusReport['posts'] => report.posts.filter(post =>
  post.state !== 'clean')

const pendingMessage = (
  report: ContentStatusReport,
  action: string,
): string => {
  const pending = pendingContent(report)
  return [
    `content is not synchronized (${pending.length} pending)`,
    ...pending.map(post => `  ${post.routePath}: ${post.state}`),
    action,
  ].join('\n')
}

export const prepareBuildData = async ({ data, typst }: ProjectConfig) => {
  if (data.build === 'remote' || ! data.localDir) return
  const dataDir = data.localDir
  const report = await (await openFileSystemAdmin({ dataDir }))
    .getContentStatus()
  if (! report.clean) {
    logger.fatal(pendingMessage(
      report,
      'run `albaz sync` before building',
    ))
  }
  return typst?.render === 'browser' ? undefined : dataDir
}

export const warnIfContentUnsynchronized = async (
  dataDir: string | undefined,
): Promise<void> => {
  if (! dataDir) return
  try {
    const report = await (await openFileSystemAdmin({ dataDir }))
      .getContentStatus()
    if (! report.clean) {
      logger.warn(pendingMessage(
        report,
        'run `albaz sync` before publishing',
      ))
    }
  }
  catch (error) {
    logger.warn(
      `could not check content synchronization: ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
  }
}
