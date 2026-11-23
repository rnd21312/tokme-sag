let client: Promise<ReturnType<typeof import('better-auth/client')['createAuthClient']>> | undefined;
export function loadPasswordClient() {
  return client ??= import('better-auth/client').then(({ createAuthClient }) => createAuthClient());
}

let usingPasswordSession = false;
export const hasPasswordSession = () => usingPasswordSession;
export function setPasswordSession(active: boolean) {
  usingPasswordSession = active;
}
