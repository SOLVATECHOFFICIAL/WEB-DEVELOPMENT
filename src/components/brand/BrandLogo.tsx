import { Link } from 'react-router-dom';
import { PROGRAMME_BRAND } from '../../constants/programme';

interface BrandLogoProps {
  to?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  inverted?: boolean;
  showWordmark?: boolean;
}

const SIZE_CLASSES = {
  sm: 'h-8 w-8 rounded-lg',
  md: 'h-9 w-9 rounded-lg',
  lg: 'h-11 w-11 rounded-xl',
  xl: 'h-14 w-14 rounded-xl',
};

export function BrandLogo({
  to = '/',
  size = 'md',
  inverted = false,
  showWordmark = true,
}: BrandLogoProps) {
  const content = (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      <img
        src={PROGRAMME_BRAND.logoSrc}
        alt={PROGRAMME_BRAND.logoAlt}
        width={56}
        height={56}
        decoding="async"
        referrerPolicy="no-referrer"
        className={`${SIZE_CLASSES[size]} object-cover shrink-0 bg-[#102A43]`}
      />
      {showWordmark ? (
        <span
          className={`font-display text-lg font-bold tracking-tight ${
            inverted ? 'text-white' : 'text-[#102A43]'
          }`}
        >
          {PROGRAMME_BRAND.name}
        </span>
      ) : null}
    </span>
  );

  if (!to) {
    return content;
  }

  return (
    <Link
      to={to}
      className="inline-flex items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
    >
      {content}
    </Link>
  );
}
