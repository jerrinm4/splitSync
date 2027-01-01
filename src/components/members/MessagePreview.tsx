/** The message as a chat shows it: what is between stars is bold. */
export function MessagePreview({ text }: { text: string }) {
  return (
    // It can be long, so it scrolls by itself, also with the keyboard.
    <div role="region" aria-label="Message" tabIndex={0} className="max-h-[38dvh] overflow-y-auto overscroll-contain rounded-2xl rounded-tl-md border border-border bg-muted/60 px-4 py-3 text-sm leading-relaxed [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {text.split('\n').map((line, index) => {
        const bold = /^\*(.+)\*$/.exec(line)?.[1]
        if (/^-+$/.test(line)) return <hr key={index} className="my-1.5 border-border" />
        return <p key={index} className={bold ? 'min-h-2 font-bold' : line.startsWith(' ') ? 'pl-5 text-muted-foreground' : 'min-h-2'}>{bold ?? line.trim()}</p>
      })}
    </div>
  )
}
