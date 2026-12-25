import { memo, useState, type ReactNode } from 'react';

/**
 * 生成封面：没有海报时，按 seed 确定性地画一张场景插画，同一订阅始终得到同一张。
 * 画布为 200×280（5:7），纯色块，不依赖网络与渐变 id。
 */

type Palette = { sky: string; glow: string; far: string; mid: string; near: string; accent: string };

const PALETTES: readonly Palette[] = [
  { sky: '#2f6f73', glow: '#f6d98a', far: '#4d8f8c', mid: '#1d5458', near: '#12393d', accent: '#d1493a' },
  { sky: '#e9a23b', glow: '#fff3d6', far: '#dd8427', mid: '#b9541c', near: '#6e2c10', accent: '#7a3b12' },
  { sky: '#7fb4c9', glow: '#fdf4e3', far: '#5f93ab', mid: '#2f5468', near: '#1c3644', accent: '#d94f36' },
  { sky: '#22335c', glow: '#fbe7a8', far: '#374b7e', mid: '#18254a', near: '#0f1833', accent: '#e8c877' },
  { sky: '#b63c2c', glow: '#ffd9b0', far: '#96291f', mid: '#6d1f16', near: '#43110c', accent: '#f0b24e' },
  { sky: '#5cb7c0', glow: '#ffe6a3', far: '#3f9aa7', mid: '#1f6b80', near: '#134558', accent: '#f2643d' },
  { sky: '#e4583e', glow: '#ffd9a0', far: '#b73a3a', mid: '#7c2338', near: '#4b1530', accent: '#ffc46b' },
  { sky: '#d8cfb9', glow: '#fff8e2', far: '#b9a88a', mid: '#7d6a52', near: '#403429', accent: '#a83a28' },
  { sky: '#3d5a40', glow: '#f1e3a4', far: '#587a55', mid: '#28432f', near: '#16291d', accent: '#e2944a' },
  { sky: '#efc65b', glow: '#fff4cf', far: '#d49a3a', mid: '#23655e', near: '#143f3c', accent: '#c8452f' },
  { sky: '#c98a9b', glow: '#ffeadb', far: '#a9647c', mid: '#6b3754', near: '#3c1d35', accent: '#ffd08a' }
];

/** 由种子推出 0–1 的伪随机序列（mulberry32） */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashText(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

type Scene = (p: Palette, rand: () => number) => ReactNode;

const round = (n: number) => Math.round(n * 10) / 10;

function ridge(base: number, height: number, steps: number, rand: () => number): string {
  const width = 200 / steps;
  let path = `M0 280V${round(base)}`;
  for (let i = 0; i < steps; i += 1) {
    const peak = base - height * (0.45 + rand() * 0.55);
    path += `L${round(width * (i + 0.5))} ${round(peak)}L${round(width * (i + 1))} ${round(base - height * rand() * 0.25)}`;
  }
  return `${path}V280z`;
}

function swell(y: number, depth: number): string {
  return `M0 ${y}q25 ${-depth} 50 0t50 0 50 0 50 0V280H0z`;
}

const mountains: Scene = (p, rand) => (
  <>
    <circle cx={round(50 + rand() * 100)} cy={round(56 + rand() * 30)} r={round(20 + rand() * 14)} fill={p.glow} />
    <path d={ridge(180, 100, 2, rand)} fill={p.far} />
    <path d={ridge(216, 80, 3, rand)} fill={p.mid} />
    <path d={ridge(262, 46, 4, rand)} fill={p.near} />
  </>
);

const sea: Scene = (p, rand) => {
  const x = round(60 + rand() * 80);
  return (
    <>
      <circle cx={x} cy={176} r={round(44 + rand() * 14)} fill={p.glow} />
      <path d={swell(184, 12)} fill={p.far} />
      <path d={swell(212, 13)} fill={p.mid} />
      <path d={swell(242, 13)} fill={p.near} />
      <path d={`M${x} 150v44h-34z`} fill={p.accent} />
      <path d={`M${x + 4} 140v54h30z`} fill={p.near} />
      <path d={`M${x - 36} 200h76l-12 14h-50z`} fill={p.accent} />
    </>
  );
};

const skyline: Scene = (p, rand) => {
  const towers = Array.from({ length: 9 }, (_, i) => ({ x: i * 23 - 4, y: round(70 + rand() * 110), lit: rand() }));
  return (
    <>
      <circle cx={round(40 + rand() * 120)} cy={70} r={26} fill={p.glow} />
      {towers.map((tower, i) => (
        <g key={tower.x}>
          <rect x={tower.x} y={tower.y} width={20} height={280 - tower.y} fill={i % 2 ? p.mid : p.near} />
          <rect x={tower.x + 4} y={tower.y + 12} width={4} height={6} fill={p.accent} />
          <rect x={tower.x + 12} y={round(tower.y + 26 + tower.lit * 20)} width={4} height={6} fill={p.accent} />
        </g>
      ))}
      <rect y={250} width={200} height={30} fill={p.near} />
    </>
  );
};

const orbit: Scene = (p, rand) => {
  const tilt = round(-30 + rand() * 60);
  const stars = Array.from({ length: 14 }, () => [round(rand() * 200), round(rand() * 200), round(0.8 + rand() * 1.6)]);
  return (
    <>
      <rect width={200} height={280} fill={p.near} />
      {stars.map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill={p.glow} />
      ))}
      <circle cx={100} cy={118} r={46} fill={p.sky} />
      <path d="M58 100a46 46 0 0 1 84 0z" fill={p.far} />
      <ellipse cx={100} cy={118} rx={82} ry={18} fill="none" stroke={p.accent} strokeWidth={6} transform={`rotate(${tilt} 100 118)`} />
      <path d={swell(236, 18)} fill={p.mid} />
    </>
  );
};

