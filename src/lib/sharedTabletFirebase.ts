// ---------------------------------------------------------------------------
// FAMILYQUEST (QUEKI) — FUNCTIONS-ONLY FIREBASE INIT FOR SHARED TABLET MODE
// ---------------------------------------------------------------------------
// Deliberately avoids importing `firebase/auth`, `firebase/firestore`, or
// `firebase/messaging` so the standalone `/tablet` bundle stays minimal and
// never initializes IndexedDB multi-tab persistence on older Android/Fire Silk
// browsers. When mounted inside the main authenticated app (e.g. Settings),
// it reuses the already-initialized default Firebase app so auth context is
// preserved for parent callables.
// ---------------------------------------------------------------------------

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';

const REQUIRED_FIREBASE_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

export const FIREBASE_FUNCTIONS_REGION = 'europe-west1';

function getOrInitTabletApp(): FirebaseApp {
  const existing = getApps();
  if (existing.length > 0 && existing[0]) {
    return existing[0];
  }

  const missing = REQUIRED_FIREBASE_VARS.filter((name) => !import.meta.env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Missing Firebase configuration:\n${missing.map((name) => `- ${name}`).join('\n')}`,
    );
  }

  return initializeApp({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string,
    appId: import.meta.env.VITE_FIREBASE_APP_ID as string,
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined,
  });
}

export const sharedTabletFunctions = getFunctions(getOrInitTabletApp(), FIREBASE_FUNCTIONS_REGION);

if (import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true') {
  const emulatorHost = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1';
  const functionsPort = Number(import.meta.env.VITE_FIREBASE_FUNCTIONS_EMULATOR_PORT || 5001);
  connectFunctionsEmulator(sharedTabletFunctions, emulatorHost, functionsPort);
}
