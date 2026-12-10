import { GoogleGenerativeAI } from "@google/generative-ai";
import { GoogleAIFileManager } from "@google/generative-ai/server";
import { env } from "../lib/env.js";
import { AppError } from "../middleware/error.js";
import { logger } from "../lib/logger.js";

const MODEL_CANDIDATES = ["gemini-2.0-flash", "gemini-1.5-flash"] as const;

export function requireGeminiKey(): string {
  const key = env.GEMINI_API_KEY?.trim();
  if (!key || key === "your-gemini-api-key") {
    throw new AppError(
      400,
      "GEMINI_API_KEY is missing. Add a valid Gemini API key in apps/api/.env to transcribe videos and detect highlights.",
      "GEMINI_KEY_MISSING",
    );
  }
  return key;
}

export function createGeminiClient(): GoogleGenerativeAI {
  return new GoogleGenerativeAI(requireGeminiKey());
}

export function createGeminiFileManager(): GoogleAIFileManager {
  return new GoogleAIFileManager(requireGeminiKey());
}

/**
 * Generates text/JSON from Gemini trying primary flash model and falling back cleanly if unavailable.
 */
export async function generateGeminiText(
  parts: Parameters<ReturnType<GoogleGenerativeAI["getGenerativeModel"]>["generateContent"]>[0],
  options: { responseMimeType?: "application/json" | "text/plain"; temperature?: number } = {},
): Promise<string> {
  const genAI = createGeminiClient();
  let lastError: unknown;

  for (const modelName of MODEL_CANDIDATES) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          temperature: options.temperature ?? 0.3,
          ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
        },
      });
      const result = await model.generateContent(parts);
      const text = result.response.text();
      if (text) return text;
    } catch (err) {
      lastError = err;
      logger.warn({ err, modelName }, "Gemini model call failed, checking fallback");
    }
  }

  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  throw new AppError(502, `Gemini API error: ${msg.slice(0, 260)}`, "GEMINI_API_ERROR");
}

/**
 * Extracts valid JSON from Gemini output even if wrapped in markdown code fences.
 */
export function parseGeminiJson(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  return JSON.parse(candidate) as unknown;
}
