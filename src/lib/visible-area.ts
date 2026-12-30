/** Anything smaller than this is a browser toolbar, not a keyboard. */
const KEYBOARD_MIN_PX = 120

/**
 * A phone keyboard covers the page without changing its height.
 * These values let pop-ups and pages stay inside the part that can still be seen.
 */
export function trackVisibleArea() {
  const viewport = window.visualViewport
  if (!viewport) return
  const root = document.documentElement
  let lastHeight = viewport.height

  const update = () => {
    // Zooming in also shrinks the visible area, but the layout must stay put then.
    if (Math.abs(viewport.scale - 1) > 0.01) {
      for (const name of ['--visible-height', '--visible-top', '--keyboard-height']) root.style.removeProperty(name)
      root.removeAttribute('data-keyboard')
      return
    }
    const covered = root.clientHeight - viewport.height - viewport.offsetTop
    root.style.setProperty('--visible-height', `${viewport.height}px`)
    root.style.setProperty('--visible-top', `${viewport.offsetTop}px`)
    const keyboard = covered > KEYBOARD_MIN_PX
    root.style.setProperty('--keyboard-height', `${keyboard ? covered : 0}px`)
    root.toggleAttribute('data-keyboard', keyboard)

    const field = document.activeElement
    if (viewport.height < lastHeight && field?.closest('[role="dialog"]')) requestAnimationFrame(() => field.scrollIntoView({ block: 'nearest' }))
    lastHeight = viewport.height
  }
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  update()
}
