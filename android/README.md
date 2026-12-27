# AI Studio 安卓体验版

应用与同一提交中的网页共用前端。浏览器页面使用 GitHub Pages 地址，应用将打包的资源映射到独立的本机 HTTPS 来源。首次打开无需加载 GitHub。模型调用、模型列表、余额和远端媒体需要联网。Android 8.0 是最低安装版本，建议使用已更新的 Android System WebView。

## 本地构建

准备 Python 3、JDK 17 或 21、Android SDK Platform 36 和 Build Tools 36.0.0。准备自己的 PKCS12 签名库和密码文件，放在仓库目录外。脚本从项目根目录运行，读取下面三个变量。

```sh
export ANDROID_HOME="$HOME/Android/Sdk"
export STUDIO_KEYSTORE="$HOME/.private/studio.p12"
export STUDIO_PASSWORD_FILE="$HOME/.private/studio-password"
bash android/build.sh
sha256sum -c AI-Studio-20.0.apk.sha256
```

构建会重新生成 APK 和校验文件。自签名构建与已发布体验版的签名不同，请在独立模拟器中测试。更新已安装版本时需要沿用原签名并递增 AndroidManifest.xml 中的 versionCode。不要把签名库、签名密码或服务商密钥放进仓库。

## 设备交互

- 启动器支持对话、图片、视频、识屏快捷方式。分享文字、图片、PDF 或新版 Office 文档时先选择用途，加入草稿后由用户主动发送。应用不会后台截屏。
- 系统分享一次最多转交 10 份素材、共 64 MB。接收端还会按当前模型和工作区检查大小与格式。文件只读取系统提供访问权的内容地址，应用内部用随机的单次路径读取。取消或接收完毕会清理本次引用。
- 选择附件和保存使用系统文件选择器。导出先选位置，再按 128 KiB 分块写入。只申请联网权限。外部 HTTPS 网页在浏览器打开。
- 代码只向内置首页传递消息端口。应用不启用网页 Service Worker，禁止明文流量、通用文件访问、系统备份及设备数据迁移。浏览器和应用分别保存设置。请使用「资料与备份」手动迁移。
- 若系统回收渲染进程，应用会提示重新打开或进入网页版。不会自动重发计费请求。草稿和本次附件可能需要重新选择。

## 发布检查

在仓库根目录运行 `python test_workspace.py`。脚本读取实际安装包内资源，在 Chromium 中模拟系统消息，检查分享、草稿、迁移和文件保存。其他功能测试见根目录说明。提交前还应检查真实设备的启动、文件选择、分享、返回手势和媒体播放。
