import { describe, expect, it } from 'vitest';
import { describeCron, describeSchedule } from './schedule';

describe('describeSchedule', () => {
  it('固定间隔按分钟或小时显示', () => {
    const base = { poll_cron: '', poll_cron_timezone: 'UTC' };
    expect(describeSchedule({ ...base, poll_interval_minutes: 30 })).toBe('每 30 分钟');
    expect(describeSchedule({ ...base, poll_interval_minutes: 120 })).toBe('每 2 小时');
  });

  it('不认识的 crontab 保留原文', () => {
    expect(describeCron('5-10/2 1,3 * 2 MON')).toBeNull();
    expect(
      describeSchedule({ poll_interval_minutes: 30, poll_cron: '5-10/2 1,3 * 2 MON', poll_cron_timezone: 'UTC' })
    ).toContain('5-10/2 1,3 * 2 MON');
  });

  it('不把特殊写法误译', () => {
    expect(describeCron('@daily')).toBe('每天 00:00');
    expect(describeCron('* * *')).toBeNull();
  });
});
