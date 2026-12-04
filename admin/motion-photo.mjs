import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
	copyFile,
	mkdir,
	mkdtemp,
	readdir,
	rename,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

const exec = promisify(execFile);
const jpegEnd = Buffer.from([0xff, 0xd9]);
const photoBrands = new Set([
	"avif",
	"avis",
	"heic",
	"heix",
	"hevc",
	"hevx",
	"mif1",
	"msf1",
]);
const movieBoxes = new Set([
	"ftyp",
	"moov",
	"mdat",
	"free",
	"skip",
	"wide",
	"uuid",
	"moof",
	"styp",
	"mfra",
	"sidx",
	"prft",
	"emsg",
]);
const videoInput = ["-protocol_whitelist", "file,pipe", "-f", "mov"];
const maxPixels = 40_000_000;

export const motionPhotoLimit = 32 * 1024 * 1024;
export const motionPhotoId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export class MotionPhotoError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

function readBox(data, offset, limit) {
	if (offset + 8 > limit) return null;
	let size = data.readUInt32BE(offset);
	let header = 8;
	if (size === 1) {
		header = 16;
		if (offset + header > limit) return null;
		const extendedSize = data.readBigUInt64BE(offset + 8);
		if (extendedSize > BigInt(limit - offset)) return null;
		size = Number(extendedSize);
	}
	if (size === 0) size = limit - offset;
	if (size < header || offset + size > limit) return null;
	return {
		type: data.toString("latin1", offset + 4, offset + 8),
		payload: offset + header,
		end: offset + size,
	};
}

function readMovie(data, offset, limit) {
	const first = readBox(data, offset, limit);
	if (first?.type !== "ftyp" || first.end - first.payload < 8) return null;
	let end = first.end;
	let hasMetadata = false;
	let hasMedia = false;
	for (let count = 0; count < 512 && end < limit; count++) {
		const box = readBox(data, end, limit);
		if (!box || !movieBoxes.has(box.type) || box.type === "ftyp") break;
		hasMetadata ||= box.type === "moov";
		hasMedia ||= box.type === "mdat";
		end = box.end;
	}
	return hasMetadata && hasMedia ? data.subarray(offset, end) : null;
}

export function splitMotionPhoto(data) {
	if (data[0] === 0xff && data[1] === 0xd8) {
		// JPEG motion photos keep the movie after the still, sometimes with a
		// vendor marker before it and an index after the final movie box.
		let marker = data.indexOf("ftyp", 6);
		for (let count = 0; marker !== -1 && count < 256; count++) {
			const offset = marker - 4;
			const movie = readMovie(data, offset, data.length);
			if (movie) {
				const end = data.lastIndexOf(jpegEnd, offset - 2);
				if (end >= 2)
					return { cover: data.subarray(0, end + 2), movie, format: "jpeg" };
			}
			marker = data.indexOf("ftyp", marker + 4);
		}
	} else {
		const first = readBox(data, 0, data.length);
		if (first?.type === "ftyp" && first.end - first.payload >= 8) {
			const brand = data.toString("latin1", first.payload, first.payload + 4);
			if (photoBrands.has(brand)) {
				let offset = first.end;
				for (let count = 0; count < 512 && offset < data.length; count++) {
					const box = readBox(data, offset, data.length);
					if (!box) break;
					if (box.type === "mpvd") {
						const movie = readMovie(data, box.payload, box.end);
						if (movie)
							return { cover: data.subarray(0, offset), movie, format: "heif" };
					}
					offset = box.end;
				}
			}
		}
	}
	throw new MotionPhotoError(
		400,
		"没有找到实况视频。请从系统文件选择相机原片，避免使用只保留静态图的副本。",
	);
}

