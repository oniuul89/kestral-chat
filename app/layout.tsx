import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Bricolage_Grotesque, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { ToastProvider } from '@/components/providers/ToastProvider';
import { FirebaseProvider } from '@/components/providers/FirebaseProvider';
import { ErrorBoundary } from '@/components/providers/ErrorBoundary';

const displayFont = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const sansFont = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const monoFont = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F7F8FA' },
    { media: '(prefers-color-scheme: dark)', color: '#0B0F17' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Kestrel — Real-Time Messaging',
  description:
    'Kestrel is a calm, instantaneous, real-time messaging platform with persistent conversations, group chats, voice notes, and WebRTC calling.',
  openGraph: {
    title: 'Kestrel — Real-Time Messaging',
    description:
      'Calm, instantaneous, real-time messaging platform with persistent conversations and group chats.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Kestrel — Real-Time Messaging',
    description:
      'Calm, instantaneous, real-time messaging platform with persistent conversations and group chats.',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Kestrel',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/apple-touch-icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${displayFont.variable} ${sansFont.variable} ${monoFont.variable}`}
    >
      <body className="antialiased selection:bg-blue-600/20 selection:text-blue-900 dark:selection:text-blue-100" suppressHydrationWarning>
        <Script src="/extension-guard.js" strategy="beforeInteractive" />
        <ErrorBoundary>
          <FirebaseProvider>
            <ThemeProvider>
              <ToastProvider>{children}</ToastProvider>
            </ThemeProvider>
          </FirebaseProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
