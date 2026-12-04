import { parseBuffer, selectCover, TimestampFormat } from "music-metadata";
import sharp from "sharp";

function fieldText(value) {
	return typeof value === "string" ? value.trim() : "";
}

function toLrc(texts) {
	return texts
		.filter(
			({ timestamp, text }) =>
				Number.isInteger(timestamp) && timestamp >= 0 && fieldText(text),
		)
		.map(({ timestamp, text }) => {
			const minutes = String(Math.floor(timestamp / 60_000)).padStart(2, "0");
			const seconds = String(Math.floor(timestamp / 1000) % 60).padStart(
				2,
				"0",
			);
			const milliseconds = String(timestamp % 1000).padStart(3, "0");
			return `[${minutes}:${seconds}.${milliseconds}]${text.trim().replace(/\r?\n/g, " ")}`;
		})
		.join("\n");
}

function embeddedLyrics(tags) {
	let plain = "";
	for (const tag of tags ?? []) {
		const text = fieldText(tag.text).replace(/\r\n?/g, "\n");
		if (/^\s*\[\d+:\d{2}(?:\.\d{1,3})?\]/m.test(text)) return text;
		if (tag.timeStampFormat === TimestampFormat.milliseconds) {
			const synced = toLrc(tag.syncText ?? []);
			if (synced) return synced;
		}
		plain ||=
			text ||
			(tag.syncText ?? [])
				.map(({ text }) => fieldText(text))
				.filter(Boolean)
				.join("\n");
	}
	return plain;
}

export async function readMusicTags(content, path) {
	const file = { path, size: content.length };
	const parsed = await parseBuffer(content, file).catch(() =>
		parseBuffer(content, file, { skipCovers: true }).catch(() => null),
	);
	const tags = parsed?.common;
	if (!tags) return { title: "", artist: "", lyrics: "", cover: null };
	const customLyrics = Object.values(parsed.native ?? {})
		.flat()
		.filter(({ id, value }) =>
			typeof value === "string" && /^(?:TXXX:)?(?:UNSYNCED ?|SYNCED ?)?LYRICS$/i.test(id),
		)
		.map(({ value }) => ({ text: value }));
	const picture = selectCover(tags.picture);
	const cover = picture?.data?.length
		? await sharp(picture.data, { limitInputPixels: 40_000_000 })
				.rotate()
				.resize({
					width: 1200,
					height: 1200,
					fit: "inside",
					withoutEnlargement: true,
				})
				.webp({ quality: 88 })
				.toBuffer()
				.catch(() => null)
		: null;
	return {
		title: fieldText(tags.title).replace(/\s+/g, " ").slice(0, 500),
		artist: (
			tags.artists?.map(fieldText).filter(Boolean).join(" / ") ||
			fieldText(tags.artist)
		)
			.replace(/\s+/g, " ")
			.slice(0, 500),
		lyrics: embeddedLyrics([...(tags.lyrics ?? []), ...customLyrics]),
		cover,
	};
}
