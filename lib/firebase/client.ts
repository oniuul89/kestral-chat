import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const envAuthDomain = (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '')
  .trim()
  .replace(/^https?:\/\//i, '')
  .replace(/\/+$/, '');

export const resolvedAuthDomain = envAuthDomain || firebaseConfig.authDomain;

const app =
  getApps().length > 0
    ? getApp()
    : initializeApp({
        ...firebaseConfig,
        authDomain: resolvedAuthDomain,
      });

function createOptimizedFirestore(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  if (typeof window === 'undefined') {
    return getFirestore(app, databaseId);
  }
  try {
    return initializeFirestore(
      app,
      {
        localCache: memoryLocalCache(),
        experimentalAutoDetectLongPolling: true,
      },
      databaseId
    );
  } catch {
    return getFirestore(app, databaseId);
  }
}

export const auth = getAuth(app);
export const db = createOptimizedFirestore();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let connectionTested = false;

export async function testConnection(): Promise<void> {
  if (typeof window === 'undefined' || connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      if (navigator.onLine) {
        // Retry once after transport auto-detection settles (e.g. behind proxy/VPN)
        await new Promise((resolve) => setTimeout(resolve, 1200));
        try {
          await getDocFromServer(doc(db, 'test', 'connection'));
          return;
        } catch (retryError) {
          if (retryError instanceof Error && retryError.message.includes('the client is offline')) {
            console.error('Please check your Firebase configuration.');
          }
          return;
        }
      }
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
