import { useContext, useEffect, useId, useState } from 'react';
import { PROGRAMME_BRAND } from '../../constants/programme';
import { AuthContext } from '../../context/authContext';
import { Card } from './Card';

export type LoaderSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASS: Record<LoaderSize, string> = {
  xs: 'webdev-cube-xs',
  sm: 'webdev-cube-sm',
  md: 'webdev-cube-md',
  lg: 'webdev-cube-lg',
  xl: 'webdev-cube-xl',
};

const HEX_BAR_WIDTH: Record<LoaderSize, number> = {
  xs: 0,
  sm: 40,
  md: 46,
  lg: 52,
  xl: 58,
};

const HEX_BAR_HEIGHT: Record<LoaderSize, number> = {
  xs: 0,
  sm: 12,
  md: 14,
  lg: 16,
  xl: 17,
};

const CUBE_FACES: Array<{
  faceClass: string;
  diagonalPath: string;
}> = [
  { faceClass: 'webdev-cube-front', diagonalPath: 'M 0 0 L 100 100' },
  { faceClass: 'webdev-cube-back', diagonalPath: 'M 0 0 L 100 100' },
  { faceClass: 'webdev-cube-right', diagonalPath: 'M 100 0 L 0 100' },
  { faceClass: 'webdev-cube-left', diagonalPath: 'M 100 0 L 0 100' },
  { faceClass: 'webdev-cube-top', diagonalPath: 'M 100 0 L 0 100' },
  { faceClass: 'webdev-cube-bottom', diagonalPath: 'M 100 0 L 0 100' },
];

