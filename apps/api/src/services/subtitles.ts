import { writeFile } from "fs/promises";
import type { JobSettings } from "../schemas/job.js";
import type { TranscriptSegment } from "./transcriber.js";

function formatAssTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.floor((clamped - Math.floor(clamped)) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/\{/g, "(").replace(/\}/g, ")").trim();
}

function getAlignmentAndMargin(position: JobSettings["subtitles"]["position"]): {
  alignment: number;
  marginV: number;
} {
  switch (position) {
    case "top":
      return { alignment: 8, marginV: 110 };
    case "middle":
      return { alignment: 5, marginV: 20 };
    case "bottom":
    default:
      return { alignment: 2, marginV: 150 };
  }
}

function buildStyleLine(
  style: JobSettings["subtitles"]["style"],
  position: JobSettings["subtitles"]["position"],
): string {
  const { alignment, marginV } = getAlignmentAndMargin(position);

  // Colors in ASS are &HAABBGGRR (alpha, blue, green, red)
  // Amber accent #f59e0b -> BGR = 0B9EF5 -> &H000B9EF5
  switch (style) {
    case "minimal":
      return `Style: Default,Arial,44,&H00F2F4F8,&H000B9EF5,&H66000000,&H44000000,0,0,0,0,100,100,0,0,1,1.5,1,${alignment},48,48,${marginV},1`;
    case "boxed":
      return `Style: Default,Arial,48,&H00FFFFFF,&H000B9EF5,&H0010141C,&HCC0A0C10,1,0,0,0,100,100,0,0,3,14,0,${alignment},48,48,${marginV},1`;
    case "karaoke":
      return `Style: Default,Arial,54,&H000B9EF5,&H00FFFFFF,&H000A0C10,&H80000000,1,0,0,0,100,100,0,0,1,3.5,2,${alignment},48,48,${marginV},1`;
    case "bold":
    default:
      return `Style: Default,Arial,54,&H00FFFFFF,&H000B9EF5,&H000A0C10,&H80000000,1,0,0,0,100,100,0,0,1,3.5,2,${alignment},48,48,${marginV},1`;
  }
}

function formatKaraokeText(text: string, durationS: number): string {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const totalCs = Math.max(10, Math.round(durationS * 100));
  const perWordCs = Math.max(5, Math.floor(totalCs / words.length));
  return words.map((w) => `{\\kf${perWordCs}}${escapeAssText(w)}`).join(" ");
}

/**
 * Generates an .ass subtitle file for a clip window [clipStartS, clipEndS] with timestamps shifted to 0.
 * Returns true if at least one dialogue line was written.
 */
export async function writeClipAssSubtitles(options: {
  outPath: string;
  clipStartS: number;
  clipEndS: number;
  transcript: TranscriptSegment[];
  style: JobSettings["subtitles"]["style"];
  position: JobSettings["subtitles"]["position"];
  playResX: number;
  playResY: number;
}): Promise<boolean> {
  const relevant = options.transcript.filter(
    (seg) => seg.end > options.clipStartS && seg.start < options.clipEndS,
  );

  if (relevant.length === 0) return false;

  const styleLine = buildStyleLine(options.style, options.position);
  const events: string[] = [];

  for (const seg of relevant) {
    const relStart = Math.max(0, seg.start - options.clipStartS);
    const relEnd = Math.min(options.clipEndS - options.clipStartS, seg.end - options.clipStartS);
    if (relEnd - relStart < 0.15) continue;

    const lineText =
      options.style === "karaoke"
        ? formatKaraokeText(seg.text, relEnd - relStart)
        : escapeAssText(seg.text);

    if (!lineText) continue;

    events.push(
      `Dialogue: 0,${formatAssTime(relStart)},${formatAssTime(relEnd)},Default,,0,0,0,,${lineText}`,
    );
  }

  if (events.length === 0) return false;

  const assContent = `[Script Info]
Title: ClipForge Subtitles
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709
PlayResX: ${options.playResX}
PlayResY: ${options.playResY}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styleLine}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join("\n")}
`;

  await writeFile(options.outPath, assContent, "utf8");
  return true;
}
