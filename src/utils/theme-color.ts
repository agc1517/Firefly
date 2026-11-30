import type { SiteConfig } from "@/types/siteConfig";

type Rgb = SiteConfig["themeColor"]["rgb"];

export function rgbToHex(rgb: Rgb): string {
	if (
		!Array.isArray(rgb) ||
		rgb.length !== 3 ||
		rgb.some(
			(channel) => !Number.isInteger(channel) || channel < 0 || channel > 255,
		)
	) {
		throw new RangeError(
			"siteConfig.themeColor.rgb requires three integers from 0 to 255",
		);
	}
	return `#${rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function tintRgb(rgb: Rgb, neutral: number, weight: number): string {
	const channels = rgb.map((channel) =>
		Math.round(channel * weight + neutral * (1 - weight)),
	);
	return `rgb(${channels.join(", ")})`;
}
