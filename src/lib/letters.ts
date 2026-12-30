/** The letter a name is listed under. Accents do not count, and names that start with a number or a sign share "#". */
export function letterOf(name: string): string {
  const first = [...name.trim().normalize('NFD')][0]?.toUpperCase() ?? ''
  return /\p{L}/u.test(first) ? first : '#'
}

/** Finds a person's row on the page. */
export const personRowId = (id: string) => `person-${id}`

export interface LetterStop<Person> { letter: string; first: Person; count: number }

/** Where each letter begins in a list that is sorted by name. */
export function letterStops<Person extends { name: string }>(people: Person[]): LetterStop<Person>[] {
  const stops = new Map<string, LetterStop<Person>>()
  for (const person of people) {
    const letter = letterOf(person.name)
    const stop = stops.get(letter)
    if (stop) stop.count += 1
    else stops.set(letter, { letter, first: person, count: 1 })
  }
  return [...stops.values()]
}
