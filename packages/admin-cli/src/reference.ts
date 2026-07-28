import { AdminCliError } from './errors'

export type PostReference =
  | { kind: 'id', value: string }
  | { kind: 'route', value: string }

export const postReferenceFromCli = (
  routePath: string | undefined,
  id: string | undefined,
): PostReference => {
  if (routePath !== undefined && id !== undefined) {
    throw new AdminCliError(
      'post_reference_conflict',
      'Provide a route path or --id <id>, not both',
    )
  }
  if (id !== undefined) return { kind: 'id', value: id }
  if (routePath !== undefined) return { kind: 'route', value: routePath }
  throw new AdminCliError(
    'post_reference_required',
    'Provide a route path or --id <id>',
  )
}

export const formatPostReference = (
  reference: PostReference,
): string => reference.value
