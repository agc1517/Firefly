const sections = [
	[
		"site",
		"站点与文章",
		"siteConfig",
		[
			"siteConfig",
			["SITE_LANG", "resolveSiteLang"],
			["pages", "resolvePageToggles"],
		],
	],
	["profile", "作者资料与社交链接", "profileConfig", ["profileConfig"]],
	[
		"wallpaper",
		"壁纸、横幅与动效",
		"backgroundWallpaper",
		["backgroundWallpaper"],
	],
	[
		"navbar",
		"导航栏与搜索",
		"navBarConfig",
		["LinkPresets", "navBarSearchConfig"],
	],
	["sidebar", "侧边栏与小组件", "sidebarConfig", ["sidebarLayoutConfig"]],
	[
		"display",
		"访客视图设置",
		"displaySettingsConfig",
		[["displaySettingsConfig", "resolveDisplaySettingsConfig"]],
	],
	["gallery", "相册", "galleryConfig", ["galleryConfig"]],
	[
		"booknav",
		"书签导航",
		"booknavConfig",
		["booknavPageConfig", "booknavConfig"],
	],
	[
		"friends",
		"友链页面",
		"friendsConfig",
		["friendsPageConfig", "friendsConfig", "friendsExchangeConfig"],
	],
	["dynamic", "说说页面", "dynamicConfig", ["dynamicConfig"]],
	["announcement", "站点公告", "announcementConfig", ["announcementConfig"]],
	["music", "音乐播放器", "musicConfig", ["musicPlayerConfig"]],
	["comments", "评论系统", "commentConfig", ["commentConfig"]],
	["analytics", "站点统计", "analyticsConfig", ["analyticsConfig"]],
	["sponsor", "打赏", "sponsorConfig", ["sponsorConfig"]],
	["license", "版权协议", "licenseConfig", ["licenseConfig"]],
	["cover", "文章封面", "coverImageConfig", ["coverImageConfig"]],
	["font", "字体", "fontConfig", ["fontConfig", "fontsList"]],
	["effects", "樱花特效", "effectsConfig", ["sakuraConfig"]],
	[
		"character",
		"看板娘",
		"pioConfig",
		["spineModelConfig", "live2dWidgetConfig"],
	],
	["code", "代码块", "expressiveCodeConfig", ["expressiveCodeConfig"]],
	["mermaid", "Mermaid 图表", "mermaidConfig", ["mermaidConfig"]],
	["plantuml", "PlantUML 图表", "plantumlConfig", ["plantumlConfig"]],
];

export const advancedGroups = Object.fromEntries(
	sections.map(([id, name, file, targets]) => [
		`advanced-${id}`,
		{ name, file, targets },
	]),
);
export const configModules = Object.entries(advancedGroups).map(
	([id, { name, file }]) => ({ id, name, file: `${file}.ts` }),
);

export function privateField(key) {
	return /__proto__|^prototype$|^constructor$|password|secret|token|cookie|^auth$|authorization|apikey/i.test(
		key,
	);
}
