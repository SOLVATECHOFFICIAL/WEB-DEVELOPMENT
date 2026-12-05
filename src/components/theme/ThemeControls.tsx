import { Check, Monitor, Moon, Sparkles, Sun } from 'lucide-react';
import { useTheme } from '../../context/themeContext';
import { SectionCard } from '../ui/Card';

/**
 * Single tiny top-bar toggle box beside the navigation bar:
 * - Default: Dark Mode + animated Border Line ON
 * - First tap: White / Light Mode ONLY (border OFF)
 * - Next tap: Dark Mode + animated Border Line ON
 * Full More Settings remain inside Profile / Settings and Notification Preferences.
 */
export function TopBarAppearanceControls({
  compact = false,
}: {
  compact?: boolean;
}) {
  const { resolvedTheme, toggleLightDark } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleLightDark}
      aria-pressed={isDark}
      aria-label={
        isDark
          ? 'Switch to Light Mode'
          : 'Switch to Dark Mode with Border Line'
      }
      title={
        isDark
          ? 'Light Mode'
          : 'Dark Mode + Border Line'
      }
      className={`inline-flex shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
        compact ? 'h-8 w-8' : 'h-8 w-8'
      } ${
        isDark
          ? 'border-[#3B82F6]/60 bg-[#0F172A] text-amber-400 hover:bg-[#1E293B]'
          : 'border-[#E2E8F0] bg-white text-[#102A43] hover:bg-[#F8FAFC]'
      }`}
    >
      {isDark ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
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
              onClick={() => {
                setThemePreference('light');
                setBorderEnabled(false);
              }}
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
                    White surface only
                  </span>
                </span>
              </span>
              {themePreference === 'light' && !borderEnabled ? (
                <Check className="h-4 w-4 text-[#2563EB] shrink-0" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                setThemePreference('dark');
                setBorderEnabled(true);
              }}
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
                    Dark + border line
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
