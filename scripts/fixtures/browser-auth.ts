// Resolved only by the isolated acceptance Vite server.
type User = { uid: string; email: string; getIdToken: () => Promise<string> };
type Persona = 'student' | 'merchant';
const storageKey = 'local-acceptance-persona';
const listeners = new Set<(user: User | null) => void>();

function account(persona: Persona): User {
  return { uid: persona, email: `${persona}@example.test`, getIdToken: async () => `fixture-${persona}` };
}

const previous = sessionStorage.getItem(storageKey);
const auth = { currentUser: previous === 'student' || previous === 'merchant' ? account(previous) : null };
export const getAuth = () => auth;
export class GoogleAuthProvider { readonly providerId = 'google.com'; }
export class GithubAuthProvider { readonly providerId = 'github.com'; }
export function onAuthStateChanged(instance: typeof auth, listener: (user: User | null) => void) {
  listeners.add(listener);
  listener(instance.currentUser);
  return () => { listeners.delete(listener); };
}
export async function signInWithPopup(instance: typeof auth, provider: GoogleAuthProvider | GithubAuthProvider) {
  const persona = (window as Window & { acceptancePersona?: Persona }).acceptancePersona;
  if (persona !== 'student' && persona !== 'merchant') throw new Error('Unknown test persona');
  if (provider.providerId !== (persona === 'student' ? 'google.com' : 'github.com')) {
    throw new Error('Unexpected provider for test persona');
  }
  sessionStorage.setItem(storageKey, persona);
  instance.currentUser = account(persona);
  for (const listener of listeners) listener(instance.currentUser);
}
export async function signOut(instance: typeof auth) {
  sessionStorage.removeItem(storageKey);
  instance.currentUser = null;
  for (const listener of listeners) listener(null);
}
