import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  ThemeContext,
  type ResolvedTheme,
  type ThemeContextValue,
  type ThemePreference,
} from './themeContext';

const THEME_STORAGE_KEY = 'webdev_theme_mode_v2';
const BORDER_STORAGE_KEY = 'webdev_border_mode_v2';

function readStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'dark';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'dark';
}

function readStoredBorderEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(BORDER_STORAGE_KEY);
    if (raw === 'off') return false;
  } catch {
    // Ignore storage errors
  }
  return true;
}

function readSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(
    () => readStoredThemePreference()
  );
  const [systemDark, setSystemDark] = useState<boolean>(() => readSystemDark());
  const [borderEnabled, setBorderEnabledState] = useState<boolean>(() =>
    readStoredBorderEnabled()
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches);
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  const resolvedTheme: ResolvedTheme =
    themePreference === 'dark' || (themePreference === 'system' && systemDark)
      ? 'dark'
      : 'light';

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
      root.dataset.theme = 'dark';
    } else {
      root.classList.remove('dark');
      root.dataset.theme = 'light';
    }
    root.dataset.border = borderEnabled ? 'on' : 'off';

    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute(
        'content',
        resolvedTheme === 'dark' ? '#0B1120' : '#2563EB'
      );
    }
  }, [resolvedTheme, borderEnabled]);

  const setThemePreference = useCallback((mode: ThemePreference) => {
    setThemePreferenceState(mode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setBorderEnabled = useCallback((enabled: boolean) => {
    setBorderEnabledState(enabled);
    try {
      window.localStorage.setItem(BORDER_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleLightDark = useCallback(() => {
    if (resolvedTheme === 'dark') {
      // White/Light mode comes alone without the border line
      setThemePreference('light');
      setBorderEnabled(false);
    } else {
      // Dark mode comes with the animated border line on
      setThemePreference('dark');
      setBorderEnabled(true);
    }
  }, [resolvedTheme, setThemePreference, setBorderEnabled]);

  const activateBorderMode = useCallback(() => {
    setThemePreference('light');
    setBorderEnabled(true);
  }, [setThemePreference, setBorderEnabled]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themePreference,
      resolvedTheme,
      borderEnabled,
      isBorderModeActive: borderEnabled && resolvedTheme === 'light',
      setThemePreference,
      toggleLightDark,
      setBorderEnabled,
      activateBorderMode,
    }),
    [
      themePreference,
      resolvedTheme,
      borderEnabled,
      setThemePreference,
      toggleLightDark,
      setBorderEnabled,
      activateBorderMode,
    ]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
