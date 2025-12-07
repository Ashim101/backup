import { GenerativeModel, GoogleGenerativeAI } from "@google/generative-ai";
import logger from "./logger";

// Lazy initialization - only create when actually needed
let genAI: GoogleGenerativeAI | null = null;
let model: GenerativeModel | null = null;

function initializeGemini() {
  if (!genAI) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set in environment variables");
    }
    genAI = new GoogleGenerativeAI(apiKey);
    model = genAI.getGenerativeModel({
      model: "gemini-2.5-flash-lite",
    });
  }
  return model;
}

export async function solveCaptcha(
  base64Image: string,
  prompt?: string
): Promise<string | null> {

  const geminiModel = initializeGemini();

  const geminiPrompt = prompt || "Solve this captcha";

  logger.info(`Using Gemini prompt: ${geminiPrompt}`);


  const result = await geminiModel?.generateContent([
    {
      inlineData: {
        mimeType: "image/png",
        data: base64Image,
      },
    },


    geminiPrompt,
  ]);

  return result?.response.text().trim() || null;

}
