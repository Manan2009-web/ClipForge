import { readFile, stat } from "fs/promises";
import { join } from "path";
import { z } from "zod";
import { createFfmpegCommand } from "../lib/ffmpeg.js";
import { logger } from "../lib/logger.js";
import { createGeminiFileManager, generateGeminiText, parseGeminiJson } from "./gemini.js";

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

const transcriptResponseSchema = z.object({
  segments: z.array(
    z.object({
      start: z.number().min(0),
      end: z.number().min(0),
      text: z.string().min(1),
    }),
  ),
});

function parseTimestampToSeconds(raw: string): number {
  const cleaned = raw.trim().replace(",", ".");
  const parts = cleaned.split(":");
  if (parts.length === 3) {
    return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2]);
  }
  if (parts.length === 2) {
    return Number(parts[0]) * 60 + Number(parts[1]);
  }
  return Number(cleaned) || 0;
}

/**
 * Parses SRT or VTT subtitle text into clean, deduplicated timestamped segments.
 */
export function parseSubtitleFileContent(content: string): TranscriptSegment[] {
  const normalized = content
    .replace(/\r\n/g, "\n")
    .replace(/^WEBVTT[\s\S]*?\n\n/, "");

  const blocks = normalized.split(/\n{2,}/);
  const segments: TranscriptSegment[] = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timeLineIndex = lines.findIndex((l) => l.includes("-->"));
    if (timeLineIndex === -1) continue;

    const timeLine = lines[timeLineIndex];
    if (!timeLine) continue;

    const [startRaw, endRawWithMeta] = timeLine.split("-->");
    if (!startRaw || !endRawWithMeta) continue;
    const endRaw = endRawWithMeta.trim().split(/\s+/)[0] ?? endRawWithMeta;

    const start = parseTimestampToSeconds(startRaw);
    const end = parseTimestampToSeconds(endRaw);
    const text = lines
      .slice(timeLineIndex + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!text || end <= start) continue;

    const prev = segments[segments.length - 1];
    // Auto-generated YouTube captions often repeat the previous line as a rolling window
    if (prev && prev.text === text && start - prev.end < 1.5) {
      prev.end = Math.max(prev.end, end);
      continue;
    }

    segments.push({ start, end, text });
  }

  return segments;
}

async function extractMonoAudioMp3(videoPath: string, outPath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    createFfmpegCommand(videoPath)
      .noVideo()
      .audioChannels(1)
      .audioFrequency(16000)
      .audioBitrate("64k")
      .format("mp3")
      .on("end", () => resolve())
      .on("error", (err: Error) => reject(err))
      .save(outPath);
  });
}

/**
 * Transcribes the source using downloaded YouTube captions when available,
 * otherwise extracts compressed audio and transcribes via Gemini.
 * Optionally translates segments into the target subtitle language.
 */
export async function transcribeSource(options: {
  videoPath: string;
  subtitlePath: string | null;
  workDir: string;
  sourceLanguage: string;
  translateTo: string;
}): Promise<TranscriptSegment[]> {
  let segments: TranscriptSegment[] = [];

  if (options.subtitlePath) {
    try {
      const rawSubs = await readFile(options.subtitlePath, "utf8");
      segments = parseSubtitleFileContent(rawSubs);
      logger.info({ segmentCount: segments.length }, "Parsed YouTube caption track");
    } catch (err) {
      logger.warn({ err }, "Failed to parse downloaded captions; falling back to Gemini audio");
    }
  }

  if (segments.length === 0) {
    const audioPath = join(options.workDir, "audio-16k.mp3");
    await extractMonoAudioMp3(options.videoPath, audioPath);
    const audioStats = await stat(audioPath);

    const prompt = `Transcribe this audio track in ${options.sourceLanguage} into timestamped segments suitable for short-form video captions.
Return ONLY valid JSON matching:
{
  "segments": [
    { "start": 0.0, "end": 3.2, "text": "..." }
  ]
}
Keep segments concise (1 to 10 words each when possible) with accurate start and end times in seconds.`;

    if (audioStats.size <= 4 * 1024 * 1024) {
      const audioBytes = await readFile(audioPath);
      const rawJson = await generateGeminiText(
        [
          {
            inlineData: {
              mimeType: "audio/mp3",
              data: audioBytes.toString("base64"),
            },
          },
          { text: prompt },
        ],
        { responseMimeType: "application/json", temperature: 0.1 },
      );
      const parsed = transcriptResponseSchema.parse(parseGeminiJson(rawJson));
      segments = parsed.segments;
    } else {
      const fileManager = createGeminiFileManager();
      const uploaded = await fileManager.uploadFile(audioPath, {
        mimeType: "audio/mp3",
        displayName: "clipforge-audio",
      });
      try {
        const rawJson = await generateGeminiText(
          [
            {
              fileData: {
                mimeType: uploaded.file.mimeType,
                fileUri: uploaded.file.uri,
              },
            },
            { text: prompt },
          ],
          { responseMimeType: "application/json", temperature: 0.1 },
        );
        const parsed = transcriptResponseSchema.parse(parseGeminiJson(rawJson));
        segments = parsed.segments;
      } finally {
        await fileManager.deleteFile(uploaded.file.name).catch(() => undefined);
      }
    }
  }

  if (
    segments.length > 0 &&
    options.translateTo &&
    options.translateTo.toLowerCase() !== "none" &&
    options.translateTo.toLowerCase() !== options.sourceLanguage.toLowerCase()
  ) {
    segments = await translateSegments(segments, options.translateTo);
  }

  return segments;
}

async function translateSegments(
  segments: TranscriptSegment[],
  targetLanguage: string,
): Promise<TranscriptSegment[]> {
  // Batch in chunks of 80 segments so large transcripts stay reliable
  const translated: TranscriptSegment[] = [];
  const chunkSize = 80;

  for (let i = 0; i < segments.length; i += chunkSize) {
    const chunk = segments.slice(i, i + chunkSize);
    const prompt = `Translate the "text" field of each segment below naturally into ${targetLanguage}, keeping start and end timestamps identical.
Return ONLY valid JSON: { "segments": [ { "start": number, "end": number, "text": string } ] }.
Input:
${JSON.stringify({ segments: chunk })}`;

    const raw = await generateGeminiText([{ text: prompt }], {
      responseMimeType: "application/json",
      temperature: 0.2,
    });
    const parsed = transcriptResponseSchema.safeParse(parseGeminiJson(raw));
    if (parsed.success && parsed.data.segments.length > 0) {
      translated.push(...parsed.data.segments);
    } else {
      translated.push(...chunk);
    }
  }

  return translated;
}
