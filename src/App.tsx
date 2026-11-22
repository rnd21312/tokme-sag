/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { useIsMobileOnly } from './hooks/useIsMobileOnly';
import { DesktopBlocker } from './components/DesktopBlocker';
import { AuthScreen } from './components/AuthScreen';
import { MobileShell } from './components/MobileShell';

const AppGate: React.FC = () => {
  const isMobile = useIsMobileOnly();
  const { user, loading } = useAuth();
  const isPreviewShell =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('__preview_shell') === '1';

  // Strictly block desktop/laptop viewports before mounting any main UI
  if (!isMobile) {
    return <DesktopBlocker />;
  }

  if (isPreviewShell) {
    return <MobileShell />;
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-[#F6F8FA] text-[#5B6475] flex flex-col items-center justify-center gap-3 text-xs">
        <div className="w-10 h-10 rounded-[14px] bg-[#0E1116] flex items-center justify-center">
          <div className="w-4 h-4 rounded-full border-2 border-[#06B6D4] border-t-transparent animate-spin" />
        </div>
        <span>در حال بررسی وضعیت حساب...</span>
      </main>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  return <MobileShell />;
};

export default function App() {
  return (
    <AuthProvider>
      <AppGate />
    </AuthProvider>
  );
}
