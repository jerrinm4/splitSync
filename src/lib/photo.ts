const LONGEST_SIDE = 1920
const MAX_BYTES = 1024 * 1024

/**
 * Makes a photo small enough to keep and send. It happens on the device, also offline.
 * The page never shows the original, because a phone can run out of memory with it. Hidden details, such as the place, are gone too.
 */
export async function shrinkPhoto(original: Blob): Promise<Blob> {
  const url = URL.createObjectURL(original)
  try {
    const image = new Image()
    await new Promise((done, failed) => { image.onload = done; image.onerror = failed; image.src = url })
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')!
    // A see-through picture would get a black background as a JPEG.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    // Keeps small print on a bill readable.
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    let small: Blob | null = null
    for (const quality of [0.85, 0.7, 0.5, 0.3]) {
      small = await new Promise<Blob | null>(done => { canvas.toBlob(done, 'image/jpeg', quality) })
      if (small && small.size <= MAX_BYTES) break
    }
    if (!small) throw new Error('This photo could not be read.')
    return small
  } finally { URL.revokeObjectURL(url) }
}
