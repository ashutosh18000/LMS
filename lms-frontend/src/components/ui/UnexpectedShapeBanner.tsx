import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface UnexpectedShapeBannerProps {
  context?: string;
}

export const UnexpectedShapeBanner: React.FC<UnexpectedShapeBannerProps> = ({ context }) => {
  return (
    <div
      role="alert"
      className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2.5"
    >
      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
      <span>
        Unexpected response shape{context ? ` (${context})` : ''}. Please refresh or contact support if this persists.
      </span>
    </div>
  );
};
