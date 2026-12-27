import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAddTripAdmin, useUpdateTripAdmin, type TripAdmin } from '@/features/trips/hooks/useTripAdmins'
import { useToast } from '@/hooks/use-toast'
import { ACCESS_AREAS, DEFAULT_ACCESS, PRESETS, describeAccess, matchPreset, tidyAccess, type AccessAction, type Permission } from '@/lib/permissions'

type Level = 'no' | 'own' | 'all'

function AccessForm({ tripId, admin, onClose }: { tripId: string; admin?: TripAdmin; onClose: () => void }) {
  const addAdmin = useAddTripAdmin()
  const updateAdmin = useUpdateTripAdmin()
  const { toast } = useToast()
  const [email, setEmail] = useState('')
  const [access, setAccess] = useState<Permission[]>(() => admin?.permissions ? tidyAccess(admin.permissions) : DEFAULT_ACCESS)
  const preset = matchPreset(access)
  const [showExact, setShowExact] = useState(!preset)
  const busy = addAdmin.isPending || updateAdmin.isPending

  const levelOf = ({ key, own }: AccessAction): Level => access.includes(key) ? 'all' : own && access.includes(own) ? 'own' : 'no'
  const setLevel = ({ key, own }: AccessAction, level: Level) => {
    const others = access.filter(item => item !== key && item !== own)
    setAccess(tidyAccess(level === 'all' ? [...others, key] : level === 'own' && own ? [...others, own] : others))
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    const address = admin?.email ?? email.trim()
    if (!address) return
    try {
      if (admin) await updateAdmin.mutateAsync({ tripId, userId: admin.user_id, permissions: access })
      else await addAdmin.mutateAsync({ tripId, email: address, permissions: access })
      toast({ title: admin ? 'Access changed' : 'Admin added', description: `${address}: ${describeAccess(access)}` })
      onClose()
    } catch (error) {
      toast({ title: admin ? 'Access was not changed' : 'The admin was not added', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  return (
    <form onSubmit={save} className="space-y-5 pt-2">
      {!admin && (
        <div className="space-y-2">
          <Label htmlFor="email">Email address</Label>
          <Input id="email" type="email" value={email} onChange={event => setEmail(event.target.value)} required placeholder="user@example.com" autoComplete="off" data-1p-ignore />
        </div>
      )}

      <fieldset>
        <legend className="mb-2 text-sm font-medium text-foreground">What can they do?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {PRESETS.map(({ id, label, help, permissions }) => (
            <label key={id} className={`cursor-pointer rounded-lg border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring ${preset?.id === id ? 'border-primary bg-primary/10' : 'border-border bg-background/50 hover:bg-muted'}`}>
              <input type="radio" name="access-preset" value={id} checked={preset?.id === id} onChange={() => setAccess(permissions)} autoFocus={!!admin && preset?.id === id} className="sr-only" />
              <span className="block text-sm font-semibold text-foreground">{label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{help}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="rounded-lg border border-border">
        <button type="button" autoFocus={!!admin && !preset} aria-expanded={showExact} aria-controls="exact-access" onClick={() => setShowExact(!showExact)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span>Choose exactly{!preset && <span className="font-normal text-muted-foreground"> · Custom</span>}</span>
          <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${showExact ? 'rotate-180' : ''}`} />
        </button>
        {showExact && (
          <div id="exact-access" className="divide-y divide-border border-t border-border">
            {ACCESS_AREAS.map(({ label: area, help, actions }) => (
              <fieldset key={area} className="px-3 py-2">
                <legend className="float-left w-full text-sm font-medium text-foreground">{area}</legend>
                {help && <p className="clear-both text-xs text-muted-foreground">{help}</p>}
                <div className="clear-both flex flex-wrap items-center gap-x-5">
                  {actions.map(action => action.own ? (
                    <label key={action.key} className="flex min-h-10 w-full items-center gap-2 text-sm text-foreground">
                      <span className="w-14">{action.label}</span>
                      <select value={levelOf(action)} onChange={event => setLevel(action, event.target.value as Level)}
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
                        <option value="no">No</option>
                        <option value="own">Only their own</option>
                        <option value="all">All</option>
                      </select>
                    </label>
                  ) : (
                    <label key={action.key} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-foreground">
                      <Checkbox className="rounded-[4px]" checked={access.includes(action.key)} onCheckedChange={checked => setLevel(action, checked === true ? 'all' : 'no')} />
                      {action.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground">Every admin can see the whole event. Only you can manage admins, change the UPI ID or delete the event.</p>
      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy}>{admin ? busy ? 'Saving...' : 'Save access' : busy ? 'Adding...' : 'Add admin'}</Button>
      </DialogFooter>
    </form>
  )
}

/** Adds an admin, or changes what the given one may do. */
export function AdminAccessDialog({ tripId, admin, open, onClose }: { tripId: string; admin?: TripAdmin; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{admin ? 'Change access' : 'Add an admin'}</DialogTitle>
          <DialogDescription>{admin ? <span className="break-all">{admin.email}</span> : 'They must already have a SplitSync account.'}</DialogDescription>
        </DialogHeader>
        <AccessForm tripId={tripId} admin={admin} onClose={onClose} />
      </DialogContent>
    </Dialog>
  )
}
