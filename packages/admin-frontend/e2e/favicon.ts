import { expect, type Page } from '@playwright/test'

export const expectAlbazFavicon = async (page: Page) => {
  const icon = page.locator('head link[rel="icon"]')
  await expect(icon).toHaveCount(1)
  const title = await icon.evaluate(async (link: HTMLLinkElement) => {
    const svg = await (await fetch(link.href)).text()
    return new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('svg > title')?.textContent
  })
  expect(title).toBe('Albaz')
}
