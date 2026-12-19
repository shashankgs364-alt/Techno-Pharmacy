import React, { useEffect, useState } from 'react';
import { Pill } from 'lucide-react';

interface ProductImageProps {
  src?: string;
  alt: string;
  category?: string;
  className?: string;
  aspectClass?: string;
}

export const ProductImage: React.FC<ProductImageProps> = ({
  src,
  alt,
  category,
  className = '',
  aspectClass = 'aspect-[4/3]',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cleanSrc = typeof src === 'string' ? src.trim() : '';
  const showPlaceholder = cleanSrc === '' || failed;

  return (
    <div
      className={`relative overflow-hidden bg-emerald-50/60 border border-slate-100 flex items-center justify-center ${aspectClass} ${className}`}
    >
      {showPlaceholder ? (
        <div className="flex flex-col items-center justify-center text-center px-3 py-4 select-none">
          <div className="w-12 h-12 rounded-2xl bg-white border border-emerald-100 shadow-xs flex items-center justify-center text-emerald-600 mb-2">
            <Pill className="w-6 h-6" />
          </div>
          <span className="text-xs font-semibold text-emerald-900/80">
            Photo coming soon
          </span>
          {category && (
            <span className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
              {category}
            </span>
          )}
        </div>
      ) : (
        <img
          key={cleanSrc}
          src={cleanSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      )}
    </div>
  );
};
