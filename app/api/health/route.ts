import { NextResponse } from 'next/server';
import firebaseConfig from '../../../firebase-applet-config.json';

export async function GET() {
  return NextResponse.json({
    ok: true,
    engine: 'firebase-firestore',
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
    timestamp: new Date().toISOString(),
  });
}
