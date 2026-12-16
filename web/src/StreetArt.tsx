import { useLayoutEffect, useRef } from 'react'

// Keep the facade at its original scale. Outside the walls, widen the field
// of view progressively around the street horizon using the same source image.
function drawStreet(image: HTMLImageElement, canvas: HTMLCanvasElement, left: number, right: number) {
  const art = image.getBoundingClientRect()
  const frame = canvas.getBoundingClientRect()
  if (!image.naturalWidth || !art.width || !frame.width) return
  const west = art.left - frame.left
  const east = frame.right - art.right
  if (west <= 0.5 && east <= 0.5) {
    if (canvas.width) canvas.width = 0
    return
  }

  const density = Math.min(window.devicePixelRatio, 2)
  canvas.width = Math.round(frame.width * density)
  canvas.height = Math.round(frame.height * density)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { naturalWidth: width, naturalHeight: height } = image
  // The portrait has a narrow strip of sky and street beyond the right wall.
  // Keep its full height so the horizon and the paving meet at the same level.
  if (left === 0) {
    const x = Math.round(art.width * right * density)
    ctx.drawImage(
      image,
      width * right,
      0,
      width * (1 - right),
      height,
      x,
      0,
      canvas.width - x,
      canvas.height,
    )
    return
  }

  const extend = (gap: number, fraction: number, fromRight: boolean) => {
    if (gap <= 0.5 || fraction <= 0) return
    const source = width * fraction
    const span = Math.round((art.width * fraction + gap) * density)
    const ratio = 1 + gap / (art.width * fraction)
    let previous = 0
    for (let i = 1; i <= span; i++) {
      // Travel from the wall to the outermost pixel without repeating any part
      // of the street. Ease the vertical zoom so the pavement stays connected.
      const t = i / span
      const distance = source * t * (1 + 0.7 * (1 - t) ** 2 * (1 - 1 / ratio))
      const h = (height * (1 + (ratio - 1) * (1 - t) ** 3)) / ratio
      ctx.drawImage(
        image,
        fromRight ? width - source + previous : source - distance,
        (height - h) * 0.56,
        distance - previous,
        h,
        fromRight ? canvas.width - span + i - 1 : span - i,
        0,
        1,
        canvas.height,
      )
      previous = distance
    }
  }
  extend(west, left, false)
  extend(east, 1 - right, true)
}

export function StreetArt({
  src,
  name,
  left,
  right,
  portrait = false,
}: {
  src: string
  name: string
  left: number
  right: number
  portrait?: boolean
}) {
  const image = useRef<HTMLImageElement>(null)
  const sides = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const img = image.current!
    const canvas = sides.current!
    const draw = () => {
      if (!portrait && img.naturalHeight)
        img
          .closest<HTMLElement>('.scene')
          ?.style.setProperty('--art-aspect', String(img.naturalWidth / img.naturalHeight))
      drawStreet(img, canvas, left, right)
    }
    const observer = new ResizeObserver(draw)
    observer.observe(img)
    observer.observe(canvas)
    img.addEventListener('load', draw)
    return () => {
      observer.disconnect()
      img.removeEventListener('load', draw)
    }
  }, [src, left, right, portrait])

  return (
    <>
      <img ref={image} className={portrait ? 'portrait' : 'land'} src={src} alt={name} />
      <canvas className="streetEdges" ref={sides} width={0} height={0} aria-hidden />
    </>
  )
}
