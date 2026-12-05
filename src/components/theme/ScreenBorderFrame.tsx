import { useTheme } from '../../context/themeContext';

/**
 * Full-viewport screen-hugging animated border frame.
 * Cycles sharply through blue, green, red, and white every second with
 * a crisp moving luminous transparency sweep along the perimeter.
 */
export function ScreenBorderFrame() {
  const { borderEnabled } = useTheme();

  if (!borderEnabled) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="webdev-screen-border-frame pointer-events-none fixed inset-0 z-[99999]"
    >
      <div className="webdev-screen-border-ring" />
      <div className="webdev-screen-border-sweep" />
    </div>
  );
}
