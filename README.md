# AI Studio · 多服务商（PWA）

## v18.0 多服务商基础

- 当前支持配置 Grsai（主服务商）与 Momo API（备用服务商），可在「连接与模型设置」中切换。
- Grsai 国内直连节点：`https://grsai.dakka.com.cn`；全球节点：`https://grsaiapi.com`。
- 两家服务商的 API Key 独立保存在当前设备 localStorage，不写入 GitHub、设置导出或资料备份。
- 切换服务商会切换对应 API 地址与 Key；模型缓存按服务商和调用模式隔离。Grsai 模型列表会尝试 OpenAI 兼容 `GET /v1/models`，若当前账号或节点未开放该路由，可手动填写模型 ID。
这是一个个人使用的静态 PWA，支持 Grsai 与 Momo API 双服务商配置，浏览器直接请求所选服务商，适合部署到 GitHub Pages 后安装到 Android Chrome 主屏幕。

## v18.6.2 视频参考图

- 视频区和聊天区共用照片读取、格式识别和大图压缩。原图不变，WAN 接收预览对应的图片副本，最多 10 张、处理后合计不超过 14 MB。
- 选图后可查看缩略图和实际数量，点击生成才会上传。全部读取失败时需重新选图或主动改用文生视频，避免误提交。

## v18.6.1 聊天照片与分段复制

- 在聊天区选图后可查看缩略图和读取结果。文字识图或 Grsai Gemini 原生模式下，只有照片时点发送会使用输入框显示的默认提问。图片修改仍须输入要求。
- 本地识别 JPEG、PNG、WebP 文件头。超出原有大小限制或格式需要转换时，尝试在浏览器内制作最长边不超过 2560 像素的 JPEG 副本。照片不写入历史，仍需手动点击发送。
- 提示词按正文宽度换行。每个独立的 Markdown 围栏块可以单独复制，保留原有换行与缩进。原来的「复制这条回复」仍然复制全文。

## v18.6.0 Grsai 调用模式与服务商切换

