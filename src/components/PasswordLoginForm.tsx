import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';

const field = 'min-h-11 w-full rounded-xl border bg-white px-3 text-sm';

export function PasswordLoginForm() {
  const { signInWithPassword, signingIn } = useAuth();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const registering = mode === 'sign-up';
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void signInWithPassword({ mode, name: String(data.get('name') ?? '').trim(),
      email: String(data.get('email') ?? '').trim(), password: String(data.get('password') ?? '') });
  };

  return (
    <form className="card-surface max-w-md w-full self-center rounded-[22px] p-4 space-y-3" onSubmit={submit}>
      <h2 className="text-sm font-bold">{registering ? 'حساب جدید' : 'ورود با ایمیل و رمز'}</h2>
      {registering && <label className="block text-sm">نام
        <input className={field} name="name" autoComplete="name" maxLength={80} required />
      </label>}
      <label className="block text-sm">ایمیل
        <input className={field} type="email" name="email" dir="ltr" autoComplete="email" required />
      </label>
      <label className="block text-sm">رمز عبور
        <input className={field} type="password" name="password" dir="ltr"
          autoComplete={registering ? 'new-password' : 'current-password'} minLength={12} maxLength={128} required />
      </label>
      {registering && <p className="text-xs text-slate-700">رمز حداقل ۱۲ نویسه باشد. بازیابی رمز از طریق ایمیل فعلاً در دسترس نیست.</p>}
      <button className="btn-dark min-h-11 w-full rounded-xl text-sm disabled:opacity-60" disabled={signingIn} type="submit">
        {registering ? 'ثبت‌نام' : 'ورود با ایمیل'}
      </button>
      <button className="min-h-11 text-xs text-[#0E6575]" type="button" disabled={signingIn}
        onClick={() => setMode(registering ? 'sign-in' : 'sign-up')}>
        {registering ? 'قبلاً حساب ساخته‌ام' : 'ساخت حساب'}
      </button>
    </form>
  );
}
