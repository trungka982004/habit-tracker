/**
 * Client-side persistence boundary shared by the legacy UI and its Next.js API.
 * @template T
 * @param {{storage: Storage, storageKey: string, fetchImpl?: typeof fetch}} options
 * @returns {{loadLocal: () => T|null, saveLocal: (store:T)=>void, sync: (method:'GET'|'POST'|'PUT', store?:T)=>Promise<any>}}
 */
export function createWorkspaceRepository({ storage, storageKey, fetchImpl = fetch }) {
  return {
    loadLocal() {
      try {
        const value = storage.getItem(storageKey);
        return value ? JSON.parse(value) : null;
      } catch {
        return null;
      }
    },
    saveLocal(store) {
      storage.setItem(storageKey, JSON.stringify(store));
    },
    async sync(method, store) {
      const response = await fetchImpl('/api/sync', {
        method,
        cache: method === 'GET' ? 'no-store' : undefined,
        headers: store === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: store === undefined ? undefined : JSON.stringify(store),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = result?.error?.message || result?.error || 'Workspace sync failed.';
        const error = new Error(typeof message === 'string' ? message : 'Workspace sync failed.');
        error.status = response.status;
        error.code = result?.error?.code;
        throw error;
      }
      return result;
    },
  };
}
