import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LogIn, LogOut, Wrench } from 'lucide-react';
import { useAuth } from '../../context/authContext';
import { SeoHead } from '../seo/SeoHead';

export function MaintenanceScreen() {
  const { user, role, signOutUser } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutUser();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F8FAFC] px-4 py-8 text-[#172033]">
      <SeoHead
        title="Scheduled System Maintenance"
        description="Scheduled system maintenance is currently underway."
        noIndex
      />

      <main
        role="status"
        aria-live="polite"
        className="w-full max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center shadow-sm sm:p-7"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
          <Wrench className="h-5 w-5" aria-hidden="true" />
        </div>

        <h1 className="font-display mt-4 text-lg font-bold text-[#102A43]">
          Scheduled System Maintenance
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#475569]">
          Scheduled system maintenance is currently underway. Public and student access will resume shortly.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-3 border-t border-[#E2E8F0] pt-4 text-xs">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 font-medium text-[#2563EB] hover:underline"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign In</span>
          </Link>

          {user && role !== 'TEACHER_ADMIN' ? (
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 font-medium text-[#64748B] hover:text-[#102A43] hover:underline disabled:opacity-50 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
            </button>
          ) : null}
        </div>
      </main>
    </div>
  );
}
