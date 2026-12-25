# Feed Puller — 片库设计规范

全局设计规范（Source of Truth）。页面级规则见 `design-system/pages/`。
选型时的四版原型在 `design-system/redesign/`，正式界面采用 `v2-library.html`。

## 思路

订阅就是用户在追的片子，所以首页是封面墙，不是任务表格。界面保持中性，颜色由封面提供；强调色只用于进度、选中和焦点。

## 导航

- 五个入口：片库、找片、下载、记录、设置。宽屏在顶栏，≤700px 时变为底部标签栏。
- 找片、下载、记录内部用 `.section-tabs` 切换，标签即页面标题；页面另有一个 `.sr-only` 的 `h1`。
- 导航全部是真实链接，状态以 URL hash 为准（`route.ts`）。既有地址不可改名，用户可能已收藏。
- `#ai-config` 打开设置页并滚动到 AI 配置。

## 颜色

令牌只在 `styles.css` 顶部两个主题块中声明，组件不写死颜色。例外：封面、封面上的白字与角标、二维码白底。

| 令牌 | 用途 | 浅色 | 深色 |
|------|------|------|------|
| `--bg` | 页面底色 | `#f1f1ef` | `#1a1817` |
| `--panel` | 卡片、弹窗、输入框 | `#ffffff` | `#262322` |
| `--ink` | 正文、主按钮底色 | `#1c1a19` | `#f6f2ee` |
| `--mute` | 次要文字 | `#66605c` | `#b3aaa3` |
| `--line` | 分隔线、进度条底 | `#dedbd7` | `#3a3634` |
| `--field` | 输入框与次按钮描边 | `#b3ada7` | `#645d59` |
| `--hover` | 悬停底色 | `#ebe9e6` | `#322e2c` |
| `--acc` / `--on-acc` | 进度、选中、焦点环、角标 | `#c23a1e` / `#ffffff` | `#ff7f63` / `#2c0a02` |
| `--ok` `--bad` `--warn` | 语义色 | `#1f7a4a` `#b3261e` `#94530a` | `#7bd3a0` `#ff9a8c` `#f5b971` |

文字对比度须 ≥4.5:1，焦点环与进度条 ≥3:1。改颜色后运行 `npm run check:contrast`，它直接读取 `styles.css`。
修改 `--bg` 时同步 `theme.ts` 的 `THEME_COLORS` 与 `index.html` 的 `theme-color`。

主题偏好为 `dark` / `light` / `system`，存于 localStorage `feed-puller-theme`。

## 字体与尺寸

- 系统中文字体栈，不加载网络字体。
- 正文 15px，说明不小于 13px；`h1` 32px，区块 `h2` 20px，分区标签 24px。
- 会变化的数字使用 `tabular-nums`。
- 圆角：输入框 10px，封面 12px，卡片 14–16px，面板 18px，按钮为胶囊形。
- 可点按目标不小于 44px（顶栏导航 40px）。
- 内容最大宽度 1320px；断点 940px、700px。

## 组件

- 按钮：`.primary`（每个区域一个）、`.ghost`、`.danger`、`.icon-button`（必须有 `aria-label` 与 `title`）。
- 状态：`.status` + `.status-ok` / `.status-bad` / `.status-muted`，始终带文字，不只靠颜色。
- 封面：统一用 `Cover`，比例 2:3。有 `poster_url` 时显示 TMDB 海报，没有或加载失败时退回 `CoverArt`，按 seed 生成固定图案（订阅用订阅 id，手动下载用 `downloadCoverSeed`）。登录页未登录，只用 `CoverArt`。
- 弹窗：`AnimatedModal`。表单弹窗头尾固定，仅字段区滚动。
- 长文本：`TruncatedText`，悬停可见全文。

## 动效

`--motion-fast` 180ms、`--motion-enter` 220ms。`prefers-reduced-motion` 下全部关闭，`applyTheme()` 也不添加 `theme-switching`。

## 避免

- 半透明面板与 `backdrop-filter`
- 渐变文字、发光阴影、用 emoji 作图标
- 卡片里再套卡片
- 只靠悬停才能发现的操作

## 新页面检查清单

1. 选用现有令牌与组件，确认深浅两套主题
2. 宽 375px 时没有横向滚动
3. 只用键盘可以完成操作，焦点可见
4. 有加载、空、出错三种状态的文案
5. `.workspace` 是唯一的页面滚动容器，虚拟列表依赖它
