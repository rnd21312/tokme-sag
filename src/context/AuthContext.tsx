import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  type AuthProvider as FirebaseAuthProvider,
  type User,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { auth, githubAuthProvider, googleAuthProvider } from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signOut: () => Promise<void>;
  getToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setLoading(false);
    });
    return () => unsub();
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

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  const getToken = async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  };

  return (
    <AuthContext.Provider
      value={{
        user, loading, authError, signingIn, signOut, getToken,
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
