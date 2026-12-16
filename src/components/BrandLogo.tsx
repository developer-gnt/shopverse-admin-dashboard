import React from 'react';

interface BrandLogoProps {
  /** Hide the wordmark and render only the Swift-Parcel icon (e.g. collapsed sidebar). */
  iconOnly?: boolean;
  /** Size preset for the mark and wordmark. */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, { icon: string; text: string }> = {
  sm: { icon: 'h-6 w-8', text: 'text-base' },
  md: { icon: 'h-7 w-9', text: 'text-[17px]' },
  lg: { icon: 'h-8 w-10', text: 'text-xl' },
};

/**
 * DROP-O-SHOP Swift-Parcel brand mark and wordmark, styled with the dark emerald & lime UI palette.
 */
export function BrandLogo({ iconOnly = false, size = 'md', className = '' }: BrandLogoProps) {
  const { icon, text } = SIZE_CLASSES[size];

  return (
    <span className={`inline-flex min-w-0 items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 36 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${icon} shrink-0`}
        aria-hidden="true"
      >
        {/* Speed bars */}
        <rect x="3" y="7.5" width="5" height="2.6" rx="1.3" className="fill-text-primary" />
        <rect x="0.5" y="12.7" width="7.5" height="2.6" rx="1.3" className="fill-primary" />
        <rect x="3" y="17.9" width="5" height="2.6" rx="1.3" className="fill-text-primary" />

        {/* Delivery parcel body */}
        <rect x="10" y="3" width="24" height="22" rx="5.5" className="fill-text-primary" />

        {/* Downward drop arrow cut-out */}
        <path
          d="M22 19.2L16.8 14C16.5 13.7 16.7 13.2 17.1 13.2H20V9C20 8.6 20.3 8.3 20.7 8.3H23.3C23.7 8.3 24 8.6 24 9V13.2H26.9C27.3 13.2 27.5 13.7 27.2 14L22 19.2Z"
          fill="var(--color-bg-sidebar, #0C1915)"
        />
      </svg>

      {!iconOnly && (
        <span
          className={`truncate font-bold tracking-tight whitespace-nowrap ${text}`}
          aria-label="DROP-O-SHOP"
        >
          <span className="text-text-primary">DROP-</span>
          <span className="text-primary">O</span>
          <span className="text-text-primary">-SHOP</span>
        </span>
      )}
    </span>
  );
}
