/**
 * Security Rule Verification Specification (Dirty Dozen Suite)
 * Documents and validates the 12 adversarial payloads against firestore.rules.
 * Run with @firebase/rules-unit-testing against the Firestore emulator when available.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated live song hijack',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: null,
    payload: { liveSongId: 'still', liveStanzaIndex: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified admin email spoofing',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'spoof-uid', email: 'fritzrace@gmail.com', email_verified: false },
    payload: { hasDirectorPin: false, pinVersion: 2 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Direct read of write-only PIN secret document',
    operation: 'get',
    path: '/rooms/SUNDAY-MASS/secrets/pin',
    auth: { uid: 'director-1', email: 'director@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Forging director grant with invalid PIN proof',
    operation: 'create',
    path: '/rooms/SUNDAY-MASS/directors/attacker',
    auth: { uid: 'attacker', email: 'attacker@example.com', email_verified: true },
    payload: {
      uid: 'attacker',
      displayName: 'Attacker',
      pinVersion: 1,
      pinProof: '0'.repeat(64),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Unauthorized verified user pushing song on PIN-locked room',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'parishioner-1', email: 'member@example.com', email_verified: true },
    payload: { liveSongId: 'anima-christi', liveStanzaIndex: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Revoked director with stale pinVersion pushing stanza',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'former-director', email: 'former@example.com', email_verified: true },
    payload: { liveStanzaIndex: 3 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Shadow field injection on Room update',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'director-1', email: 'director@example.com', email_verified: true },
    payload: { liveStanzaIndex: 1, isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable ownerUid mutation attempt',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'director-1', email: 'director@example.com', email_verified: true },
    payload: { ownerUid: 'attacker' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client-forged timestamp bypassing request.time',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'director-1', email: 'director@example.com', email_verified: true },
    payload: { liveStanzaIndex: 2, updatedAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-atomic PIN removal leaving orphaned secret doc',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'owner-1', email: 'owner@example.com', email_verified: true },
    payload: { hasDirectorPin: false, pinVersion: 2 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Oversized conductor cue / resource poisoning payload',
    operation: 'update',
    path: '/rooms/SUNDAY-MASS',
    auth: { uid: 'director-1', email: 'director@example.com', email_verified: true },
    payload: { liveCueText: 'A'.repeat(500), liveCueId: 'cue-1' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Global rooms collection listing / scraping',
    operation: 'list',
    path: '/rooms',
    auth: { uid: 'parishioner-1', email: 'member@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
