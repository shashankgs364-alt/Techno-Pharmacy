import React from 'react';

interface TechnoLogoProps {
  size?: 'sm' | 'md';
  showText?: boolean;
}

export const TechnoLogo: React.FC<TechnoLogoProps> = ({
  size = 'md',
  showText = true,
}) => {
  const boxClass = size === 'sm' ? 'w-8 h-8 rounded-xl' : 'w-9 h-9 rounded-xl';
  const svgClass = size === 'sm' ? 'w-5 h-5' : 'w-5 h-5';

  return (
    <span className="inline-flex items-center gap-2 shrink-0">
      <span
        className={`${boxClass} bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" className={svgClass}>
          <path
            d="M10.5 4.5C10.5 3.94772 10.9477 3.5 11.5 3.5H12.5C13.0523 3.5 13.5 3.94772 13.5 4.5V10.5H19.5C20.0523 10.5 20.5 10.9477 20.5 11.5V12.5C20.5 13.0523 20.0523 13.5 19.5 13.5H13.5V19.5C13.5 20.0523 13.0523 20.5 12.5 20.5H11.5C10.9477 20.5 10.5 20.0523 10.5 19.5V13.5H4.5C3.94772 13.5 3.5 13.0523 3.5 12.5V11.5C3.5 10.9477 3.9477 10.5 4.5 10.5H10.5V4.5Z"
            fill="currentColor"
          />
          <circle cx="18.5" cy="5.5" r="2" fill="#A7F3D0" />
        </svg>
      </span>
      {showText && (
        <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
          Techno <span className="text-emerald-700">Pharmacy</span>
        </span>
      )}
    </span>
  );
};
