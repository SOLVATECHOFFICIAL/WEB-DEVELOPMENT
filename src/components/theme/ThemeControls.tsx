import { Check, Monitor, Moon, Sparkles, Sun } from 'lucide-react';
import { useTheme } from '../../context/themeContext';
import { SectionCard } from '../ui/Card';

/**
 * Ultra-compact top-bar switches for the animated Screen Border Line (On / Off)
 * and Night / Dark Mode (Light / Dark) side-by-side.
 * Full More Settings (Light / Dark / Border Mode / System) remain inside
 * Profile / Settings and Notification Preferences.
 */
export function TopBarAppearanceControls({
  compact = false,
}: {
  compact?: boolean;
}) {
  const {
    resolvedTheme,
    borderEnabled,
    setThemePreference,
    setBorderEnabled,
  } = useTheme();

  const isDark = resolvedTheme === 'dark';

  return (
    <div className="flex items-center gap-1 shrink-0">
      <div
        role="group"
        aria-label="Screen border line"
        className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5"
      >
        <span
          className={`hidden items-center gap-0.5 px-1 text-[10px] font-semibold text-[#475569] ${
            compact ? 'xl:inline-flex' : 'sm:inline-flex'
          }`}
        >
          <Sparkles className="h-2.5 w-2.5 text-[#2563EB]" aria-hidden="true" />
          <span>Border</span>
        </span>
        <button
          type="button"
          onClick={() => setBorderEnabled(true)}
          aria-pressed={borderEnabled}
          title="Turn border line ON"
          className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded px-1.5 text-[10px] font-bold leading-none transition-colors cursor-pointer ${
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
          className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded px-1.5 text-[10px] font-bold leading-none transition-colors cursor-pointer ${
            !borderEnabled
              ? 'bg-[#102A43] text-white shadow-xs'
              : 'text-[#64748B] hover:text-[#172033]'
          }`}
        >
          Off
        </button>
      </div>

      <div
        role="group"
        aria-label="Night and light mode"
        className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5"
      >
        <button
          type="button"
          onClick={() => setThemePreference('light')}
          aria-pressed={!isDark}
          aria-label="Light mode"
          title="Light Mode (Night mode off)"
          className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded px-1.5 transition-colors cursor-pointer ${
            !isDark
              ? 'bg-white text-amber-500 shadow-xs'
              : 'text-[#64748B] hover:text-[#172033]'
          }`}
        >
          <Sun className="h-3 w-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setThemePreference('dark')}
          aria-pressed={isDark}
          aria-label="Night dark mode"
          title="Night / Dark Mode"
          className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded px-1.5 transition-colors cursor-pointer ${
            isDark
              ? 'bg-[#2563EB] text-white shadow-xs'
              : 'text-[#64748B] hover:text-[#172033]'
          }`}
        >
          <Moon className="h-3 w-3" aria-hidden="true" />
        </button>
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
