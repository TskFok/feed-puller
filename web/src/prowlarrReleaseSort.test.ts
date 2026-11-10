import { describe, expect, it } from 'vitest';
import { sortProwlarrReleases } from './prowlarrReleaseSort';
import type { ProwlarrRelease } from './types';

function release(partial: Partial<ProwlarrRelease> & Pick<ProwlarrRelease, 'guid'>): ProwlarrRelease {
  return {
    title: partial.guid,
    indexer: 'Tracker',
    indexerId: 1,
    size: 0,
    seeders: 0,
    leechers: 0,
    protocol: 'torrent',
    ...partial
  };
}

describe('sortProwlarrReleases', () => {
  const releases = [
    release({ guid: 'small-old', size: 100, seeders: 1, leechers: 9, publishDate: '2020-01-01T00:00:00Z' }),
    release({ guid: 'big-new', size: 300, seeders: 2, leechers: 1, publishDate: '2024-01-01T00:00:00Z' }),
    release({ guid: 'mid-seeds', size: 200, seeders: 8, leechers: 4, publishDate: '2022-01-01T00:00:00Z' })
  ];

  it('按大小从大到小排序', () => {
    expect(sortProwlarrReleases(releases, 'size').map((item) => item.guid)).toEqual([
      'big-new',
      'mid-seeds',
      'small-old'
    ]);
  });

  it('按下载数从多到少排序', () => {
    expect(sortProwlarrReleases(releases, 'leechers').map((item) => item.guid)).toEqual([
      'small-old',
      'mid-seeds',
      'big-new'
    ]);
  });

  it('按做种数从多到少排序，相同做种数时更大的在前', () => {
    const tied = [
      release({ guid: 'few-large', size: 500, seeders: 3 }),
      release({ guid: 'many', size: 100, seeders: 9 }),
      release({ guid: 'few-small', size: 50, seeders: 3 })
    ];
    expect(sortProwlarrReleases(tied, 'seeders').map((item) => item.guid)).toEqual([
      'many',
      'few-large',
      'few-small'
    ]);
  });

  it('按发布时间从新到旧排序，缺少时间的排在最后', () => {
    const dated = [
      release({ guid: 'missing' }),
      release({ guid: 'old', publishDate: '2020-01-01T00:00:00Z' }),
      release({ guid: 'invalid', publishDate: 'not-a-date' }),
      release({ guid: 'new', publishDate: '2024-01-01T00:00:00Z' })
    ];
    expect(sortProwlarrReleases(dated, 'date').map((item) => item.guid)).toEqual([
      'new',
      'old',
      'missing',
      'invalid'
    ]);
  });

  it('不修改原数组', () => {
    const original = releases.map((item) => item.guid);
    sortProwlarrReleases(releases, 'size');
    expect(releases.map((item) => item.guid)).toEqual(original);
  });

  it('升序时按大小从小到大排序', () => {
    expect(sortProwlarrReleases(releases, 'size', 'asc').map((item) => item.guid)).toEqual([
      'small-old',
      'mid-seeds',
      'big-new'
    ]);
  });

  it('升序时做种数更少的在前，相同做种数时更小的在前', () => {
    const tied = [
      release({ guid: 'few-large', size: 500, seeders: 3 }),
      release({ guid: 'many', size: 100, seeders: 9 }),
      release({ guid: 'few-small', size: 50, seeders: 3 })
    ];
    expect(sortProwlarrReleases(tied, 'seeders', 'asc').map((item) => item.guid)).toEqual([
      'few-small',
      'few-large',
      'many'
    ]);
  });

  it('升序时发布时间从旧到新，缺少时间的仍排在最后', () => {
    const dated = [
      release({ guid: 'missing' }),
      release({ guid: 'old', publishDate: '2020-01-01T00:00:00Z' }),
      release({ guid: 'invalid', publishDate: 'not-a-date' }),
      release({ guid: 'new', publishDate: '2024-01-01T00:00:00Z' })
    ];
    expect(sortProwlarrReleases(dated, 'date', 'asc').map((item) => item.guid)).toEqual([
      'old',
      'new',
      'missing',
      'invalid'
    ]);
  });
});
