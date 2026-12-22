import { describe, expect, it } from 'vitest';
import { downloadHeading, feedItemStatusLabel, parseEpisode } from './feedItem';

describe('parseEpisode', () => {
  it.each([
    ['[SubsPlease] Frieren - 05 (1080p) [ABCD1234].mkv', 5],
    ['【字幕组】药屋少女的呢喃 第12话 1080p', 12],
    ['Show.S02E07.1080p.WEB-DL', 7],
    ['[Lilith-Raws] 迷宫饭 [08][1080p]', 8],
    ['[Group] Title - 13v2 [HEVC]', 13],
    ['One Piece - 1100 [1080p]', 1100]
  ])('%s → %i', (title, episode) => {
    expect(parseEpisode(title)).toBe(episode);
  });

  it.each(['Inception 2010 1080p BluRay x264', '[1080p][简体] 剧场版', 'Movie [2160p] HDR10'])('无法识别：%s', (title) => {
    expect(parseEpisode(title)).toBeNull();
  });
});

describe('downloadHeading', () => {
  it('订阅任务显示片名与集数', () => {
    expect(downloadHeading({ subscription_name: '芙莉莲', title: 'Frieren - 05 [1080p]', url: '' })).toEqual({
      name: '芙莉莲',
      episode: '第 5 集'
    });
  });

  it('手动搜索的任务显示资源标题，而不是内部订阅名', () => {
    expect(downloadHeading({ subscription_name: 'Prowlarr 电影', title: 'Inception 2010', url: '' })).toEqual({
      name: 'Inception 2010',
      episode: ''
    });
  });
});

it('没有下载地址的条目单独说明', () => {
  expect(feedItemStatusLabel({ download_url: ' ', download_status: 'pending' })).toBe('无下载地址');
  expect(feedItemStatusLabel({ download_url: 'magnet:?x', download_status: 'pending' })).toBe('待下载');
});
