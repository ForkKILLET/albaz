import { AdminCliError } from './errors'

export const POST_FIELDS = [
  'id',
  'title',
  'summary',
  'route',
  'content',
  'createdAt',
  'updatedAt',
  'tags',
] as const

export type PostField = typeof POST_FIELDS[number]

export const DEFAULT_POST_LIST_FIELDS = [
  'title',
  'summary',
  'route',
  'content',
  'updatedAt',
  'tags',
] as const satisfies readonly PostField[]

export const DEFAULT_POST_GET_FIELDS = [
  'title',
  'summary',
  'route',
  'content',
  'createdAt',
  'updatedAt',
  'tags',
] as const satisfies readonly PostField[]

export class InvalidPostFieldsError extends AdminCliError {
  override name = 'InvalidPostFieldsError'
  readonly invalidFields: readonly string[]
  readonly availableFields = POST_FIELDS

  constructor(invalidFields: readonly string[]) {
    super(
      'post_fields_invalid',
      `Unknown post fields: ${invalidFields.join(', ')}`,
    )
    this.invalidFields = invalidFields
  }
}

export const parsePostFields = (
  value: string | undefined,
): readonly PostField[] | undefined => {
  if (value === undefined) return undefined

  const fields = [...new Set(value.split(',').map(field => field.trim()))]
  const available = new Set<string>(POST_FIELDS)
  const invalidFields = fields.filter(field => ! available.has(field))
  if (invalidFields.length) throw new InvalidPostFieldsError(invalidFields)
  return fields as PostField[]
}
