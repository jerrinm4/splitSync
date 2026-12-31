import { useMemo, useState } from 'react'
import { Copy, Share2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import { COPY_TOPICS, copyCounts, copyMessage, copyTopicOf, lastCopyChoice, lastGivenChoice, lastSponsorChoice, moneyToReturn, namesSponsors, saveCopyChoice, saveGivenChoice, saveSponsorChoice, type CopyWho } from '@/lib/copy-summary'
import { hasPerHead, moneyBoard, type MoneyBoard } from '@/lib/expected'
import { formatMoney } from '@/lib/money'
import { copyText, shareText } from '@/lib/share'
import { sponsorsOf } from '@/lib/sponsors'
import type { TripDetails, TripMember } from '@/types/trip'

interface CopyDialogProps { trip: TripDetails; /** Without the sponsors. */ members: TripMember[]; board: MoneyBoard }

/** The message as a chat shows it: what is between stars is bold. */
function Preview({ text }: { text: string }) {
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

function CopyBody({ trip, members, board: pageBoard, onDone }: CopyDialogProps & { onDone: () => void }) {
  const { toast } = useToast()
  const [who, setWho] = useState(lastCopyChoice)
  const [details, setDetails] = useState(false)
  const [sponsors, setSponsors] = useState(lastSponsorChoice)
  const [given, setGiven] = useState(lastGivenChoice)
  // It starts like the page behind it, and changes only this message.
  const [view, setView] = useState(pageBoard.view)
  const board = useMemo(() => view === pageBoard.view ? pageBoard : moneyBoard(trip, view), [trip, view, pageBoard])
  const topic = copyTopicOf(who)
  const choice = topic.choices.find(({ id }) => id === who)!
  const counts = copyCounts({ event: trip, people: members, board })
  const holders = who === 'BALANCES' ? moneyToReturn({ event: trip, people: members, board }) : []
  // A reminder has no payments to list.
  const canDetail = who !== 'NOT_PAID'
  const text = copyMessage({ event: trip, people: members, board, who, detailed: details && canDetail, sponsors, given })

  const choose = (next: CopyWho) => { setWho(next); saveCopyChoice(next) }
  const copy = async () => {
    if (!await copyText(text, 'Copy this message:')) return
    toast({ title: 'Message copied', description: `${choice.label}: ${counts[who]} ${counts[who] === 1 ? 'person' : 'people'}` })
    onDone()
  }

  return (
    <div className="space-y-4">
      <Segmented label="What to copy" value={topic.id} onChange={next => choose(COPY_TOPICS.find(({ id }) => id === next)!.choices[0]!.id)} options={COPY_TOPICS.map(({ id, label }) => ({ value: id, label }))} />
      {topic.id === 'BALANCES' && hasPerHead(trip) && <Segmented label="What each person should pay" value={view} onChange={setView} options={[{ value: 'PER_HEAD', label: 'Per head' }, { value: 'ACTUAL', label: 'Actual cost' }]} />}
      <div className="space-y-2">
        <div role="group" aria-label="Who to include" className="flex flex-wrap gap-2">
          {topic.choices.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={who === id} onClick={() => choose(id)} className="chip max-[359px]:px-2.5 max-[359px]:text-xs">{label} <span className="text-xs tabular-nums opacity-80">{counts[id]}</span></button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{choice.about}</p>
      </div>
      {counts[who] === 0
        ? <p className="rounded-2xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{choice.nobody}. Nothing to copy.</p>
        : <>
            <Preview text={text} />
            {canDetail && <div className="flex items-center justify-between gap-4">
              <Label htmlFor="copy-details" className="font-medium">{who === 'HOLDS' ? 'Show got and spent' : topic.id === 'BALANCES' ? 'Show paid and share' : 'Show every payment'}</Label>
              <Switch id="copy-details" checked={details} onCheckedChange={setDetails} />
            </div>}
            {holders.length > 0 && <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <Label htmlFor="copy-given" className="font-medium">Show event money</Label>
                <p id="copy-given-about" className="text-xs text-muted-foreground">{holders.length === 1 ? `${holders[0]!.name} has` : `${holders.length} people have`} {formatMoney(holders.reduce((sum, { amount }) => sum + amount, 0), trip.currency)} to return.</p>
              </div>
              <Switch id="copy-given" aria-describedby="copy-given-about" checked={given} onCheckedChange={shown => { setGiven(shown); saveGivenChoice(shown) }} />
            </div>}
            {namesSponsors(who) && sponsorsOf(trip).length > 0 && <div className="flex items-center justify-between gap-4">
              <Label htmlFor="copy-sponsors" className="font-medium">Show sponsors</Label>
              <Switch id="copy-sponsors" checked={sponsors} onCheckedChange={shown => { setSponsors(shown); saveSponsorChoice(shown) }} />
            </div>}
            <div className="flex gap-2">
              <Button type="button" className="flex-1" onClick={() => { void copy() }}><Copy /> Copy</Button>
              {typeof navigator.share === 'function' && <Button type="button" variant="outline" className="flex-1" onClick={() => { void shareText({ text }) }}><Share2 /> Send</Button>}
            </div>
          </>}
    </div>
  )
}

/** A message for a group chat about what is left to pay, or about who has paid. It is shown before it is copied. */
export function CopyDialog(props: CopyDialogProps) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" size="icon" aria-label="Copy message"><Copy /></Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Copy message</DialogTitle>
          <DialogDescription>For your group chat. This is what will be copied.</DialogDescription>
        </DialogHeader>
        <CopyBody {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
