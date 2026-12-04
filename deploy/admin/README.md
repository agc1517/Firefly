# Firefly 云服务器 Docker 部署

## 发布文件

| 文件 | 用途 |
| --- | --- |
| `compose.admin.yaml` | 启动管理后台和 Caddy，挂载项目目录及数据卷 |
| `deploy/admin/Dockerfile` | 构建后台镜像，含 Node.js 24 和项目的 pnpm 启动环境 |
| `deploy/admin/Caddyfile` | 提供博客静态文件，代理独立的后台域名，并为两个域名启用 HTTPS |
| `deploy/admin/.env.example` | 域名、管理密码和运行用户的配置模板 |

## 1. 准备服务器和域名

在 Linux 云服务器安装 Docker Engine 和 Docker Compose 插件，确认 `docker compose version` 可用。使用能够执行 Docker 命令的普通用户保存项目文件。

为博客域名和后台域名配置 DNS，将它们指向服务器公网 IP。示例使用 `blog.yosora.wang` 和 `admin.yosora.wang`。在云安全组和主机防火墙放行 TCP 80、443，并确认这两个端口可由 Compose 中的 Caddy 使用。Caddy 会为指向服务器的域名申请和续期 HTTPS 证书。[Caddy 自动 HTTPS 文档](https://caddyserver.com/docs/automatic-https)

## 2. 获取代码并配置

```sh
git clone https://github.com/agc1517/Firefly.git
cd Firefly
cp deploy/admin/.env.example deploy/admin/.env
chmod 600 deploy/admin/.env
nano deploy/admin/.env
```

| 环境变量 | 填写内容 |
| --- | --- |
| `FIREFLY_BLOG_DOMAIN` | 博客公开域名 |
| `FIREFLY_ADMIN_DOMAIN` | 后台专用域名，和博客域名分开填写 |
| `FIREFLY_ADMIN_PASSWORD` | 独立管理密码，至少 8 个字符。可用 `openssl rand -base64 6` 生成 8 个字符 |
| `FIREFLY_UID`、`FIREFLY_GID` | 可选，默认 `1000:1000`。仓库属于其他普通用户时，填写对应的 `id -u` 和 `id -g` 输出 |

域名字段填写域名本身。后台进程需要对项目目录、内容和素材目录有写权限。`deploy/admin/.env` 由 Compose 读取，保存在服务器上。

## 3. 启动和首次发布

以下命令都在项目根目录执行。

```sh
docker compose --env-file deploy/admin/.env -f compose.admin.yaml config --quiet
docker compose --env-file deploy/admin/.env -f compose.admin.yaml up -d --build
docker compose --env-file deploy/admin/.env -f compose.admin.yaml logs -f admin
```

1. 首次启动会安装项目依赖。等日志出现 `Firefly Admin`，按 Ctrl+C 退出日志查看。
2. 在浏览器访问后台域名，例如 `https://admin.yosora.wang/`，使用配置中的管理密码登录。
3. 在「站点配置 → 站点信息」中把「站点地址」填写为完整的博客 HTTPS 地址，然后保存。
4. 进入「发布」并点击「开始发布」。日志显示「已发布」后，打开博客域名验证首页。

## 4. 日常更新和备份

在「音乐 → 本地歌单」上传音频时，后台会读取文件自带的曲名、艺术家、封面和歌词。没有曲名时使用文件名，缺失的封面和歌词留空。可在曲目中点击「上传封面图」，再保存配置。

在说说、文章编辑器或相册里，点「上传实况照片」并选择相机原片。后台会保留 JPEG 封面，把短视频转成网页可播放的 MP4。发布后可点封面下方的播放控件，原片有音轨时会一并保留。原片上限为 32 MB，视频最长 15 秒。新增的封面和视频保存在 `public/assets/motion-photos/`。

使用 Docker 时，按第 3 节重新构建后台镜像以安装实况照片所需依赖。直接运行 `pnpm admin` 时，确保系统可以执行 `ffmpeg`、`ffprobe` 和 `heif-convert`。

- 在后台保存配置、文章、说说、友链和素材，随后点击「发布」。后台自动运行 `pnpm build`。成功后 Caddy 切换到新的站点文件。如果构建失败，上一个成功版本继续对外服务。
- 源码和后台写入的文件保存在服务器上的项目目录。配置位于 `src/config/`，文章和说说位于 `src/content/`，素材位于 `public/`。发布产物保存在 `releases` 数据卷，Caddy 证书保存在 `caddy_data` 数据卷。
- 更新后台程序前，备份整个项目目录以及 Compose 数据卷。后台会在源码目录写入改动，更新代码时先用 `git status --short` 查看并保留这些内容。代码更新完成后，重新执行第 3 节的 `up -d --build` 命令。
- 停止服务时可用相同的 Compose 参数执行 `down`，数据卷会保留。

## 排查常见问题

```sh
docker compose --env-file deploy/admin/.env -f compose.admin.yaml ps
docker compose --env-file deploy/admin/.env -f compose.admin.yaml logs --tail=100 admin caddy
```

| 现象 | 检查位置 |
| --- | --- |
| 后台提示暂时不可用 | 查看 `admin` 日志，确认依赖安装完成及管理密码已配置 |
| 日志提示 `EACCES` | 检查项目文件归属，以及 `FIREFLY_UID`、`FIREFLY_GID` 是否匹配 |
| HTTPS 证书申请失败 | 检查两个域名的 DNS、80/443 端口和 Caddy 日志 |
| 博客提示尚未发布 | 进入后台完成第一次发布，失败详情在「发布」页查看 |

## 本地预览

在项目的 Node.js 环境中安装依赖后，运行 `pnpm admin` 并按终端提示输入至少 8 个字符的管理密码。用同一密码登录 `http://127.0.0.1:4322`。脚本启动时可以通过 `FIREFLY_ADMIN_PASSWORD` 环境变量提前设置密码。本地发布产物位于 `.firefly-publish/current/`。
