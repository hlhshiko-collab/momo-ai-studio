# AI Studio 安卓体验版

应用与同一提交中的网页共用前端。浏览器页面使用 GitHub Pages 地址，应用将打包的资源映射到独立的本机 HTTPS 来源。首次打开无需加载 GitHub。模型调用、模型列表、余额和远端媒体需要联网。Android 8.0 是最低安装版本，建议使用已更新的 Android System WebView。

## 本地构建

准备 Python 3、JDK 17 或 21、Android SDK Platform 36 和 Build Tools 36.0.0。准备自己的 PKCS12 签名库和密码文件，放在仓库目录外。脚本从项目根目录运行，读取下面三个变量。

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
export STUDIO_KEYSTORE="$HOME/.private/studio.p12"
export STUDIO_PASSWORD_FILE="$HOME/.private/studio-password"
bash android/build.sh
sha256sum -c AI-Studio-20.1.apk.sha256
```

构建会重新生成 APK 和校验文件。自签名构建与已发布体验版的签名不同，请在独立模拟器中测试。更新已安装版本时需要沿用原签名并递增 AndroidManifest.xml 中的 versionCode。不要把签名库、签名密码或服务商密钥放进仓库。

## 设备交互

- 启动器支持对话、图片、视频、识屏快捷方式。分享文字、图片、PDF 或新版 Office 文档时先选择用途，加入草稿后由用户主动发送。系统分享不会触发悬浮识屏。
- 系统分享一次最多转交 10 份素材、共 64 MB。接收端还会按当前模型和工作区检查大小与格式。文件只读取系统提供访问权的内容地址，应用内部用随机的单次路径读取。取消或接收完毕会清理本次引用。
- 选择附件和保存使用系统文件选择器。导出先选位置，再按 128 KiB 分块写入。外部 HTTPS 网页在浏览器打开。
- 代码只向内置首页传递消息端口。应用不启用网页 Service Worker，禁止明文流量、通用文件访问、系统备份及设备数据迁移。浏览器和应用分别保存设置。请使用「资料与备份」手动迁移。
- 若系统回收渲染进程，应用会提示重新打开或进入网页版。不会自动重发计费请求。草稿和本次附件可能需要重新选择。

## 悬浮识屏

- 通过「识屏 → 悬浮识屏 → 开启悬浮球」主动发起。应用使用系统悬浮窗权限、媒体投影前台服务和可选的通知权限。每次新会话重新取得 [MediaProjection 授权](https://developer.android.com/media/grow/media-projection)。不申请无障碍、麦克风或文件系统权限。
- 识屏会话在进程内持有所选节点、模型、问题与 Key。只允许 HTTPS，拒绝重定向，自定义 Momo 地址另行确认。凭证和投影令牌不序列化到服务启动参数，不从磁盘恢复授权。会话不含其他对话、草稿和附件。
- 每个会话只有一个虚拟显示。空闲时不挂接输出。用户点按时暂时收起自己的小窗，接收一帧后立即断开输出，长边最多 1920 像素。对明显空白画面给出提示。系统受保护的内容仍可能显示为局部黑块，不能依赖空白检测来遮盖隐私。
- 兼容聊天、Responses 和 Gemini 视觉对话协议，回答以纯文本显示。无自动重试，无小窗历史入库。不可依赖取消来撤回已发送的数据。锁屏、撤销投影、手动停止、移除任务时结束，服务不自动重启。
- 只在允许共享的页面测试。可在应用的「识屏 → 手动截图」中改为选图预览。桌面端浏览器共享流程独立。

## 发布检查

在仓库根目录运行 `python test_workspace.py`。脚本读取实际安装包内资源，在 Chromium 中模拟系统消息，检查分享、草稿、迁移和文件保存。其他功能测试见根目录说明。提交前还应检查真实设备的启动、文件选择、分享、返回手势和媒体播放。

独立测试包使用同一组识屏类、本地模拟回答和临时签名，不含联网权限，也不会合入发布包。在专用测试设备运行以下命令。每次生成独立临时签名，请用干净的测试设备或先移除旧的 readercheck 测试应用。

```sh
bash android/qa/build.sh /tmp/reader-check.apk
adb install /tmp/reader-check.apk
adb shell am start -n com.hlhshiko.studio.readercheck/com.hlhshiko.studio.StudioActivity
adb logcat -s ReaderQA
```

点 Test reader，确认系统授权后切到无隐私的测试画面。检查拖动、长按和收起不会发请求，每次轻点只出现一次 JPEG accepted。再次读取、旋转、更改共享范围和锁屏后检查状态与资源释放。这个测试包只用于验证原生路径，不测试网络或实际模型。
