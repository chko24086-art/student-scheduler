import { NextResponse } from "next/server";
import { GoogleGenAI, Type, Schema } from "@google/genai";
import { AcademicCalendarResultSchema } from "@/lib/scheduler";

// Vercel サーバーレス関数の最大実行時間を60秒に延長（PDF 2ページ解析のタイムアウト防止）
export const maxDuration = 60;

const academicCalendarSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    periods: {
      type: Type.ARRAY,
      description: "前期・後期の授業開始日と終了日のリスト",
      items: {
        type: Type.OBJECT,
        properties: {
          semester: { type: Type.STRING, enum: ["前期", "後期"] },
          startDate: { type: Type.STRING, description: "YYYY-MM-DD形式" },
          endDate: { type: Type.STRING, description: "YYYY-MM-DD形式" },
        },
        required: ["semester", "startDate", "endDate"],
      },
    },
    holidays: {
      type: Type.ARRAY,
      description: "授業が休みとなる祝日・休講日・臨時休校日のリスト",
      items: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: "YYYY-MM-DD形式" },
          name: {
            type: Type.STRING,
            description: "休日・休講の理由（例：憲法記念日、臨時休校、大学創立記念日）",
          },
        },
        required: ["date", "name"],
      },
    },
    classSessions: {
      type: Type.ARRAY,
      description:
        "カレンダー上の各授業実施日について、その日が何曜日の第何回授業に該当するかのマッピング",
      items: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: "YYYY-MM-DD形式" },
          semester: { type: Type.STRING, enum: ["前期", "後期"] },
          dayOfWeek: {
            type: Type.STRING,
            enum: ["月", "火", "水", "木", "金"],
            description:
              "その日に実施される時間割の曜日（振替授業の場合は振替先の曜日）",
          },
          sessionNumber: {
            type: Type.INTEGER,
            description: "その曜日の第何回目の授業か（1〜15）",
          },
        },
        required: ["date", "semester", "dayOfWeek", "sessionNumber"],
      },
    },
  },
  required: ["periods", "holidays", "classSessions"],
};

const VISION_MODELS = ["gemini-3.5-flash-lite", "gemini-2.0-flash"];

export async function POST(request: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "サーバーに GEMINI_API_KEY が設定されていません。" },
        { status: 500 }
      );
    }

    const body = await request.json();
    const fileBase64 =
      typeof body?.fileBase64 === "string"
        ? body.fileBase64
        : typeof body?.imageBase64 === "string"
        ? body.imageBase64
        : "";
    const mimeType =
      typeof body?.mimeType === "string" ? body.mimeType : "image/png";

    if (!fileBase64) {
      return NextResponse.json(
        { error: "画像またはPDFデータが送信されていません。" },
        { status: 400 }
      );
    }

    const isAllowedMime =
      mimeType === "application/pdf" || mimeType.startsWith("image/");
    if (!isAllowedMime) {
      return NextResponse.json(
        { error: "対応していないファイル形式です（画像またはPDFを選択してください）。" },
        { status: 400 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });

    const prompt = `あなたは大学の教務課およびスケジュール管理の専門家AIです。
アップロードされた「大学の学事日程（授業カレンダー画像またはPDF文書）」を全ページ読み取り、以下の3点をJSON形式で抽出してください。

【抽出ルール】
1. **periods（学期期間）**:
   - 「前期（前学期）」および「後期（後学期）」の授業開始日と授業終了日を特定し、YYYY-MM-DD形式で出力してください。
2. **holidays（休日・休講日）**:
   - 授業期間中の祝日・臨時休校・一斉休講日（ただし「授業実施」と書かれた祝日は除外）を抽出し、YYYY-MM-DDと名称を出力してください。
3. **classSessions（各日の授業回数）**:
   - カレンダーのマス目に記載された授業週数（1〜15）や注記を読み取り、平日の各授業実施日（月〜金）が「前期/後期」「何曜日の時間割」「第何回目の授業（1〜15）」に該当するかをすべて出力してください。`;

    let jsonText: string | undefined;
    let lastError: unknown;

    for (const modelName of VISION_MODELS) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 50000);

      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: [
            {
              inlineData: {
                data: fileBase64,
                mimeType,
              },
            },
            prompt,
          ],
          config: {
            responseMimeType: "application/json",
            responseSchema: academicCalendarSchema,
            temperature: 0.1,
            abortSignal: controller.signal,
          },
        });
        clearTimeout(timeoutId);

        if (response.text) {
          jsonText = response.text;
          break;
        }
      } catch (err) {
        clearTimeout(timeoutId);
        lastError = err;
      }
    }

    if (!jsonText) {
      throw (
        lastError ??
        new Error(
          "学事日程の解析がタイムアウトまたは混雑しています。少し待って再試行してください。"
        )
      );
    }

    const parsedJson = JSON.parse(jsonText);
    const validated = AcademicCalendarResultSchema.parse(parsedJson);

    return NextResponse.json(validated);
  } catch (error) {
    console.error("Academic Calendar Parse Error:", error);
    const msg =
      error instanceof Error && error.name === "AbortError"
        ? "ファイルの解析に時間がかかりすぎたため中断しました。1ページずつスクリーンショット画像にしてお試しください。"
        : error instanceof Error
        ? error.message
        : "学事日程の解析中にエラーが発生しました。";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}