import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SPONSOR, SPONSOR_LABEL_LENGTH } from '@/lib/sponsors'

/** What a sponsor is called on the pages and in messages. */
export function SponsorLabelField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-2">
      <Label htmlFor="sponsor-label">Shown as</Label>
      <Input id="sponsor-label" value={value} maxLength={SPONSOR_LABEL_LENGTH} autoComplete="off" autoCapitalize="words" placeholder={SPONSOR} onChange={event => onChange(event.target.value)} />
    </div>
  )
}
