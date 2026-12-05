import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Monitor,
  Moon,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useTheme } from '../../context/themeContext';
import { SectionCard } from '../ui/Card';

/**
 * Compact top-bar controls for Border Line (On / Off two-button switch),
 * quick Light/Dark toggle, and More Settings (Light / Dark / Border / System).
 */
export function TopBarAppearanceControls({
  compact = false,
}: {
  compact?: boolean;
}) {
  const {
    themePreference,
    resolvedTheme,
    borderEnabled,
    isBorderModeActive,
    setThemePreference,
    toggleLightDark,
    setBorderEnabled,
    activateBorderMode,
  } = useTheme();

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  return (
    <div className="flex items-center gap-1.5 shrink-0">
      {/* Explicit Two-Button Border Line Control (On / Off) */}
      <div
        role="group"
        aria-label="Screen border line"
        className="inline-flex h-9 items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5"
      >
        <span
          className={`hidden items-center gap-1 px-1.5 text-[11px] font-semibold text-[#475569] ${
            compact ? 'xl:inline-flex' : 'sm:inline-flex'
          }`}
        >
          <Sparkles className="h-3 w-3 text-[#2563EB]" aria-hidden="true" />
          <span>Border</span>
        </span>
        <button
          type="button"
          onClick={() => setBorderEnabled(true)}
          aria-pressed={borderEnabled}
          title="Turn border line ON"
          className={`inline-flex h-7 min-w-[30px] items-center justify-center rounded-md px-2 text-[11px] font-bold transition-all cursor-pointer ${
            borderEnabled
              ? 'bg-[#2563EB] text-white shadow-xs'
              : 'text-[#64748B] hover:text-[#172033]'
          }`}
        >
          On
        </button>
        <button
          type="button"
          onClick={() => setBorderEnabled(false)}
          aria-pressed={!borderEnabled}
          title="Turn border line OFF"
          className={`inline-flex h-7 min-w-[30px] items-center justify-center rounded-md px-2 text-[11px] font-bold transition-all cursor-pointer ${
            !borderEnabled
              ? 'bg-[#102A43] text-white shadow-xs'
              : 'text-[#64748B] hover:text-[#172033]'
          }`}
        >
          Off
        </button>
      </div>

      {/* Quick Light / Dark Button */}
      <button
        type="button"
        onClick={toggleLightDark}
        aria-label={
          resolvedTheme === 'dark'
            ? 'Switch to Light Mode'
            : 'Switch to Dark Mode'
        }
        title={
          resolvedTheme === 'dark'
            ? 'Switch to Light Mode'
            : 'Switch to Dark Mode'
        }
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#172033] transition-colors hover:bg-[#F8FAFC] cursor-pointer"
      >
        {resolvedTheme === 'dark' ? (
          <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
        ) : (
          <Moon className="h-4 w-4 text-[#102A43]" aria-hidden="true" />
        )}
      </button>

      {/* More Appearance Settings (Light / Dark / Border Mode / System) */}
      <div ref={menuRef} className="relative">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label="More display settings"
          title="More display settings (Light, Dark, Border, System)"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] transition-colors hover:bg-[#F8FAFC] hover:text-[#172033] cursor-pointer"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>

        {menuOpen ? (
          <div
            role="menu"
            className="animate-webdev-menu absolute right-0 mt-2 w-56 max-w-[calc(100vw-1rem)] rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-xl z-50"
          >
            <div className="border-b border-[#E2E8F0] px-2.5 py-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Display Mode
              </p>
            </div>
            <div className="py-1 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setThemePreference('light');
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-[#172033] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span>Light Mode</span>
                </span>
                {themePreference === 'light' && !borderEnabled ? (
                  <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                ) : null}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setThemePreference('dark');
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-[#172033] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Moon className="h-3.5 w-3.5 text-[#3B82F6]" />
                  <span>Dark Mode</span>
                </span>
                {themePreference === 'dark' ? (
                  <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                ) : null}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  activateBorderMode();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-[#172033] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-[#2563EB]" />
                  <span>Border Mode (Light)</span>
                </span>
                {isBorderModeActive ? (
                  <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                ) : null}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setThemePreference('system');
                  setMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium text-[#172033] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Monitor className="h-3.5 w-3.5 text-[#64748B]" />
                  <span>System (Follow Phone)</span>
                </span>
                {themePreference === 'system' ? (
                  <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                ) : null}
              </button>
            </div>

            <div className="border-t border-[#E2E8F0] px-2.5 pt-2 pb-1">
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Border Line
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setBorderEnabled(true)}
                  className={`min-h-[34px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    borderEnabled
                      ? 'border-[#2563EB] bg-[#2563EB] text-white'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#172033]'
                  }`}
                >
                  Border On
                </button>
                <button
                  type="button"
                  onClick={() => setBorderEnabled(false)}
                  className={`min-h-[34px] rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    !borderEnabled
                      ? 'border-[#102A43] bg-[#102A43] text-white'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#172033]'
                  }`}
                >
                  Border Off
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Full appearance & display section card placed in More Settings
 * (Student Profile & Teacher Settings).
 */
export function AppearanceSettingsCard() {
  const {
    themePreference,
    resolvedTheme,
    borderEnabled,
    isBorderModeActive,
    setThemePreference,
    setBorderEnabled,
    activateBorderMode,
  } = useTheme();

  return (
    <SectionCard
      title="More Settings · Appearance & Border Mode"
      description="Switch between Light Mode, Dark Mode, Border Mode, or follow your phone's System theme. You can also turn the animated screen border line On or Off."
    >
      <div className="space-y-5">
        <div>
          <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#64748B]">
            Theme Mode
          </p>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setThemePreference('light')}
              className={`flex min-h-[52px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                themePreference === 'light' && !borderEnabled
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                  : 'border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Sun className="h-4 w-4 text-amber-500 shrink-0" />
                <span>
                  <span className="block text-xs font-bold">Light Mode</span>
                  <span className="block text-[11px] text-[#64748B]">
                    Bright clean surface
                  </span>
                </span>
              </span>
              {themePreference === 'light' && !borderEnabled ? (
                <Check className="h-4 w-4 text-[#2563EB] shrink-0" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setThemePreference('dark')}
              className={`flex min-h-[52px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                themePreference === 'dark'
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                  : 'border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Moon className="h-4 w-4 text-[#2563EB] shrink-0" />
                <span>
                  <span className="block text-xs font-bold">Dark Mode</span>
                  <span className="block text-[11px] text-[#64748B]">
                    White text on dark
                  </span>
                </span>
              </span>
              {themePreference === 'dark' ? (
                <Check className="h-4 w-4 text-[#2563EB] shrink-0" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={activateBorderMode}
              className={`flex min-h-[52px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                isBorderModeActive
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                  : 'border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-[#2563EB] shrink-0" />
                <span>
                  <span className="block text-xs font-bold">Border Mode</span>
                  <span className="block text-[11px] text-[#64748B]">
                    Light + live glowing edge
                  </span>
                </span>
              </span>
              {isBorderModeActive ? (
                <Check className="h-4 w-4 text-[#2563EB] shrink-0" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setThemePreference('system')}
              className={`flex min-h-[52px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                themePreference === 'system'
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#102A43]'
                  : 'border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Monitor className="h-4 w-4 text-[#64748B] shrink-0" />
                <span>
                  <span className="block text-xs font-bold">System</span>
                  <span className="block text-[11px] text-[#64748B]">
                    Follows phone ({resolvedTheme})
                  </span>
                </span>
              </span>
              {themePreference === 'system' ? (
                <Check className="h-4 w-4 text-[#2563EB] shrink-0" />
              ) : null}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-[#172033]">
              Animated Screen Border Line
            </p>
            <p className="text-xs text-[#64748B]">
              Sharp glowing screen-edge border cycling blue, green, red, and white every second. On by default.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBorderEnabled(true)}
              aria-pressed={borderEnabled}
              className={`min-h-[40px] rounded-lg border px-4 text-xs font-bold transition-colors cursor-pointer ${
                borderEnabled
                  ? 'border-[#2563EB] bg-[#2563EB] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC]'
              }`}
            >
              Border On
            </button>
            <button
              type="button"
              onClick={() => setBorderEnabled(false)}
              aria-pressed={!borderEnabled}
              className={`min-h-[40px] rounded-lg border px-4 text-xs font-bold transition-colors cursor-pointer ${
                !borderEnabled
                  ? 'border-[#102A43] bg-[#102A43] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#172033] hover:bg-[#F8FAFC]'
              }`}
            >
              Border Off
            </button>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}
