/** Largura e altura de PNG, GIF, JPEG e WebP, lidas do começo do arquivo; null se for outro formato. */
export function imageSize(file: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const text = (start: number, end: number) => String.fromCharCode(...file.subarray(start, end))
  if (file.length < 30) return null
  if (text(1, 4) === 'PNG') return { width: view.getUint32(16), height: view.getUint32(20) }
  if (text(0, 3) === 'GIF') return { width: view.getUint16(6, true), height: view.getUint16(8, true) }
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return webpSize(view, text(12, 16))
  if (view.getUint16(0) !== 0xffd8) return null

  // JPEG: blocos em sequência até o que descreve a imagem (SOF: C0 a CF, menos C4, C8 e CC).
  for (let at = 2; at + 9 < file.length; at += 2 + view.getUint16(at + 2)) {
    const marker = view.getUint16(at)
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) }
    }
    if (marker >> 8 !== 0xff) return null
  }
  return null
}

function webpSize(view: DataView, kind: string): { width: number; height: number } | null {
  if (kind === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
  if (kind === 'VP8L') {
    const bits = view.getUint32(21, true)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  const size24 = (at: number) => (view.getUint32(at, true) & 0xffffff) + 1
  return kind === 'VP8X' ? { width: size24(24), height: (view.getUint32(26, true) >>> 8) + 1 } : null
}