async function run(command, args) {
	try {
		return await exec(command, args, {
			timeout: 60_000,
			windowsHide: true,
			maxBuffer: 256_000,
		});
	} catch (error) {
		if (error.code === "ENOENT")
			throw new MotionPhotoError(
				503,
				`服务器缺少 ${command}，暂时无法处理实况照片。`,
			);
		throw new MotionPhotoError(
			422,
			"无法读取实况照片中的影像，请选择相机原片。",
		);
	}
}

async function renderCover(cover, format, folder, target) {
	const prepare = (source) =>
		sharp(source, { limitInputPixels: maxPixels })
			.rotate()
			.resize({
				width: 1600,
				height: 1600,
				fit: "inside",
				withoutEnlargement: true,
			})
			.jpeg({ quality: 88 })
			.toFile(target);
	try {
		await prepare(cover);
		return;
	} catch {
		if (format !== "heif")
			throw new MotionPhotoError(422, "无法读取实况照片的封面。");
	}
	const original = path.join(folder, "still.heic");
	const decoded = path.join(folder, "decoded.jpg");
	await writeFile(original, cover);
	await run("heif-convert", [original, decoded]);
	try {
		const outputs = await readdir(folder);
		const image = outputs.includes("decoded.jpg")
			? "decoded.jpg"
			: outputs.sort().find((name) => /^decoded-\d+\.jpg$/.test(name));
		if (!image) throw new Error("Missing decoded cover");
		await prepare(path.join(folder, image));
	} catch {
		throw new MotionPhotoError(422, "无法读取实况照片的封面。");
	}
}

async function renderVideo(movie, folder, target) {
	const original = path.join(folder, "original.mp4");
	await writeFile(original, movie);
	const { stdout } = await run("ffprobe", [
		"-v",
		"error",
		...videoInput,
		"-select_streams",
		"V:0",
		"-show_entries",
		"stream=width,height:format=duration",
		"-of",
		"json",
		original,
	]);
	const probe = JSON.parse(stdout);
	const stream = probe.streams?.[0];
	const duration = Number(probe.format?.duration);
	if (
		!stream?.width ||
		!stream.height ||
		stream.width * stream.height > maxPixels ||
		!Number.isFinite(duration) ||
		duration <= 0 ||
		duration > 15
	) {
		throw new MotionPhotoError(
			422,
			"实况片段必须是有效视频且时长不超过 15 秒。",
		);
	}
	await run("ffmpeg", [
		"-nostdin",
		"-v",
		"error",
		"-threads",
		"2",
		...videoInput,
		"-i",
		original,
		"-map",
		"0:V:0",
		"-map",
		"0:a:0?",
		"-map_metadata",
		"-1",
		"-map_chapters",
		"-1",
		"-vf",
		"scale=w='min(iw,1280)':h='min(ih,1280)':force_original_aspect_ratio=decrease:force_divisible_by=2",
		"-c:v",
		"libx264",
		"-preset",
		"fast",
		"-threads",
		"2",
		"-pix_fmt",
		"yuv420p",
		"-c:a",
		"aac",
		"-b:a",
		"128k",
		"-movflags",
		"+faststart",
		target,
	]);
}

export async function writeMotionPhoto(folder, data) {
	const { cover, movie, format } = splitMotionPhoto(data);
	const work = await mkdtemp(path.join(tmpdir(), "firefly-motion-"));
	const id = randomUUID();
	const staged = path.join(folder, `.${id}`);
	try {
		const still = path.join(work, "cover.jpg");
		const clip = path.join(work, "clip.mp4");
		await renderCover(cover, format, work, still);
		await renderVideo(movie, work, clip);
		await mkdir(staged);
		await copyFile(still, path.join(staged, "cover.jpg"));
		await copyFile(clip, path.join(staged, "clip.mp4"));
		await rename(staged, path.join(folder, id));
		return { id, url: `/assets/motion-photos/${id}/cover.jpg` };
	} finally {
		await rm(staged, { recursive: true, force: true }).catch(console.error);
		await rm(work, { recursive: true, force: true }).catch(console.error);
	}
}
