import { useState } from 'react'
import { Download, Share, SquarePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { install, useInstall } from '@/lib/install'

/** Only shown where the browser can install the app and it is not installed yet. */
export function InstallButton() {
  const way = useInstall()
  const [steps, setSteps] = useState(false)
  if (!way) return null
  return (
    <>
      <Button variant="secondary" className="w-full justify-start" onClick={() => { if (way === 'button') void install(); else setSteps(true) }}><Download /> Install app</Button>
      <Dialog open={steps} onOpenChange={setSteps}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Put SplitSync on your home screen</DialogTitle>
            <DialogDescription>It then opens like any other app, also without internet.</DialogDescription>
          </DialogHeader>
          <ol className="space-y-3 text-sm">
            <li className="flex items-center gap-3"><Share aria-hidden="true" className="h-5 w-5 shrink-0 text-primary" /><span>1. Tap <strong>Share</strong> in Safari.</span></li>
            <li className="flex items-center gap-3"><SquarePlus aria-hidden="true" className="h-5 w-5 shrink-0 text-primary" /><span>2. Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</span></li>
          </ol>
        </DialogContent>
      </Dialog>
    </>
  )
}
