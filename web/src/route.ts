import { useCallback, useEffect, useState } from 'react';

export const APP_TABS = [
  'subscriptions',
  'prowlarr',
  'subtitles',
  'active',
  'completed',
  'problems',
  'notify-history',
  'rename-history',
  'ai-config',
  'settings'
] as const;

export type Tab = (typeof APP_TABS)[number];

export type Route = { tab: Tab; subscriptionId?: number };

export function parseRoute(hash: string): Route {
  const [tab, id, ...rest] = hash.replace(/^#/, '').trim().split('/');
  if (tab === 'subscriptions' && rest.length === 0 && /^[1-9]\d*$/.test(id ?? '')) {
    return { tab, subscriptionId: Number(id) };
  }
  return { tab: APP_TABS.find((known) => known === tab) ?? 'subscriptions' };
}

export function subscriptionHref(id: number): string {
  return `#subscriptions/${id}`;
}

/** 当前路由，以 URL hash 为准，因此浏览器前进后退可用 */
export function useRoute() {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const go = useCallback((href: string) => {
    window.location.hash = href;
  }, []);

  return { route, go };
}
