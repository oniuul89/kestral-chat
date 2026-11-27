'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  dataUrlToBlobUrl,
  getCachedAttachmentUrl,
  loadFirestoreAttachment,
} from '@/lib/firebase/attachments';
import { isDataAttachmentUrl, parseFirestoreAttachmentUrl } from '@/lib/messaging/attachments';

interface UseAttachmentUrlResult {
  resolvedUrl: string | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

export function useAttachmentUrl(
  url: string | null | undefined,
  mimeType?: string
): UseAttachmentUrlResult {
  const isFsUrl = Boolean(url && parseFirestoreAttachmentUrl(url));
  const isDataUrl = Boolean(url && isDataAttachmentUrl(url));
  const syncUrl = !url
    ? null
    : isDataUrl
      ? dataUrlToBlobUrl(url, mimeType)
      : isFsUrl
        ? getCachedAttachmentUrl(url)
        : url;

  const [fetched, setFetched] = useState<{
    sourceUrl: string;
    resolvedUrl: string | null;
    error: string | null;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback(() => {
    setFetched(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!url || !isFsUrl || syncUrl) {
      return;
    }

    let cancelled = false;
    loadFirestoreAttachment(url, mimeType)
      .then((blobUrl) => {
        if (!cancelled) {
          setFetched({ sourceUrl: url, resolvedUrl: blobUrl, error: null });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFetched({
            sourceUrl: url,
            resolvedUrl: null,
            error: err instanceof Error ? err.message : 'Unable to load attachment',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [url, isFsUrl, syncUrl, mimeType, attempt]);

  if (!url) {
    return { resolvedUrl: null, loading: false, error: null, retry };
  }

  if (syncUrl) {
    return { resolvedUrl: syncUrl, loading: false, error: null, retry };
  }

  const matched = fetched && fetched.sourceUrl === url ? fetched : null;
  const loading = isFsUrl && !matched;

  return {
    resolvedUrl: matched?.resolvedUrl ?? null,
    loading,
    error: matched?.error ?? null,
    retry,
  };
}