- 「文字聊天 / 识图」使用 `/v1/chat/completions`。文本附件随当次提问发送，图片需要视觉模型。
- 「Gemini 原生 · 对话 / 文件」使用 [Grsai 的 v1beta 流式接口](https://qmy27nhsd9.apifox.cn/511506414e0)。对话、截图、图片、文本可组合提问。PDF 按 Gemini inlineData 提交，需渠道支持。上传 PDF 时会从 Grsai 文字聊天切换到此模式，发送前请确认模型。
- 「图片生成 / 修改」使用 [Nano Banana](https://qmy27nhsd9.apifox.cn/452392911e0) 或 [GPT Image](https://qmy27nhsd9.apifox.cn/452409160e0)。生成和修改均走统一异步接口。最多选择 4 张原图，本地图片作为 data URL 放在 images 数组中，继续修改使用结果链接。渠道对图片格式的支持需实测。生成图片请及时下载。
- 服务商按本机选择，模式与模型按当前会话和服务商记忆。原有 v1 兼容入口仅在 Momo 下显示。Grsai 的模型列表按模式筛选，也可手动输入模型 ID。切换服务商后继续原对话会向所选服务商发送对话上下文。
- WAN 视频只调用 Grsai。可跟随 Grsai 主设置或单独配置，升级时保留原有独立视频配置。查询进行中的任务沿用提交时的节点和 Key。
- 如渠道不支持某项请求，页面显示错误，不会自动改用另一家 Key 重新提交。

## v18.5.0 长对话阅读与手机输入

- 手机端 AI 正文左右各留 16px，用户消息靠右。输入框随内容增高，中文输入法选词时按回车不会误发送。
- 对话超过一屏约 80px 后，顶部显示阅读进度、「顶部」「问题目录」「最新」。目录按当前页面已加载的提问排序，可用开头的文字定位原消息。
- 文字回复过程中向上滚动即可暂停自动跟随，点「最新」回到输入区并继续跟随。模型仍在生成。
- 目录从当前页面生成，不写入会话或请求。此次同步更新了离线缓存，旧页面刷新后生效。

## v18.4.0 聊天界面精细化

- AI 回复卡片铺满聊天内容列，不再使用 `fit-content` / 92% 宽度限制；手机和桌面均自适应。
- 用户消息继续保持右侧紧凑气泡，宽度限制与 AI 回复分离。
- 统一消息卡片圆角、边框、阴影、正文行距、标题层级和复制操作区。
- 图片、代码块和长文本继续受消息列宽度约束，避免横向溢出。

## v18.3.0 长对话快速导航

- 聊天消息较长时显示右下角悬浮导航：跳转聊天顶部、跳转最新消息，并显示当前阅读进度百分比。
- 自动识别滚动区域：桌面端优先使用消息列表内部滚动；手机端使用整页自然滚动。
- 控件位于 `#messages` 外部，不写入会话消息、收藏、备份或模型上下文。
- 使用 DOM 变化与尺寸观察更新导航状态；切换会话、消息增长和页面视口变化后会自动刷新。
- 对话较短时自动隐藏；视频与屏幕助手工作区不显示。

## v18.2.3 图片灯箱手势修复

- 全屏图片预览不再把双指缩放交给浏览器页面视口，避免图片和整页背景同步放大。
- 双指手势由 `lightbox-zoom.js` 接管，只缩放灯箱图片，并支持放大后的单指拖动。
- 关闭灯箱或打开下一张图片时重置缩放与偏移；网页其他区域仍保留浏览器正常缩放行为。

## v18.2.1 Grsai 图片模式与 Markdown 图片显示修复

- Grsai 配置不再禁用 `images` 模式；仅禁用尚未迁移的 Gemini 原生协议模式。
- 选择 Nano Banana / GPT Image 模型后，如果当前仍处于聊天模式，发送时自动切换到 Grsai 图片生成流程，避免图片模型被当作普通聊天模型调用。
- 图片生成状态提示改为 Grsai `/v1/api/generate` 与 `/v1/api/result`，不再显示 Momo/OpenAI 图片接口说明。
- AI 回复中的 `![图片](https://...)` Markdown 图片链接现在会显示为图片预览；支持图片链接在 Markdown 中被换行的情况。仅允许 HTTP(S) 图片 URL，使用安全 DOM API 创建图片元素。

## v18.2 Grsai 图片生成迁移

- Grsai 的 Nano Banana 与 GPT Image 文生图统一调用官方 `POST /v1/api/generate`，使用异步任务模式，并通过 `GET /v1/api/result?id=...` 轮询结果。
- Nano Banana 传递画幅比例与 1K/2K/4K 尺寸；GPT Image 当前使用官方示例的 `1024x1024` 与 `quality: auto`。
- 任务状态、结果 URL、失败/审核状态均有处理；图片 URL 可预览并下载。轮询最长约 8 分钟，任务 ID 可在 Grsai 后台确认。
- 本阶段只迁移 Grsai 文生图。Grsai 图生图暂未开放，原因是当前官方文档未明确本地上传图片的编码/传参格式；为避免猜测接口格式，保留 Momo Gemini 图生图能力，待核实后再迁移。
- Momo 原有 OpenAI 图片生成与 Gemini 图像生成/修改流程保持不变。

## v18.1.1 聊天显示优化

- AI 回复支持常见 Markdown 排版：标题、加粗、斜体、引用、列表、行内代码和代码块。
- Markdown 渲染器使用独立 `chat-render.js` 与 `chat-render.css`，通过 DOM 节点和 `textContent` 渲染，不将模型输出直接作为 HTML 执行。
- 消息历史、收藏和复制保留原始文本，页面只负责美化显示。

## v18.1 Grsai 文字聊天与图片识别

- Grsai 使用官方 OpenAI-compatible `POST /v1/chat/completions`，保留流式响应，并兼容 JSON 响应兜底。
- Grsai 图片识别沿用 OpenAI Chat Completions 多模态 `messages[].content` 数组和 `image_url` 格式；需要选择支持视觉输入的模型。
- Grsai 当前阶段固定使用 Chat Completions 模式；Gemini 原生模式和 OpenAI 图片生成模式暂时只对 Momo 开放，避免误走尚未迁移的接口。
- PDF/文本附件的 Gemini 原生分析暂时保留在 Momo；Grsai 的文件能力后续阶段再接入。
- Grsai 模型列表会尝试 `GET /v1/models`；若账户或节点未开放模型列表，请从 Grsai 模型目录确认模型 ID 后手动填写。模型可用性仍取决于账户权限和服务端渠道。

## 按 New API 官方路由调用

- OpenAI 兼容模型列表：`GET /v1/models`，Bearer Token，读取 `data[].id`。
- OpenAI Chat Completions：`POST /v1/chat/completions`，Bearer Token，`model` + `messages`，本项目使用 `stream: true` 读取 `data:` SSE 事件并以 `[DONE]` 结束。
- Gemini 原生模型列表：`GET /v1beta/models`，读取 `models[].name`。
- Gemini 原生生成：`POST /v1beta/models/{model}:generateContent`，Bearer Token，Gemini 请求体使用 `contents`、`generationConfig`；图片从 `candidates[].content.parts[].inlineData` 提取。
- Gemini 兼容路径：`POST /v1/models/{model}:generateContent`，保留为备选调用模式。
- OpenAI 图片生成：`POST /v1/images/generations`。New API 文档的标准参数主要说明 DALL·E / GPT Image，不应默认认为 Nano Banana 支持此路径。

参考：
- New API 源码与路由：https://github.com/QuantumNous/new-api
- 官方 Chat Completions 文档：https://docs.newapi.pro/zh/docs/api/ai-model/chat/openai/createchatcompletion
- 官方 Gemini 文档：https://docs.newapi.pro/zh/docs/api/ai-model/chat/gemini/geminirelayv1beta
- 官方图像生成文档：https://docs.newapi.pro/zh/docs/api/ai-model/images/openai/post-v1-images-generations

## 部署到 GitHub Pages（HTTPS）

1. 登录 GitHub，创建仓库，例如 `momo-ai-studio`。
2. 将 `index.html`、`manifest.webmanifest`、`sw.js`、`icon.svg`、`README.md` 上传到仓库根目录。
3. 在仓库 **Settings → Pages** 中选择 **Deploy from a branch**，分支 `main`，目录 `/(root)`，保存。
4. 等待 GitHub Pages 显示 HTTPS 地址。
5. 用 Android Chrome 打开站点，菜单 `⋮` → **添加到主屏幕** 或 **安装应用**。

## 使用与安全

- API Key 不写入项目源码或 GitHub 仓库；v18.0 起两家服务商的 Key 独立保存在当前设备 localStorage。
- API Key 不进入设置导出、会话资料备份或 README；切换服务商时分别读取对应本机配置。请勿在公用设备使用。
- 该项目是静态前端，浏览器直接请求墨墨 API；提供商必须允许对应 CORS 请求。
- Service Worker 只缓存静态网页外壳，模型调用仍需要网络。自动更新发布后重新打开网页；若看到旧版本，在 Chrome 网站设置中清除此站点数据。
- 设置按模式保留上次选择的模型；最近文字聊天记录会恢复为可继续上下文的对话（最多 80 条消息）。图片结果不长期存入聊天存储，生成后可点“保存图片”。

不要把真实 API Key 写入 `index.html`、README 或截图中。


## 图片修改
- 在聊天输入区点击“上传要修改的图片”，选择一张或多张图片后，页面会自动切换到 Gemini 原生模式。
- 输入修改要求并发送，网页会把文本和图片一起提交到 Gemini `generateContent`，用于在原图基础上增删内容、调整风格或修改细节。
- 最多添加 4 张图片，单张不超过 10MB，图片总大小不超过 14MB。
- 生成的图片支持手动保存，也可以点击“继续修改”把上一张结果作为下一轮的原图。
- 图片只在当前页面内存中处理，不写入聊天历史或浏览器本地存储；刷新页面后待处理图片会清空。
- 图片编辑需要所选 Gemini 模型支持图像输入与图像输出；具体可用模型由 API 服务商的模型列表和渠道决定。


## 文件上传与请求进度
- 聊天区可上传 PDF，以及 TXT、MD、CSV、JSON、XML、HTML、日志、YAML 和常见代码/文本文件。
- PDF 通过 Gemini 原生接口的 `inlineData` 发送，文本类文件在浏览器读取后作为文本附件发送。
- 添加文件后会自动切换到 Gemini 原生模式；可输入问题，让模型总结、解释、提取信息或检查文件内容。
- 限制：最多 4 个文件，单个文件最大 10MB，附件总大小最大 14MB；文本文件单个建议不超过 1MB。
- 当前不直接解析 Word（DOC/DOCX）、Excel（XLS/XLSX）或 PowerPoint（PPT/PPTX）。请先另存为 PDF，或导出为 CSV/TXT 后上传。
- 请求进度卡会显示当前阶段、实时耗时；文字流式回复会显示已接收字符数，Gemini 图片流式响应会在图片数据到达时更新状态。
- 图片生成接口不一定提供可计算的百分比。因此等待期间显示动态进度条与耗时，不显示虚构百分比；完成后显示本次总耗时。
- 上传文件和图片只在当前页面内存中暂存，成功发送后清除，不写入浏览器聊天历史。


## Key 额度查询与错误解释
- 在连接与模型设置的 API Key 下方点击“查询用量”，会用当前 Key 请求 `GET /api/usage/token/`，读取 Key 的总额度、已用额度、剩余额度、是否无限及到期时间。
- 页面同时读取公开的 `GET /api/status` 额度展示配置，按站点配置换算为 USD、CNY、自定义货币或额度点数；若换算设置不可用，则显示原始额度点数。
- 若 New API Key 开启了“允许查询用户额度”，返回中还会额外显示账户级剩余额度与已用额度；这与单个 Key 的额度分开展示。
- 常见错误会提供中文解释，例如安全审核拦截、Key 无效、额度不足、请求频率限制、无可用渠道、权限不足和跨域/网络问题。
- 查询只读取当前 Key 对应的用量信息，不会将完整 API Key 发送到 GitHub 或写入仓库。

- Key 用量统一按人民币显示：额度点数 ÷ quota_per_unit × usd_exchange_rate。换算参数读取 New API 的 /api/status；该汇率是服务商配置值，不是实时市场汇率。若换算参数缺失，会显示“暂不可换算”，不会用猜测汇率计算。

- 若 `/api/status` 未返回人民币换算参数，可在 Key 用量管理中手动填写每美元额度点数和美元兑人民币汇率；设置保存在当前浏览器，不包含 API Key。服务端参数优先，手动值作为缺失时的备用。

## v17.0 屏幕助手
- 手机端：选择系统截图图片，预览后输入问题，交给支持视觉输入的模型分析。
- 电脑端：通过浏览器 Screen Capture API 主动授权共享屏幕；页面每 3 秒在本地抽取一帧，作为当前最新画面。
- 工作模式为被动问答：每 3 秒抽帧只更新本地内存，不会自动调用模型；只有点击“分析当前画面并提问”后才发送当前帧。
- 使用前请在连接与模型设置中选择“文字聊天（OpenAI 兼容）”模式，并选择支持视觉输入的模型。
- 屏幕截图和抽帧不写入 localStorage 或项目会话历史；发送时作为本条多模态消息附件使用。不要共享包含密码、支付信息或私人消息的屏幕。
- 电脑实时屏幕共享需要 HTTPS、支持 Screen Capture API 的桌面浏览器，以及每次由用户主动确认权限。移动端浏览器若不支持屏幕捕获，请使用系统截图上传。
- v17.0 暂不包含音频采集、自动主动讲解、后台监控或远程控制电脑。


## v17.0 手机屏幕助手

- 进入顶部「屏幕助手」工作区，在 Android 手机上先使用系统截图，再点击「从相册选择截图」载入图片。
- 可在截图预览后清除或替换图片；输入问题并点击「分析截图并提问」后，截图才会随问题发送给当前会话所选的视觉聊天模型。
- 截图问答使用现有 OpenAI 兼容 `/v1/chat/completions` 多模态格式。请在连接与模型设置中选择支持视觉输入的模型；图片生成模式和不支持图像输入的纯文本模型不可用于截图问答。
- 通过相册选择的截图仅保存在当前页面内存中；通过系统分享接收时，Service Worker 会短暂写入本机 IndexedDB 作为页面交接缓存，页面读取后立即删除。本地聊天历史保存问题与“附带截图”的文字标记，不保存图片本体。刷新页面或关闭页面后，尚未发送的截图会丢失。
- Android Chrome 已安装的 PWA 可通过系统相册/图片查看器的「分享」菜单将图片分享给 AI Studio。该入口使用 Web Share Target，由 Service Worker 将图片临时写入 IndexedDB，页面读取后立即删除；单张上限 12 MB。若系统分享菜单未出现 AI Studio，可先从相册选择截图；必要时更新或重新安装 PWA 以刷新系统分享目标注册。
- 手机浏览器网页不能直接静默读取其它应用的屏幕。本版本不运行屏幕录制、不自动轮询，也不会每 3 秒向模型发送画面。电脑实时屏幕共享暂不包含在 v17.0。
