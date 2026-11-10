import type { ProwlarrRelease, ProwlarrSortBy, ProwlarrSortDir } from './types';

function compareDescending(left: number, right: number): number {
  if (left === right) return 0;
  return right > left ? 1 : -1;
}

function applyDirection(comparison: number, direction: ProwlarrSortDir): number {
  return direction === 'asc' ? -comparison : comparison;
}

function publishTime(value?: string): number {
  const parsed = Date.parse(value ?? '');
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}

function comparePublishDate(left?: string, right?: string, direction: ProwlarrSortDir = 'desc'): number {
  const leftTime = publishTime(left);
  const rightTime = publishTime(right);
  const leftMissing = Number.isNaN(leftTime);
  const rightMissing = Number.isNaN(rightTime);
  if (leftMissing && rightMissing) return 0;
  if (leftMissing) return 1;
  if (rightMissing) return -1;
  return applyDirection(compareDescending(leftTime, rightTime), direction);
}

function compareReleases(left: ProwlarrRelease, right: ProwlarrRelease, sortBy: ProwlarrSortBy, direction: ProwlarrSortDir): number {
  switch (sortBy) {
    case 'size':
      return applyDirection(compareDescending(left.size, right.size), direction);
    case 'leechers':
      return applyDirection(compareDescending(left.leechers, right.leechers), direction);
    case 'date':
      return comparePublishDate(left.publishDate, right.publishDate, direction);
    default: {
      const bySeeders = compareDescending(left.seeders, right.seeders);
      const comparison = bySeeders === 0 ? compareDescending(left.size, right.size) : bySeeders;
      return applyDirection(comparison, direction);
    }
  }
}

export function sortProwlarrReleases(
  releases: readonly ProwlarrRelease[],
  sortBy: ProwlarrSortBy,
  direction: ProwlarrSortDir = 'desc'
): ProwlarrRelease[] {
  return [...releases].sort((left, right) => compareReleases(left, right, sortBy, direction));
}
