# Vending Portfolio

一个做成自动售货机的作品集。夜里的沙漠中立着一台机器，你走过去，从货架上挑一个项目，把罐子拿在手里，撕开标签，就能读到这个项目是什么。

![夜里的售货机，货架上是十二只示例罐](docs/cover.jpg)

和你本人有关的内容都在两个 JSON 文件里。改了名字，机器招牌、路边的霓虹灯和按键下面的铭牌会跟着变；写好一个项目，一条命令就印出它的罐子。

![在机器屏幕的清单里点一个项目，罐子掉下来，拿到手里，标签一把撕开，翻过来是这个项目要回答的问题](docs/peel.gif)

最早用在 [yilunye.com](https://yilunye.com)。

**[English](README.md)**

[![短片的最后一个画面：夜里的沙漠，售货机亮着灯，旁边的霓虹灯牌写着 OPEN SOURCE、MIT LICENSE，下面是这个仓库的地址](docs/film.jpg)](https://github.com/ElliottYip/vending-portfolio/releases/download/v1.0.1/vending-portfolio-film-1080p.mp4)

还有一支 29 秒的短片。点上面这张图就会下载（MP4，1080p，约 39 MB），不会在网页里播放。配乐是维瓦尔第《四季》里《冬》的第一乐章，美国空军乐队弦乐团（The Air Force Strings of the United States Air Force Band）1999 年的录音，小提琴 Jessica Dan，属于公有领域。

## 里面有什么

- 实时 3D 场景（three.js）：远景和霓虹灯牌，一路走近，机器上有点阵屏、货架和取货口。
- 罐子可以取出来、转着看、撕标签。标签下面先是这个项目解决的问题，再是它的详情页。
- Collection 页是普通 HTML，不开 JavaScript、没有 WebGL 也能看，搜索引擎也读得到。
- 全程可用键盘，支持“减少动态效果”，有手机版。
- 自带印罐工具：11 种版式、11 种字体，颜色自己定；也可以直接放一张自己画的 SVG。
- 没有后端，没有统计脚本，不从外部加载字体。构建结果就是一个静态文件夹。

## 五分钟跑起来

需要 [Node.js](https://nodejs.org) 22.12 或更新的版本。

```sh
git clone https://github.com/<你的账号>/vending-portfolio.git
cd vending-portfolio
npm install
npm run dev
```

打开终端里显示的地址（一般是 `http://127.0.0.1:5173`），能看到机器和十二只示例罐。

## 换成你自己的

1. 打开 `content/site.json`，改 `name`、`tagline`、`about`、`contact` 和 `qr.url`。机器招牌、霓虹灯牌、铭牌、浏览器标题和二维码下面那行小字都会跟着变；只有想让它们写别的内容时，才需要另外设置 `neon`、`title`、`description` 或 `qr.caption`。
2. 打开 `content/projects.json`，把示例项目换成你的，1 到 16 个都行。没有项目的货位会放一只铝罐。
3. 保存。`npm run dev` 开着的时候，罐子、招牌和铭牌会自动重画，页面自动刷新。没开的话运行 `npm run cans`。
4. `npm run build` 把成品放进 `dist/`。

写错了（少了逗号、颜色写得不对、放了第 17 个项目）会有提示，告诉你是哪个文件、哪个项目、应该怎么写。

- [docs/CONTENT.md](docs/CONTENT.md)：两个文件里每个字段的说明（英文）。
- [docs/CANS.md](docs/CANS.md)：罐子的版式、字体和颜色，以及怎么自己画一只。
- [docs/DEPLOY.md](docs/DEPLOY.md)：部署到 Vercel、Netlify、GitHub Pages 或任何服务器。
- [docs/ASSETS.md](docs/ASSETS.md)：每个模型、贴图和字体的来源。

## 半分钟做一只罐子

```json
{
  "slug": "night-bus",
  "title": "Night Bus",
  "category": "Transit app",
  "question": "When is the last bus home, really?",
  "problem": "Timetables stop being true after midnight. …",
  "description": "Night Bus is …",
  "link": "https://example.com/night-bus",
  "can": { "layout": "motif", "motif": "bus", "colors": ["#0f1b3d", "#ffd23f", "#f4f1e8"] }
}
```

```sh
npm run cans
```

这条命令会印出：整圈罐身图（正面、带二维码的背面、小字）、货架上用的小图、能撕下来的展开标签，以及 Collection 页用的两张罐子图。

![十二只示例罐](docs/cans.jpg)

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 在本机打开网站，改 `content/` 会自动重画。 |
| `npm run cans` | 检查 `content/`，重印有变化的罐子。 |
| `npm run build` | 检查类型，构建到 `dist/`，再检查成品。 |
| `npm run preview` | 像正式服务器那样打开 `dist/`。 |
| `npm run check` | 只检查类型。 |
| `npm test` | 内容检查、印罐工具和页面模板的自动测试。 |
| `npm run check:content` | 罐子没跟上 `content/` 时报错。 |

## 浏览器和已知限制

- 目前只在 Chrome 上测过（电脑和手机尺寸）。Safari 和 Firefox 应该能用，代码里没有只针对 Chrome 的写法，但还没有测；发现问题欢迎提 issue。3D 场景需要 WebGL 2；没有的话访客看到的是 Collection 页，内容是全的。
- 罐子和机器上的字只支持拉丁字母（含重音符号），罐子背面的小字还支持希腊和西里尔字母。霓虹灯牌只有大写字母、数字和少量标点。中文、日文等文字可以正常写在所有页面文字里。你自己的名字是中文时，加一个拉丁拼写就够了：`"marquee": { "name": "Ye Lin" }`，招牌、霓虹灯和铭牌都会用它，`name` 保持中文不变。项目名是中文时，自己画那只罐子的 SVG（见 [docs/CANS.md](docs/CANS.md)）；手绘的罐子不受印罐字体的限制。
- 机器最多放 16 只罐子，这是模型决定的，不是设置项。
- Collection 页每只罐子的图（一张静止图，一条罐子转动的连续帧），要靠本机的 Chromium 内核浏览器（Chrome、Edge、Chromium、Brave 之一）渲染。没有的话 `npm run cans` 会照常印其他内容并给出提示，Collection 页改用平铺的标签图。开着 `npm run dev` 改内容时罐子会自动重印，但这些图要等 `npm run cans` 才重画。
- `"draft": true` 只是不让项目进构建结果，源文件还在仓库里。仓库公开的话，草稿的文字和罐子图也是公开的。
- 3D 场景约 1 MB 的 JavaScript（three.js）和 0.9 MB 的模型，在页面先显示出来之后才加载。

## 许可

代码、模型和贴图使用 [MIT 许可](LICENSE)。

`fonts/` 和 `src/fonts/` 里的字体各自保留原许可（SIL Open Font License 1.1），清单见 [fonts/README.md](fonts/README.md)，许可全文在 `fonts/licenses/`。

构建出来的站点里也带着别人的作品：three.js 和页面用的两款字体。`npm run build` 会把它们的许可写进 `dist/THIRD-PARTY-NOTICES.txt`，部署时请把这个文件和 `dist/` 里其他文件一起放上去；缺了它，构建检查不通过。

十二个示例项目都是虚构的，如与真实产品相似，纯属巧合。
