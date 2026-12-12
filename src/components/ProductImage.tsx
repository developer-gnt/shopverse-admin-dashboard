import { Package } from 'lucide-react';
import { useState } from 'react';
import { resolveMediaUrl } from '../lib/api';

interface ProductImageProps {
  src?: string;
  alt: string;
  className?: string;
}

export function ProductImage({ src, alt, className = 'h-10 w-10 rounded-lg' }: ProductImageProps) {
  const [failed, setFailed] = useState(false);
  const resolvedSrc = resolveMediaUrl(src);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`${className} flex shrink-0 items-center justify-center border border-border-subtle bg-bg-card-secondary text-text-muted`}
        title={alt}
      >
        <Package className="h-4 w-4" />
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} shrink-0 border border-border-subtle bg-bg-card-secondary object-cover`}
    />
  );
}
