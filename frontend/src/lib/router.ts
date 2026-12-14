import { useEffect, useMemo, useState } from 'react';
import { NAV_ITEMS, type PageId } from './navigation';

/**
 * Minimal hash router. Deep links work without a routing dependency, and the
 * desktop shell can later host the same URLs inside a local server.
 */

export interface Route {
  page: PageId;
  path: string;
  query: URLSearchParams;
}

function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '') || '/';
  const [pathPart = '/', search = ''] = raw.split('?');
  const path = pathPart.endsWith('/') && pathPart !== '/' ? pathPart.slice(0, -1) : pathPart;
  const item = NAV_ITEMS.find((entry) => entry.path === path) ?? NAV_ITEMS[0]!;
  return { page: item.id, path: item.path, query: new URLSearchParams(search) };
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  const target = `#${path}`;
  if (options.replace) {
    history.replaceState(null, '', target);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = target;
  }
}

export function useRoute(): Route {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return useMemo(() => parseHash(hash), [hash]);
}
