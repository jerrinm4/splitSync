import { createStore, del, get, set } from 'idb-keyval'

let opened: ReturnType<typeof createStore> | undefined
const store = () => opened ??= createStore('splitsync-login', 'login')

/** The login where the service worker can read it. It has no access to localStorage, where the app keeps its own. */
export const loginCopy = {
  getItem: async (key: string) => await get<string>(key, store()) ?? null,
  setItem: (key: string, value: string) => set(key, value, store()),
  removeItem: (key: string) => del(key, store()),
}
