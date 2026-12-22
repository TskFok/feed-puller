import type { Subscription } from './types';

type Schedule = Pick<Subscription, 'poll_interval_minutes' | 'poll_cron' | 'poll_cron_timezone'>;

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六', '日'];

const CRON_ALIASES: Record<string, string> = {
  '@hourly': '每小时',
  '@daily': '每天 00:00',
  '@midnight': '每天 00:00',
  '@weekly': '每周日 00:00',
  '@monthly': '每月 1 日 00:00',
  '@yearly': '每年 1 月 1 日 00:00',
  '@annually': '每年 1 月 1 日 00:00'
};

function intervalText(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return `每 ${minutes / 60} 小时`;
  return `每 ${minutes} 分钟`;
}

/** 将常见 crontab 写法转成中文；不认识的写法返回 null，由调用方展示原文 */
export function describeCron(expression: string): string | null {
  const cron = expression.trim();
  if (CRON_ALIASES[cron]) return CRON_ALIASES[cron];
  const fields = cron.split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, day, month, weekday] = fields;
  if (day !== '*' || month !== '*') return null;

  const everyMinutes = /^\*\/(\d+)$/.exec(minute);
  // 不能整除 60 / 24 的步长在边界处间隔不均，不能说成「每 N」
  if (everyMinutes && hour === '*' && weekday === '*' && 60 % Number(everyMinutes[1]) === 0) {
    return `每 ${everyMinutes[1]} 分钟`;
  }
  if (!/^\d+$/.test(minute)) return null;
  const mm = minute.padStart(2, '0');
  if (hour === '*' && weekday === '*') return `每小时第 ${Number(minute)} 分`;
  const everyHours = /^\*\/(\d+)$/.exec(hour);
  if (everyHours && weekday === '*' && 24 % Number(everyHours[1]) === 0) {
    return Number(minute) === 0 ? `每 ${everyHours[1]} 小时` : `每 ${everyHours[1]} 小时的第 ${Number(minute)} 分`;
  }
  if (!/^\d+(,\d+)*$/.test(hour)) return null;
  const times = hour.split(',').map((h) => `${h.padStart(2, '0')}:${mm}`).join('、');
  if (weekday === '*') return `每天 ${times}`;
  if (!/^[0-7](,[0-7])*$/.test(weekday)) return null;
  return `每周${weekday.split(',').map((d) => WEEKDAYS[Number(d)]).join('、')} ${times}`;
}

export function describeSchedule(sub: Schedule): string {
  const cron = sub.poll_cron?.trim();
  if (!cron) return intervalText(sub.poll_interval_minutes);
  const zone = sub.poll_cron_timezone?.trim() || 'UTC';
  return `${describeCron(cron) ?? cron}（${zone}）`;
}
