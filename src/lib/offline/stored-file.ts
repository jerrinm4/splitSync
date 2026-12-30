/** Private windows in Safari cannot keep files in IndexedDB, only their bytes. */
export interface StoredFile { bytes: ArrayBuffer; type: string }

export const packFile = async (file: Blob): Promise<StoredFile> => ({ bytes: await file.arrayBuffer(), type: file.type })
export const unpackFile = (stored: Blob | StoredFile): Blob => stored instanceof Blob ? stored : new Blob([stored.bytes], { type: stored.type })
