import z from 'zod'

export * from './runtime'

export const PostMeta = z.object({
  file: z.string(),
  title: z.string(),
  summary: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  tags: z.array(z.string()),
})
export type PostMeta = z.infer<typeof PostMeta>

export const PostIndex = z.object({
  posts: z.array(PostMeta),
})
export type PostIndex = z.infer<typeof PostIndex>

export const PostContent = z.object({
  text: z.string(),
})
export type PostContent = z.infer<typeof PostContent>
