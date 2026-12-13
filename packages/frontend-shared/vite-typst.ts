import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { Plugin } from 'vite'

const require = createRequire(import.meta.url)

export const typstNotices = (): Plugin => ({
  name: 'albaz:typst-licenses',
  async generateBundle() {
    const typstLicense = path.resolve(path.dirname(require.resolve('@myriaddreamin/typst.ts')), '../../LICENSE')
    const fontNotice = path.resolve(path.dirname(require.resolve('@typst-wasm/fonts/DejaVuSansMono.ttf')), '../NOTICE')
    const [typst, fonts] = await Promise.all([readFile(typstLicense, 'utf8'), readFile(fontNotice, 'utf8')])
    this.emitFile({ type: 'asset', fileName: 'typst-NOTICES.txt', source: `Typst.ts\n\n${typst}\nBundled fonts\n\n${fonts}` })
  },
})
