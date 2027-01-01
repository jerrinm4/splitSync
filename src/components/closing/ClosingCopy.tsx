import { useMemo, useState } from 'react'
import { Copy, Share2 } from 'lucide-react'
import { MessagePreview } from '@/components/members/MessagePreview'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import type { ClosingSheet } from '@/lib/closing'
import { closingMessage } from '@/lib/closing-message'
import { copyText, shareText } from '@/lib/share'
import type { TripDetails } from '@/types/trip'

/** The sheet as a message for a group chat. About groups and not about people, unless the names are turned on. */
export function ClosingCopy({ trip, sheet }: { trip: TripDetails; sheet: ClosingSheet }) {
  const [open, setOpen] = useState(false)
  const [names, setNames] = useState(false)
  const { toast } = useToast()
  const text = useMemo(() => open ? closingMessage(trip, sheet, names) : '', [open, trip, sheet, names])
  const copy = async () => {
    if (!await copyText(text, 'Copy this message:')) return
    toast({ title: 'Message copied', description: names ? 'With the names.' : 'Without names.' })
    setOpen(false)
  }
  return (
    <Dialog open={open} onOpenChange={next => { setOpen(next); if (next) setNames(false) }}>
      <DialogTrigger asChild><Button variant="outline" size="icon" aria-label="Copy closing message"><Copy /></Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Copy message</DialogTitle>
          <DialogDescription>For your group chat. This is what will be copied.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <MessagePreview text={text} />
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0"><Label htmlFor="closing-names" className="font-medium">Show names</Label><p id="closing-names-help" className="text-xs text-muted-foreground">Who pays and who gets how much.</p></div>
            <Switch id="closing-names" checked={names} onCheckedChange={setNames} aria-describedby="closing-names-help" />
          </div>
          <div className="flex gap-2">
            <Button type="button" className="flex-1" onClick={() => { void copy() }}><Copy /> Copy</Button>
            {typeof navigator.share === 'function' && <Button type="button" variant="outline" className="flex-1" onClick={() => { void shareText({ text }) }}><Share2 /> Send</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
