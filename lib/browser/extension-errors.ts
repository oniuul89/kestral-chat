export interface BrowserErrorDescriptor {
  filename?: string;
  message?: string;
  stack?: string;
  appOrigin?: string;
}

export const EXTENSION_PROTOCOL_PREFIXES = [
  'chrome-extension://',
  'moz-extension://',
  'safari-extension://',
  'safari-web-extension://',
  'webkit-masked-url://',
] as const;

const GETTER_ONLY_FETCH_PATTERN =
  /cannot set property fetch of #<window> which has only a getter/i;

function hasExtensionProtocol(value: string): boolean {
  const lower = value.toLowerCase();
  return EXTENSION_PROTOCOL_PREFIXES.some((prefix) => lower.includes(prefix));
}

function startsWithExtensionProtocol(value: string): boolean {
  const lower = value.toLowerCase();
  return EXTENSION_PROTOCOL_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/**
 * Identifies uncaught browser errors thrown by third-party browser extensions
 * (such as VPN/proxy/ad-blocker content scripts attempting to overwrite a
 * getter-only `window.fetch`) so they do not disrupt the Kestrel UI.
 */
export function isBrowserExtensionError(descriptor: BrowserErrorDescriptor): boolean {
  const filename = (descriptor.filename || '').trim();
  const message = (descriptor.message || '').trim();
  const stack = (descriptor.stack || '').trim();
  const appOrigin = (descriptor.appOrigin || '').trim();

  if (filename && startsWithExtensionProtocol(filename)) {
    return true;
  }

  const stackReferencesApp = Boolean(appOrigin && stack.includes(appOrigin));

  if (stack && hasExtensionProtocol(stack) && !stackReferencesApp) {
    return true;
  }

  if (
    GETTER_ONLY_FETCH_PATTERN.test(message) &&
    !stackReferencesApp &&
    (!filename || !appOrigin || !filename.startsWith(appOrigin))
  ) {
    return true;
  }

  return false;
}

export function extractErrorDescriptor(
  errorLike: unknown,
  fallback?: { filename?: string; message?: string; appOrigin?: string }
): BrowserErrorDescriptor {
  let message = fallback?.message || '';
  let stack = '';

  if (errorLike instanceof Error) {
    message = message || errorLike.message || '';
    stack = errorLike.stack || '';
  } else if (errorLike && typeof errorLike === 'object') {
    const record = errorLike as { message?: unknown; stack?: unknown };
    if (!message && typeof record.message === 'string') {
      message = record.message;
    }
    if (typeof record.stack === 'string') {
      stack = record.stack;
    }
  } else if (typeof errorLike === 'string' && !message) {
    message = errorLike;
  }

  return {
    filename: fallback?.filename || '',
    message,
    stack,
    appOrigin: fallback?.appOrigin || '',
  };
}
