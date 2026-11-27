import { NextResponse } from "next/server";
import { GoogleGenAI, Type, Schema } from "@google/genai";
import {
  ParsedSyllabusResultSchema,
  parseRawTextToSchedule,
} from "@/lib/scheduler";

const geminiResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    calendarEvents: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: "YYYY-MM-DD（年省略時は2026）" },
          semester: { type: Type.STRING, enum: ["前期", "後期"] },
          category: {
            type: Type.STRING,
            enum: ["課題期限", "テスト日程", "オンデマンド日程"],
          },
          courseName: { type: Type.STRING },
          title: { type: Type.STRING },
        },
        required: ["date", "semester", "category", "courseName", "title"],
      },
    },
    timetableCourses: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          semester: { type: Type.STRING, enum: ["前期", "後期"] },
          day: { type: Type.STRING, enum: ["月", "火", "水", "木", "金"] },
          period: { type: Type.INTEGER },
          courseName: { type: Type.STRING },
          credits: { type: Type.INTEGER },
          gradingCriteria: { type: Type.STRING },
        },
        required: [
          "semester",
          "day",
          "period",
          "courseName",
          "credits",
          "gradingCriteria",
        ],
      },
    },
  },
  required: ["calendarEvents", "timetableCourses"],
};

// 候補モデル（上から順に高速トライ）
const MODEL_CANDIDATES = [
  "gemini-3.8-flash-lite",
  "gemini-3.8-flash",
  "gemini-2.0-flash",
];

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const rawText = typeof body?.rawText === "string" ? body.rawText.trim() : "";

    if (!rawText) {
      return NextResponse.json(
        { error: "解析するテキストが空です。" },
        { status: 400 }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (apiKey) {
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `以下のシラバスや連絡文から、カレンダー日程（課題期限・テスト日程・オンデマンド日程）と時間割情報（科目名・単位数・評価基準）を抽出してください。
- 年がない日付は2026年（YYYY-MM-DD）、4〜9月は前期、10〜3月は後期。
- 曜日・時限が不明な場合は月曜1限、単位数不明は2、評価基準不明は「シラバス記載の評価基準（要確認）」とする。
- 授業情報がない日程連絡のみの場合、timetableCoursesは空配列[]にする。

【入力】
${rawText}`;

      for (const modelName of MODEL_CANDIDATES) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000); // 1モデル5秒で即見切り

        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              responseMimeType: "application/json",
              responseSchema: geminiResponseSchema,
              temperature: 0.1,
              thinkingConfig: { thinkingBudget: 0 },
              abortSignal: controller.signal,
            },
          });
          clearTimeout(timeoutId);

          if (response.text) {
            const parsedJson = JSON.parse(response.text);
            const enrichedData = {
              calendarEvents: (parsedJson.calendarEvents ?? []).map(
                (ev: Record<string, unknown>, idx: number) => ({
                  ...ev,
                  id: `evt-${Date.now()}-${idx}`,
                })
              ),
              timetableCourses: (parsedJson.timetableCourses ?? []).map(
                (course: Record<string, unknown>, idx: number) => ({
                  ...course,
                  id: `course-${Date.now()}-${idx}`,
                })
              ),
            };
            const validated = ParsedSyllabusResultSchema.parse(enrichedData);
            return NextResponse.json({ ...validated, source: "gemini" });
          }
        } catch {
          clearTimeout(timeoutId);
          // 503混雑やタイムアウト時は即座に次のモデルへ
        }
      }
    }

    // すべてのAIモデルが混雑(503)中の場合でも、確実にローカル解析エンジンで仕分けを完了させる
    const fallbackResult = parseRawTextToSchedule(rawText);
    return NextResponse.json({ ...fallbackResult, source: "fallback" });
  } catch (error) {
    console.error("Parse Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "解析処理中にエラーが発生しました。",
      },
      { status: 500 }
    );
  }
}