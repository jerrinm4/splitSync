import { clear, createStore, del, get, keys, set } from 'idb-keyval'
import { lastUserId } from '@/lib/offline/session'
import { packFile, unpackFile, type StoredFile } from '@/lib/offline/stored-file'

// Loaded with the first page, for signing out. What is in a draft is checked in expense-draft.ts, which is loaded with the form.
const PREFIX = 'splitsync-draft/'
let opened: ReturnType<typeof createStore> | undefined
const photos = () => opened ??= createStore('splitsync-drafts', 'photos')

/** One unfinished expense for each person, event and way to start: `from` is the expense that is copied, or the person it is for. */
export const draftKey = (tripId: string, from: string) => `${PREFIX}${lastUserId()}/${tripId}/${from}`

// Local storage writes at once, so it is there even when the phone closes the app behind the camera.
export function readDraftText(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
export function writeDraft(key: string, draft: object | undefined) {
  try {
    if (draft) localStorage.setItem(key, JSON.stringify(draft))
    else localStorage.removeItem(key)
  } catch { /* Storage is blocked or full. The form works as before. */ }
}

export async function readDraftPhoto(key: string): Promise<Blob | undefined> {
  try {
    const stored = await get<StoredFile>(key, photos())
    return stored && unpackFile(stored)
  } catch { return undefined }
}
/** Says if the photo is really kept. */
export async function writeDraftPhoto(key: string, photo: Blob | undefined): Promise<boolean> {
  try {
    if (photo) await set(key, await packFile(photo), photos())
    else await del(key, photos())
    return !!photo
  } catch { return false }
}

/** Removes the unfinished expenses of one event, or all of them. */
export async function forgetDrafts(tripId?: string) {
  const own = (key: unknown) => String(key).startsWith(PREFIX) && (!tripId || String(key).includes(`/${tripId}/`))
  try {
    for (const key of Object.keys(localStorage).filter(own)) localStorage.removeItem(key)
    if (tripId) await Promise.all((await keys(photos())).filter(own).map(key => del(key, photos())))
    else await clear(photos())
  } catch { /* Nothing was saved. */ }
}
