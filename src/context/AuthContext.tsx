import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  type AuthProvider as FirebaseAuthProvider,
  type User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { auth, githubAuthProvider, googleAuthProvider } from '../lib/firebase';
import { loadPasswordClient, setPasswordSession } from '../lib/passwordAuth';

interface PasswordRequest {
  mode: 'sign-in' | 'sign-up';
  name: string;
  email: string;
  password: string;
}

interface AuthContextValue {
  user: { uid: string } | null;
  loading: boolean;
  authError: string | null;
  signingIn: boolean;
  passwordEnabled: boolean;
  signInWithPassword: (request: PasswordRequest) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseLoading, setFirebaseLoading] = useState(true);
  const [passwordUser, setPasswordUser] = useState<{ uid: string } | null>(null);
  const [passwordLoading, setPasswordLoading] = useState(true);
  const [passwordEnabled, setPasswordEnabled] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setFirebaseUser(firebaseUser);
      setFirebaseLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch('/api/auth-options', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) return;
        const options = await response.json() as { password?: boolean };
        if (!options.password || controller.signal.aborted) return;
        setPasswordEnabled(true);
        const client = await loadPasswordClient();
        const { data } = await client.getSession({ fetchOptions: { signal: controller.signal } });
        if (data?.user && !controller.signal.aborted) {
          setPasswordSession(true);
          setPasswordUser({ uid: `password:${data.user.id}` });
        }
      } catch {
        // The existing login providers remain available when password discovery fails.
      } finally {
        if (!controller.signal.aborted) setPasswordLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  const signIn = async (provider: FirebaseAuthProvider, name: string) => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, provider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('پنجره ورود بسته شد. دوباره تلاش کنید.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('مرورگر پنجرهٔ ورود را مسدود کرده است. پنجره‌های بازشو را برای این سایت مجاز کنید.');
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError(`ورود با ${name} هنوز در تنظیمات احراز هویت فعال نشده است.`);
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('دامنهٔ فعلی هنوز برای ورود در Firebase مجاز نشده است.');
      } else if (code === 'auth/account-exists-with-different-credential') {
        setAuthError('برای این ایمیل حسابی با روش ورود دیگری وجود دارد. ابتدا با همان روش وارد شوید.');
      } else {
        setAuthError(`خطا در ورود با ${name}. لطفاً دوباره امتحان کنید.`);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithPassword = async ({ mode, name, email, password }: PasswordRequest) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const client = await loadPasswordClient();
      const result = mode === 'sign-up'
        ? await client.signUp.email({ name, email, password })
        : await client.signIn.email({ email, password });
      if (!result.data?.user) {
        setAuthError(result.error?.status === 429 ? 'تعداد تلاش‌ها زیاد است. کمی بعد دوباره تلاش کن.'
          : mode === 'sign-up' ? 'ثبت‌نام انجام نشد. اطلاعات را بررسی کن یا اگر حساب داری، وارد شو.'
          : 'ایمیل یا رمز درست نیست، یا سرویس ورود در دسترس نیست.');
        return;
      }
      setPasswordSession(true);
      setPasswordUser({ uid: `password:${result.data.user.id}` });
    } catch {
      setAuthError('اتصال به سرویس ورود برقرار نشد. دوباره امتحان کن.');
    } finally {
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    if (passwordUser) {
      const client = await loadPasswordClient();
      const result = await client.signOut();
      if (result.error) throw new Error('خروج از حساب انجام نشد.');
      setPasswordSession(false);
      setPasswordUser(null);
    }
    if (auth.currentUser) await firebaseSignOut(auth);
  };

  return (
    <AuthContext.Provider
      value={{
        user: passwordUser ?? firebaseUser,
        loading: passwordLoading || (!passwordEnabled && firebaseLoading),
        authError, signingIn, signOut, passwordEnabled, signInWithPassword,
        signInWithGoogle: () => signIn(googleAuthProvider, 'گوگل'),
        signInWithGithub: () => signIn(githubAuthProvider, 'GitHub'),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
