import { formatUpiAmount, upiPictureHint, type UpiAmount } from './upi'

export interface UpiImageDetails {
  eventName: string
  payeeName: string
  upiId: string
  amountPaise: UpiAmount
  note: string
}

const WIDTH = 1080
const CARD = { x: 80, width: 920, radius: 56 }
const TEXT_WIDTH = 780
const AVATAR = 68
const PURPLE = '#4527b4'

/** Whole letters, so an accent or vowel sign is never split from its letter. */
const letters = (text: string) => typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment) : [...text]

/** Breaks text into lines. Words wider than a line, such as a UPI ID, break anywhere. Text past `maxLines` ends in "…". */
export function wrapText(text: string, width: number, maxLines: number, measure: (text: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.trim().split(/\s+/)) {
    const joined = line ? `${line} ${word}` : word
    if (measure(joined) <= width) { line = joined; continue }
    if (line) lines.push(line)
    line = ''
    for (const letter of letters(word)) {
      if (line && measure(line + letter) > width) { lines.push(line); line = '' }
      line += letter
    }
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines

  const last = letters(lines[maxLines - 1] ?? '')
  while (last.length && measure(`${last.join('').trimEnd()}…`) > width) last.pop()
  return [...lines.slice(0, maxLines - 1), `${last.join('').trimEnd()}…`]
}

/**
 * Draws the payment image people save or send. `qr` is the SVG path of the code and its width in squares, including
 * the empty border that scanners need. The colours do not follow the app theme, because the image leaves the app.
 */
export function drawUpiImage(canvas: HTMLCanvasElement, qr: { path: string; squares: number }, details: UpiImageDetails) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  const family = getComputedStyle(document.body).fontFamily || 'sans-serif'

  const block = (text: string, weight: number, size: number, color: string, maxLines: number) => {
    const font = `${weight} ${size}px ${family}`
    ctx.font = font
    const lines = text.trim() ? wrapText(text, TEXT_WIDTH, maxLines, value => ctx.measureText(value).width) : []
    const lineHeight = Math.round(size * 1.28)
    return { font, color, lines, lineHeight, height: lines.length * lineHeight }
  }
  const event = block(details.eventName, 600, 46, '#ffffff', 2)
  const payee = block(details.payeeName, 700, 60, '#18181b', 2)
  // Never shortened: people may type the ID by hand.
  const upiId = block(details.upiId, 500, 40, '#52525b', Infinity)
  const amount = block(details.amountPaise === null ? '' : formatUpiAmount(details.amountPaise), 800, 108, PURPLE, 1)
  const note = block(details.note.trim().toLowerCase() === details.eventName.trim().toLowerCase() ? '' : details.note, 500, 42, '#3f3f46', 2)
  const scan = block(upiPictureHint(details.amountPaise), 600, 44, '#ffffff', 1)
  const brand = block('SplitSync', 800, 36, '#e9e4ff', 1)

  // Long names and notes, above all in Indian scripts, make a busier code, so it gets more room to stay easy to scan.
  const qrWidth = qr.squares > 60 ? TEXT_WIDTH : 660
  // Whole pixels per square keep the edges of the code sharp.
  const square = Math.max(1, Math.floor(qrWidth / qr.squares))
  const qrSize = square * qr.squares

  const eventTop = 76
  const cardTop = eventTop + event.height + 32 + AVATAR
  const payeeTop = cardTop + AVATAR + 24
  const upiIdTop = payeeTop + payee.height + 4
  const qrTop = upiIdTop + upiId.height + 36
  const amountTop = qrTop + qrSize + 28
  const noteTop = amountTop + amount.height + 4
  const cardBottom = noteTop + note.height + 48
  const scanTop = cardBottom + 44
  const brandTop = scanTop + scan.height + 12

  canvas.width = WIDTH
  canvas.height = brandTop + brand.height + 60

  const circle = (x: number, y: number, radius: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  const write = ({ font, color, lines, lineHeight }: ReturnType<typeof block>, top: number) => {
    ctx.font = font
    ctx.fillStyle = color
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    lines.forEach((line, index) => ctx.fillText(line, WIDTH / 2, top + lineHeight * (index + 0.5)))
  }

  const background = ctx.createLinearGradient(0, 0, WIDTH, canvas.height)
  background.addColorStop(0, '#3519a0')
  background.addColorStop(1, '#6d49e6')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, WIDTH, canvas.height)
  circle(WIDTH - 40, 60, 300, 'rgba(255, 255, 255, 0.07)')
  circle(20, canvas.height - 40, 340, 'rgba(255, 255, 255, 0.06)')

  ctx.save()
  ctx.shadowColor = 'rgba(20, 6, 80, 0.35)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 20
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.roundRect(CARD.x, cardTop, CARD.width, cardBottom - cardTop, CARD.radius)
  ctx.fill()
  ctx.restore()

  circle(WIDTH / 2, cardTop, AVATAR, '#ffffff')
  circle(WIDTH / 2, cardTop, AVATAR - 10, '#e9e4ff')
  const initial = (letters(details.payeeName.trim())[0] ?? '₹').toUpperCase()
  ctx.font = `800 60px ${family}`
  const initialSize = Math.min(60, Math.floor(60 * 80 / ctx.measureText(initial).width))
  write({ ...payee, font: `800 ${initialSize}px ${family}`, color: PURPLE, lines: [initial] }, cardTop - payee.lineHeight / 2)

  write(event, eventTop)
  write(payee, payeeTop)
  write(upiId, upiIdTop)
  write(amount, amountTop)
  write(note, noteTop)
  write(scan, scanTop)
  write(brand, brandTop)

  const qrLeft = (WIDTH - qrSize) / 2
  ctx.save()
  ctx.translate(qrLeft, qrTop)
  ctx.scale(square, square)
  ctx.fillStyle = '#000000'
  ctx.fill(new Path2D(qr.path))
  ctx.restore()

  // Corner marks sit outside the empty border, so they cannot disturb a scanner.
  ctx.strokeStyle = PURPLE
  ctx.lineWidth = 10
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const corner = 78
  const curve = 34
  for (const [right, down] of [[false, false], [true, false], [false, true], [true, true]] as const) {
    const x = right ? qrLeft + qrSize : qrLeft
    const y = down ? qrTop + qrSize : qrTop
    const dx = right ? -1 : 1
    const dy = down ? -1 : 1
    ctx.beginPath()
    ctx.moveTo(x + dx * corner, y)
    ctx.arcTo(x, y, x, y + dy * curve, curve)
    ctx.lineTo(x, y + dy * corner)
    ctx.stroke()
  }
}