const forest: Scene = (p, rand) => {
  const row = (count: number, base: number, size: number, fill: string) =>
    Array.from({ length: count }, (_, i) => {
      const x = round((200 / (count - 1)) * i + (rand() - 0.5) * 12);
      const h = round(size * (0.75 + rand() * 0.5));
      return <path key={`${base}-${i}`} d={`M${x} ${round(base - h)}l${round(h * 0.28)} ${h}h${round(-h * 0.56)}z`} fill={fill} />;
    });
  return (
    <>
      <circle cx={round(60 + rand() * 80)} cy={84} r={38} fill={p.glow} />
      <rect y={190} width={200} height={90} fill={p.far} />
      {row(9, 212, 70, p.mid)}
      <rect y={211} width={200} height={69} fill={p.mid} />
      {row(6, 284, 118, p.near)}
    </>
  );
};

const lighthouse: Scene = (p, rand) => {
  const left = rand() < 0.5;
  return (
    <g transform={left ? undefined : 'translate(200 0) scale(-1 1)'}>
      <path d="M128 92L-10 36v88z" fill={p.glow} opacity={0.65} />
      <path d="M118 214l8-112h24l8 112z" fill={p.glow} />
      <path d="M120.6 178l2.4-34h30l2.4 34z" fill={p.accent} />
      <rect x={124} y={80} width={28} height={22} fill={p.glow} />
      <path d="M118 80l20-20 20 20z" fill={p.accent} />
      <path d="M86 280c0-50 20-78 60-78s60 42 60 78z" fill={p.mid} />
      <path d={swell(round(232 + rand() * 12), 12)} fill={p.near} />
    </g>
  );
};

const dunes: Scene = (p, rand) => {
  const crest = round(150 + rand() * 24);
  return (
    <>
      <circle cx={round(50 + rand() * 100)} cy={84} r={32} fill={p.glow} />
      <path d={`M0 ${crest}Q60 ${crest - 50} 130 ${crest}T200 ${crest - 8}V280H0z`} fill={p.far} />
      <path d={`M0 ${crest + 56}Q90 ${crest - 20} 200 ${crest + 44}V280H0z`} fill={p.mid} />
      <path d={`M0 ${crest + 70}Q120 ${crest + 40} 200 ${crest + 104}V280H0z`} fill={p.near} />
      <path d={`M46 ${crest + 40}v-44m0 22h-12v-14m12 4h12v-16`} fill="none" stroke={p.accent} strokeWidth={6} strokeLinecap="round" />
    </>
  );
};

const SCENES: readonly Scene[] = [mountains, sea, skyline, orbit, forest, lighthouse, dunes];

export type CoverSeed = number | string;

/** 相邻编号取到不同场景与配色；场景数与配色数互质，77 个连续编号内不会重复组合 */
export function coverVariant(seed: CoverSeed): { scene: number; palette: number; noise: number } {
  const index = typeof seed === 'number' ? seed : hashText(seed);
  return { scene: index % SCENES.length, palette: index % PALETTES.length, noise: Math.imul(index + 1, 2654435761) >>> 0 };
}

export const CoverArt = memo(function CoverArt({ seed }: { seed: CoverSeed }) {
  const { scene, palette, noise } = coverVariant(seed);
  const colors = PALETTES[palette];
  return (
    <svg className="cover-art" viewBox="0 0 200 280" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width={200} height={280} fill={colors.sky} />
      {SCENES[scene](colors, randomFrom(noise))}
    </svg>
  );
});

/** 封面：有 TMDB 海报时显示海报，没有或加载失败时显示生成封面 */
export function Cover({ seed, poster }: { seed: CoverSeed; poster?: string }) {
  const [failed, setFailed] = useState<string>();
  if (!poster || failed === poster) return <CoverArt seed={seed} />;
  // 片名就在封面旁，海报按装饰图处理；不可单独拖动，否则会盖过封面墙的拖动排序
  return <img className="cover-art" src={poster} alt="" loading="lazy" draggable={false} onError={() => setFailed(poster)} />;
}

/** 手动搜索的下载挂在同一个内部订阅下，用标题区分封面 */
export function downloadCoverSeed(row: { subscription_id: number; title: string }, manual: boolean): CoverSeed {
  return manual ? row.title : row.subscription_id;
}
