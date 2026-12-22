import { describe, expect, it } from 'vitest';
import { APP_TABS, parseRoute, subscriptionHref } from './route';

describe('parseRoute', () => {
  it('识别全部既有地址', () => {
    for (const tab of APP_TABS) expect(parseRoute(`#${tab}`)).toEqual({ tab });
  });

  it('订阅详情地址带 id', () => {
    expect(parseRoute(subscriptionHref(9))).toEqual({ tab: 'subscriptions', subscriptionId: 9 });
  });

  it.each(['', '#', '#unknown', '#subscriptions/0', '#subscriptions/abc', '#subscriptions/9/x'])('%j 回到片库', (hash) => {
    expect(parseRoute(hash)).toEqual({ tab: 'subscriptions' });
  });
});
