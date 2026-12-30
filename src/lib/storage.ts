let asked = false

/**
 * Phones may delete what a site saved when space runs low. This asks them to keep it, because changes that are
 * not sent yet exist nowhere else. Chrome and Safari decide on their own; Firefox asks the person.
 */
export async function protectSavedData() {
  if (asked || !navigator.storage?.persist) return
  asked = true
  try {
    if (!await navigator.storage.persisted()) await navigator.storage.persist()
  } catch { /* Everything still works; the browser just keeps its usual rules. */ }
}
