import { useState } from 'react'
import { Check, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { sameName } from '@/lib/people'

const FIRST_SHOWN = 12

interface Props {
  name: string
  onName: (name: string) => void
  suggestions: string[]
  chosen: string[]
  onChosen: (names: string[]) => void
  existing: string[]
}

/** A name box plus people from earlier events. Typing narrows the list down. */
export function AddPeopleFields({ name, onName, suggestions, chosen, onChosen, existing }: Props) {
  const [showAll, setShowAll] = useState(false)
  const typed = sameName(name)
  const matches = suggestions.filter(person => chosen.includes(person) || sameName(person).includes(typed))
  const shown = showAll || typed ? matches : matches.filter((person, index) => index < FIRST_SHOWN || chosen.includes(person))
  const alreadyHere = !!typed && existing.some(person => sameName(person) === typed)

  const toggle = (person: string) => {
    if (chosen.includes(person)) { onChosen(chosen.filter(other => other !== person)); return }
    onChosen([...chosen, person])
    // The typed letters were only there to find this person.
    if (typed && sameName(person).includes(typed)) onName('')
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">Name</Label>
        <Input id="name" value={name} onChange={event => onName(event.target.value)} required={!chosen.length} autoComplete="off" autoCapitalize="words"
          aria-describedby={alreadyHere ? 'name-exists' : undefined} className="bg-background/50" placeholder="Enter name" />
        {alreadyHere && <p id="name-exists" className="text-sm text-amber-800 dark:text-amber-300">Someone with this name is already here.</p>}
      </div>
      {shown.length > 0 && (
        <div role="group" aria-label="People from your other events" className="space-y-2">
          <p className="text-sm text-muted-foreground">From your other events. Tap everyone you want to add.</p>
          <div className="flex flex-wrap gap-2">
            {shown.map(person => {
              const isChosen = chosen.includes(person)
              return (
                <button key={person} type="button" aria-pressed={isChosen} onClick={() => toggle(person)}
                  className={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${isChosen ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background/50 text-foreground hover:bg-muted'}`}>
                  {isChosen ? <Check className="h-4 w-4 shrink-0" /> : <Plus className="h-4 w-4 shrink-0" />}<span className="truncate">{person}</span>
                </button>
              )
            })}
          </div>
          {matches.length > shown.length && <Button type="button" variant="link" size="sm" className="h-8 px-0" onClick={() => setShowAll(true)}>Show all {matches.length}</Button>}
        </div>
      )}
    </div>
  )
}
