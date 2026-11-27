import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { KestrelLogo } from '@/components/brand/KestrelLogo';

export default function NotFoundPage() {
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] p-8 text-center space-y-5 shadow-xs">
        <div className="flex justify-center">
          <KestrelLogo size={40} showWordmark />
        </div>
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)]">
            Page not found
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            The conversation or route you requested could not be found.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Back to Kestrel
        </Link>
      </div>
    </div>
  );
}
