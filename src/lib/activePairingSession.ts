import { useSyncExternalStore } from 'react';

const activeSessions = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function registerActivePairingSession(sessionId: string): () => void {
  activeSessions.add(sessionId);
  emit();
  return () => {
    activeSessions.delete(sessionId);
    emit();
  };
}

export function useIsPairingSessionActive(sessionId: string | undefined): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => (sessionId ? activeSessions.has(sessionId) : false),
    () => false,
  );
}
