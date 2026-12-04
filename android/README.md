# Blog管理

使用 Android 8.0 及以上版本。应用通过 HTTPS 加载 Firefly 管理后台和公开博客。登录后可编辑文章、导入 Markdown、选图上传和发布。

首次使用时，点「后台地址」，输入已部署的管理后台 HTTPS 地址。需要使用本仓库这次更新的后台，才能使用移动编辑布局、本地草稿和恢复发布状态。服务端设置参见 [管理后台部署说明](../deploy/admin/README.md)。

点顶部「博客」，或点管理后台里的「查看博客」，即可在 App 内打开公开站点。顶部「后台」可切回原来的管理页面。App 可以从后台读取公开站点地址，也可以在「博客」页通过「博客地址」手动设置。地址使用 HTTPS。访问外部网站的链接由系统浏览器打开。

在后台登录页点「保存密码并自动登录」，或从顶部「设置」进入「自动登录」，输入一次管理密码。登录成功后，App 为这个后台地址在手机上加密保存密码。会话失效时，App 会自动尝试重新登录。可以在同一设置中点「清除密码」关闭自动登录，后台的「退出登录」也会清除该地址保存的密码。

升级后台后，可以在文章、说说和相册中点击「上传实况照片」。从系统文件选择相机原片，保存后发布网站，访客即可点击播放。某些相册的分享副本只包含静态图，这种文件需要从相机目录重新选取原片。

编辑中的 Markdown 会保存到当前设备的 WebView 存储。已有文件的草稿从该文件内恢复，新建内容的草稿从栏目列表中的「继续本地草稿」打开。保存到服务器后，进入「发布」并确认构建所有已保存的变更。App 切到后台时，服务器会继续构建。

## 构建

安装 JDK 17 和 Android SDK 35（含 Build Tools 35.0.0），设置 `ANDROID_HOME` 或通过 Android Studio 配置 SDK。在仓库根目录执行：

```powershell
.\android\gradlew.bat -p android :app:assembleDebug
.\android\gradlew.bat -p android :app:assembleRelease :app:lintRelease
```

调试 APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。发布构建生成 `android/app/build/outputs/apk/release/app-release-unsigned.apk`，使用 Android SDK 的 `apksigner` 和自己的签名密钥签名后即可安装。覆盖安装后续版本需要沿用同一签名密钥。
