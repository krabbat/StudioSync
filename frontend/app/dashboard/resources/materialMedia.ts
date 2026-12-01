import api from '@/services/api'
import { proxyFileUrl } from '@/lib/utils'
import type { MaterialFile } from '@/lib/materialManager'

export async function fetchMaterialBlob(file: MaterialFile, signal: AbortSignal) {
    const path = proxyFileUrl(file.file_url)
    if (!path?.startsWith('/media/resources/')) throw new Error('material')
    const { data } = await api.get<Blob>(path, { baseURL: '/', responseType: 'blob', signal })
    return data
}

export async function loadMaterialPdf(blob: Blob, signal: AbortSignal) {
    const pdfjs = await import('pdfjs-dist')
    const data = await blob.arrayBuffer()
    signal.throwIfAborted()
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url,
    ).toString()
    const assetPath = new URL('/pdf-assets/', window.location.origin)
    const task = pdfjs.getDocument({
        data, isEvalSupported: false, useSystemFonts: true,
        cMapUrl: new URL('cmaps/', assetPath).href, cMapPacked: true,
        standardFontDataUrl: new URL('standard_fonts/', assetPath).href,
        wasmUrl: new URL('wasm/', assetPath).href,
        iccUrl: new URL('iccs/', assetPath).href,
    })
    const dispose = () => { void task.destroy().catch(() => undefined) }
    signal.addEventListener('abort', dispose, { once: true })
    return task.promise
}
