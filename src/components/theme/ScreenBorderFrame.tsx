import { useTheme } from '../../context/themeContext';

/**
 * Full-viewport screen-hugging animated border frame.
 * Uses GPU-composited perimeter glints without full-screen opacity blink
 * or heavy mask/drop-shadow repaints.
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
      <div className="webdev-screen-border-edge webdev-screen-border-edge-top">
        <div className="webdev-screen-border-glint-x" />
      </div>
      <div className="webdev-screen-border-edge webdev-screen-border-edge-right">
        <div className="webdev-screen-border-glint-y" />
      </div>
      <div className="webdev-screen-border-edge webdev-screen-border-edge-bottom">
        <div className="webdev-screen-border-glint-x" />
      </div>
      <div className="webdev-screen-border-edge webdev-screen-border-edge-left">
        <div className="webdev-screen-border-glint-y" />
      </div>
    </div>
  );
}
