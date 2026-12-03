import { useEffect, useState } from 'react';
import { User as UserIcon } from 'lucide-react';
import { resolveSafeImageSrc } from '../assets/images';

interface SafeImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackTitle?: string;
  fallbackGradient?: string;
  variant?: 'product' | 'hero' | 'avatar' | 'thumb';
  loading?: 'lazy' | 'eager';
}

function PastelSlimeMark({ compact = false }: { compact?: boolean }) {
  return (
    <svg
      viewBox="0 0 80 56"
      fill="none"
      aria-hidden="true"
      className={compact ? 'h-5 w-7' : 'h-10 w-14'}
    >
      <path
        d="M16 44H64C71.2 44 76 38.6 76 32.2C76 26.2 71.4 21.3 65.4 20.6C63.1 13.7 56.8 8.8 49.3 8.8C41.2 8.8 34.4 14.4 32.8 22C31.4 21.4 29.8 21 28 21C21.6 21 16.5 26 16.5 32.2C16.5 32.6 16.5 33 16.6 33.4C11.4 34.1 8 38.1 8 42.6C8 43.4 11.4 44 16 44Z"
        fill="#FFF9EB"
        stroke="#765B48"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="36" cy="30" r="2" fill="#765B48" />
      <circle cx="48" cy="30" r="2" fill="#765B48" />
      <path
        d="M40 34C41.2 35.4 43.2 35.4 44.4 34"
        stroke="#765B48"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <ellipse cx="30.5" cy="33" rx="2.6" ry="1.4" fill="#F3D1DC" />
      <ellipse cx="53.5" cy="33" rx="2.6" ry="1.4" fill="#F3D1DC" />
    </svg>
  );
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackTitle,
  fallbackGradient = 'from-[#F7E6A1] via-[#FFF9EB] to-[#F3D1DC]',
  variant = 'product',
  loading = 'lazy',
}: SafeImageProps) {
  const resolvedSrc = resolveSafeImageSrc(src);
  const [hasError, setHasError] = useState(!resolvedSrc);

  useEffect(() => {
    setHasError(!resolvedSrc);
  }, [resolvedSrc]);

  if (hasError || !resolvedSrc) {
    if (variant === 'avatar') {
      return (
        <div
          aria-label={alt}
          className={`flex items-center justify-center bg-[#F7E6A1]/85 text-[#553F30] ${className}`}
        >
          <UserIcon className="h-[55%] w-[55%]" />
        </div>
      );
    }

    if (variant === 'thumb') {
      return (
        <div
          role="img"
          aria-label={alt}
          className={`flex items-center justify-center bg-gradient-to-br ${fallbackGradient} text-[#765B48] ${className}`}
        >
          <PastelSlimeMark compact />
        </div>
      );
    }

    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br ${fallbackGradient} p-4 text-center text-[#553F30] ${className}`}
      >
        <PastelSlimeMark />
        <span className="text-sm sm:text-base font-bold leading-snug tracking-[-0.015em] break-keep">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      loading={loading}
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
}