function LogoFillPlane({
  tone,
  compact,
  percent,
}: {
  tone: 'brand' | 'white';
  compact: boolean;
  percent: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const coverHeight = 100 - clamped;

  return (
    <span className="relative block h-full w-full overflow-hidden rounded-[1px]">
      {!compact ? (
        <>
          <img
            src={PROGRAMME_BRAND.logoSrc}
            alt=""
            width={28}
            height={28}
            decoding="async"
            referrerPolicy="no-referrer"
            className="block h-full w-full object-cover"
          />
          {coverHeight > 0 ? (
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <rect
                x="0"
                y="0"
                width="100"
                height={coverHeight}
                fill={tone === 'white' ? '#1E3A8A' : '#0F172A'}
                fillOpacity="0.72"
              />
              {coverHeight < 98 ? (
                <line
                  x1="0"
                  y1={coverHeight}
                  x2="100"
                  y2={coverHeight}
                  stroke={tone === 'white' ? '#FFFFFF' : '#60A5FA'}
                  strokeWidth="6"
                />
              ) : null}
            </svg>
          ) : null}
        </>
      ) : (
        <span
          className={`webdev-fill-tide absolute inset-0 block ${
            tone === 'white' ? 'bg-white/85' : 'bg-[#2563EB]/85'
          }`}
        />
      )}
    </span>
  );
}

function HexPercentBar({
  size,
  tone,
  percent,
}: {
  size: LoaderSize;
  tone: 'brand' | 'white';
  percent: number;
}) {
  const uniqueId = useId().replace(/:/g, '');
  const hexClipId = `hex-clip-${uniqueId}`;
  const barClipId = `hex-bar-${uniqueId}`;
  const gradId = `hex-grad-${uniqueId}`;
  const width = HEX_BAR_WIDTH[size];
  const height = HEX_BAR_HEIGHT[size];

  if (width === 0) return null;

  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const fillWidth = (clamped / 100) * 73;
  const trackFill = tone === 'white' ? 'rgba(255,255,255,0.16)' : '#EFF6FF';
  const strokeColor = tone === 'white' ? 'rgba(255,255,255,0.9)' : '#2563EB';
  const baseTextColor = tone === 'white' ? '#FFFFFF' : '#102A43';
  const fillTextColor = tone === 'white' ? '#102A43' : '#FFFFFF';
  const gradStart = tone === 'white' ? '#DBEAFE' : '#102A43';
  const gradEnd = tone === 'white' ? '#FFFFFF' : '#2563EB';

  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 76 22"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={hexClipId}>
          <polygon points="7,1.5 69,1.5 74.5,11 69,20.5 7,20.5 1.5,11" />
        </clipPath>
        <clipPath id={barClipId}>
          <rect x="1.5" y="1.5" width={fillWidth} height="19" />
        </clipPath>
        <linearGradient
          id={gradId}
          x1="1.5"
          y1="11"
          x2="74.5"
          y2="11"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor={gradStart} />
          <stop offset="100%" stopColor={gradEnd} />
        </linearGradient>
      </defs>

      <polygon
        points="7,1.5 69,1.5 74.5,11 69,20.5 7,20.5 1.5,11"
        fill={trackFill}
      />

      <text
        x="38"
        y="14.4"
        textAnchor="middle"
        fill={baseTextColor}
        fontSize="9.5"
        fontWeight="700"
        fontFamily="JetBrains Mono, ui-monospace, monospace"
      >
        {clamped}%
      </text>

      <g clipPath={`url(#${hexClipId})`}>
        <rect
          x="1.5"
          y="1.5"
          width={fillWidth}
          height="19"
          fill={`url(#${gradId})`}
        />
        <g clipPath={`url(#${barClipId})`}>
          <text
            x="38"
            y="14.4"
            textAnchor="middle"
            fill={fillTextColor}
            fontSize="9.5"
            fontWeight="700"
            fontFamily="JetBrains Mono, ui-monospace, monospace"
          >
            {clamped}%
          </text>
        </g>
      </g>

      <polygon
        points="7,1.5 69,1.5 74.5,11 69,20.5 7,20.5 1.5,11"
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WebdevMarkLoader({
  size = 'md',
  tone = 'brand',
  progress,
  className = '',
}: {
  size?: LoaderSize;
  tone?: 'brand' | 'white';
  progress?: number;
  className?: string;
}) {
  const compact = size === 'xs';
  const showHexBar = !compact;
  const hasControlledProgress = typeof progress === 'number';
  const [autoPercent, setAutoPercent] = useState(0);

  useEffect(() => {
    if (!showHexBar || hasControlledProgress) return undefined;

    let rafId = 0;
    let current = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      current += 78 * dt;
      if (current > 100) {
        current = 0;
      }
      setAutoPercent(Math.round(current));
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [showHexBar, hasControlledProgress]);

  const activePercent = hasControlledProgress
    ? Math.max(0, Math.min(100, Math.round(progress)))
    : autoPercent;

  const borderClass =
    tone === 'white'
      ? 'border border-white/95 shadow-[0_0_6px_rgba(255,255,255,0.45)]'
      : 'border border-[#3B82F6] shadow-[0_0_6px_rgba(37,99,235,0.28)]';

  const strutColor = tone === 'white' ? 'rgba(255,255,255,0.8)' : '#93C5FD';

  return (
    <span
      className={`inline-flex flex-col items-center gap-2 shrink-0 ${className}`}
      aria-hidden="true"
    >
      <span className={`webdev-cube-scene ${SIZE_CLASS[size]} shrink-0`}>
        <span className="webdev-cube-axis">
          <span className="webdev-cube-body">
            {CUBE_FACES.map(({ faceClass, diagonalPath }) => (
              <span
                key={faceClass}
                className={`webdev-cube-face ${faceClass} ${borderClass}`}
              >
                <span className="relative block h-full w-full">
                  <LogoFillPlane
                    tone={tone}
                    compact={compact}
                    percent={activePercent}
                  />
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  >
                    <path
                      d={diagonalPath}
                      stroke={strutColor}
                      strokeOpacity={compact ? 0.75 : 0.65}
                      strokeWidth={compact ? 6 : 4.5}
                      fill="none"
                    />
                  </svg>
                </span>
              </span>
            ))}

            {!compact ? (
              <>
                <span className="webdev-cube-core-a border border-[#60A5FA]/70 bg-[#102A43]/35">
                  <LogoFillPlane
                    tone={tone}
                    compact={false}
                    percent={activePercent}
                  />
                </span>
                <span className="webdev-cube-core-b border border-[#60A5FA]/70 bg-[#102A43]/35">
                  <LogoFillPlane
                    tone={tone}
                    compact={false}
                    percent={activePercent}
                  />
                </span>
              </>
            ) : null}
          </span>
        </span>
      </span>

      {showHexBar ? (
        <HexPercentBar size={size} tone={tone} percent={activePercent} />
      ) : null}
    </span>
  );
}

export function LoadingSpinner({
  size = 'md',
  tone = 'brand',
  progress,
  className = '',
}: {
  size?: LoaderSize;
  tone?: 'brand' | 'white';
  progress?: number;
  className?: string;
}) {
  return (
    <WebdevMarkLoader
      size={size}
      tone={tone}
      progress={progress}
      className={className}
    />
  );
}

export function LoadingState({
  title = 'Loading',
  description = 'Please wait a moment...',
  progress,
}: {
  title?: string;
  description?: string;
  progress?: number;
}) {
  return (
    <Card padding="lg" className="text-center">
      <div
        className="mx-auto flex max-w-sm flex-col items-center py-2"
        role="status"
        aria-live="polite"
      >
        <WebdevMarkLoader size="lg" progress={progress} />
        <p className="font-display mt-3.5 text-sm font-semibold text-[#172033]">
          {title}
        </p>
        {description ? (
          <p className="mt-1 text-xs text-[#64748B]">{description}</p>
        ) : null}
      </div>
    </Card>
  );
}

export function AppLoadingScreen({
  message = 'Loading WEBDEV...',
  progress,
}: {
  message?: string;
  progress?: number;
}) {
  const authCtx = useContext(AuthContext);
  const resolvedProgress =
    typeof progress === 'number' ? progress : authCtx?.loadingProgress;

  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="animate-webdev-modal flex flex-col items-center rounded-2xl border border-[#E2E8F0] bg-white px-9 py-7 shadow-sm">
        <div className="py-1">
          <WebdevMarkLoader size="xl" progress={resolvedProgress} />
        </div>
        <p className="font-display mt-3.5 text-lg font-bold tracking-tight text-[#102A43]">
          {PROGRAMME_BRAND.name}
        </p>
        <p className="mt-1 text-xs text-[#64748B]">{message}</p>
      </div>
    </div>
  );
}
