import { z } from "zod";
import {
  geminiHighlightsResponseSchema,
  type GeminiMoment,
  type JobSettings,
} from "../schemas/job.js";
import { generateGeminiText, parseGeminiJson } from "./gemini.js";
import type { TranscriptSegment } from "./transcriber.js";

function formatTranscriptForPrompt(segments: TranscriptSegment[]): string {
  // Trim very long transcripts evenly to stay comfortably within context limits
  const maxLines = 600;
  const step = segments.length > maxLines ? Math.ceil(segments.length / maxLines) : 1;
  const lines: string[] = [];

  for (let i = 0; i < segments.length; i += step) {
    const seg = segments[i];
    if (seg) {
      lines.push(`[${seg.start.toFixed(1)}s - ${seg.end.toFixed(1)}s] ${seg.text}`);
    }
  }

  return lines.join("\n");
}

function getDurationRange(clipLength: JobSettings["clipLength"]): {
  minS: number;
  maxS: number;
  label: string;
} {
  if (clipLength === "auto") {
    return { minS: 15, maxS: 75, label: "15 to 75 seconds (pick natural pacing)" };
  }
  const target = Number(clipLength);
  return {
    minS: Math.max(8, Math.round(target * 0.7)),
    maxS: Math.min(180, Math.round(target * 1.25)),
    label: `roughly ${target} seconds`,
  };
}

/**
 * Selects the strongest clip moments and generates titles, description, hashtags, and hook via Gemini.
 */
export async function detectHighlights(options: {
  title: string;
  durationS: number;
  transcript: TranscriptSegment[];
  settings: JobSettings;
}): Promise<GeminiMoment[]> {
  const effectiveDuration = Math.max(
    options.durationS,
    options.transcript[options.transcript.length - 1]?.end ?? 60,
  );

  const requestedCount =
    options.settings.clipCount === "auto"
      ? Math.max(1, Math.min(8, Math.floor(effectiveDuration / 90) || 3))
      : options.settings.clipCount;

  const lengthRange = getDurationRange(options.settings.clipLength);
  const toneInstruction =
    options.settings.tone === "auto"
      ? "Match the natural energy of the strongest moments."
      : `Prioritize moments with a ${options.settings.tone} tone.`;

  const transcriptBlock = formatTranscriptForPrompt(options.transcript);

  const prompt = `You are an expert short-form video editor turning a YouTube video into vertical clips.

Video title: "${options.title}"
Total duration: ${Math.round(effectiveDuration)} seconds
Requested clips: ${requestedCount} (or fewer if the video is too short for ${requestedCount} distinct non-overlapping clips)
Target clip duration: ${lengthRange.label}
Tone preference: ${toneInstruction}

Transcript:
${transcriptBlock || "(No spoken words detected — choose engaging sequential segments across the video.)"}

Return ONLY valid JSON with this exact shape:
{
  "moments": [
    {
      "start": 12.5,
      "end": 44.0,
      "score": 88,
      "reason": "One concise sentence explaining why this moment holds attention.",
      "titles": ["Title option 1 (<=70 chars)", "Title option 2", "Title option 3"],
      "description": "2-3 clear sentences summarizing the clip for Shorts/Reels viewers.",
      "hashtags": ["topic", "shorts", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9", "tag10"],
      "hook": "Short opening hook line (<=100 chars)"
    }
  ]
}

Rules:
- start and end must be in seconds within [0, ${Math.round(effectiveDuration)}].
- Each clip must be between ${Math.min(lengthRange.minS, Math.floor(effectiveDuration))}s and ${Math.min(lengthRange.maxS, Math.ceil(effectiveDuration))}s.
- Avoid overlapping clips.
- Give each clip 3 distinct title options and 10 relevant hashtags (without # prefix).`;

  const rawJson = await generateGeminiText([{ text: prompt }], {
    responseMimeType: "application/json",
    temperature: 0.35,
  });

  const parsed = geminiHighlightsResponseSchema.parse(parseGeminiJson(rawJson));

  // Clamp and normalize every moment safely
  return parsed.moments.slice(0, requestedCount).map((m) => {
    const start = Math.max(0, Math.min(m.start, Math.max(0, effectiveDuration - 5)));
    const rawEnd = Math.min(effectiveDuration, Math.max(start + 5, m.end));
    const end = Math.min(effectiveDuration, Math.max(start + 4, rawEnd));

    const titles = [...m.titles];
    while (titles.length < 3) {
      titles.push(titles[0] ?? options.title.slice(0, 70));
    }

    const hashtags = m.hashtags
      .map((h) => h.replace(/^#/, "").trim().replace(/\s+/g, ""))
      .filter(Boolean)
      .slice(0, 10);

    return {
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      score: Math.max(0, Math.min(100, Math.round(m.score))),
      reason: m.reason.trim(),
      titles: titles.slice(0, 3),
      description: m.description.trim(),
      hashtags,
      hook: m.hook.trim(),
    };
  });
}

const regeneratedMetaSchema = z.object({
  titles: z.array(z.string().min(1).max(120)).min(3).max(3),
  description: z.string().min(1).max(3000),
  hashtags: z.array(z.string().min(1).max(60)).min(5).max(12),
  hook: z.string().min(1).max(300),
});

/**
 * Regenerates titles, description, hashtags, and hook for an existing clip (Phase 3).
 */
export async function regenerateClipMetadata(options: {
  sourceTitle: string;
  currentTitle: string | null;
  currentDescription: string;
  reason: string;
  tone?: string;
}): Promise<z.infer<typeof regeneratedMetaSchema>> {
  const prompt = `Write fresh, high-clarity short-form video metadata for this clip.

Source video: "${options.sourceTitle}"
Clip reason / summary: "${options.reason}"
Previous title: "${options.currentTitle ?? ""}"
Previous description: "${options.currentDescription}"
Tone hint: "${options.tone ?? "engaging, clear, no clickbait hype"}"

Return ONLY valid JSON:
{
  "titles": ["Option 1", "Option 2", "Option 3"],
  "description": "Fresh 2-3 sentence caption",
  "hashtags": ["tag1", "tag2", "tag3", "tag4", "tag5", "tag6", "tag7", "tag8", "tag9", "tag10"],
  "hook": "Opening hook line"
}`;

  const rawJson = await generateGeminiText([{ text: prompt }], {
    responseMimeType: "application/json",
    temperature: 0.65,
  });

  const parsed = regeneratedMetaSchema.parse(parseGeminiJson(rawJson));
  return {
    ...parsed,
    hashtags: parsed.hashtags.map((h) => h.replace(/^#/, "").trim()).filter(Boolean),
  };
}
