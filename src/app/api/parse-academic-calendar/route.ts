import { NextResponse } from "next/server";
import { GoogleGenAI, Type, Schema } from "@google/genai";
import {
  AcademicCalendarResult,
  AcademicCalendarResultSchema,
  ClassSessionMapping,
  DayOfWeek,
} from "@/lib/scheduler";

export const maxDuration = 60;

// AIに抽出させるのは「学期期間」と「本当に休みの日」だけに絞り、抜け漏れと誤判定をゼロにする
const lightweightCalendarSchema: Schema = {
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
      description:
        "授業が本当に休みとなる祝日・臨時休校・大学行事日のみ（※「授業実施」「授業実施日」と書かれた日は絶対に含めないこと）",
      items: {
        type: Type.OBJECT,
        properties: {
          date: { type: Type.STRING, description: "YYYY-MM-DD形式" },
          name: {
            type: Type.STRING,
            description: "休日・休講の理由（例：憲法記念日、臨時休校、桜麗祭）",
          },
        },
        required: ["date", "name"],
      },
    },
  },
  required: ["periods", "holidays"],
};

const VISION_MODELS = ["gemini-3.5-flash-lite", "gemini-2.0-flash"];

const JS_DAY_TO_JA: Record<number, DayOfWeek | null> = {
  0: null, // 日
  1: "月",
  2: "火",
  3: "水",
  4: "木",
  5: "金",
  6: null, // 土
};

/**
 * 学期期間（開始日〜終了日）と休日リストから、平日の授業実施日すべてについて
 * 曜日ごとの第1回〜第15回マッピングをプログラム側で確実に自動生成する
 */
function buildClassSessions(
  periods: AcademicCalendarResult["periods"],
  holidays: AcademicCalendarResult["holidays"]
): ClassSessionMapping[] {
  const holidaySet = new Set(holidays.map((h) => h.date));
  const sessions: ClassSessionMapping[] = [];

  for (const period of periods) {
    const start = new Date(`${period.startDate}T00:00:00`);
    const end = new Date(`${period.endDate}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) continue;

    // 曜日ごとの累計回数カウンター（最大15回までカウント）
    const counts: Record<DayOfWeek, number> = {
      月: 0,
      火: 0,
      水: 0,
      木: 0,
      金: 0,
    };

    const cursor = new Date(start);
    while (cursor <= end) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, "0");
      const d = String(cursor.getDate()).padStart(2, "0");
      const dateStr = `${y}-${m}-${d}`;
      const jaDay = JS_DAY_TO_JA[cursor.getDay()];

      if (jaDay && !holidaySet.has(dateStr)) {
        if (counts[jaDay] < 15) {
          counts[jaDay] += 1;
          sessions.push({
            date: dateStr,
            semester: period.semester,
            dayOfWeek: jaDay,
            sessionNumber: counts[jaDay],
          });
        }
      }

      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return sessions;
}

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
アップロードされた「大学の学事日程（画像またはPDF文書）」を全ページ読み取り、以下の2点のみをJSON形式で正確に抽出してください（各日の授業回数はプログラム側で自動計算するため出力不要です）。

【抽出ルール（厳守）】
1. **periods（学期期間）**:
   - 「前期（前学期）」および「後期（後学期）」の授業開始日（第1回授業日）と授業終了日（最終授業日）を特定し、YYYY-MM-DD形式で出力してください。
2. **holidays（本当に授業が休みの日のみ）**:
   - 授業期間中の祝日・臨時休校・学園祭片付け日など、**授業が実施されない日だけ**をYYYY-MM-DDと名称で出力してください。
   - **最重要**: 「昭和の日(授業実施)」「海の日(授業実施)」「敬老の日(授業実施)」「スポーツの日(授業実施)」「勤労感謝の日(授業実施)」「創立記念日(振替休日)(授業実施日)」のように、**『授業実施』や『授業実施日』と書かれている日は授業日なので、絶対に holidays に入れないでください。**`;

    let jsonText: string | undefined;
    let lastError: unknown;

    for (const modelName of VISION_MODELS) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);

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
            responseSchema: lightweightCalendarSchema,
            temperature: 0.0,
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

    const rawParsed = JSON.parse(jsonText) as {
      periods?: AcademicCalendarResult["periods"];
      holidays?: AcademicCalendarResult["holidays"];
    };

    const periods = Array.isArray(rawParsed.periods) ? rawParsed.periods : [];
    // 万が一 AI が「授業実施」を含む名前を holidays に混ぜてしまった場合も念のためプログラム側で除外
    const holidays = (Array.isArray(rawParsed.holidays) ? rawParsed.holidays : []).filter(
      (h) => !/授業実施|創立記念日.*振替|スポーツの日|敬老の日|勤労感謝の日|秋分の日|国民の休日|昭和の日|海の日/.test(h.name)
    );

    const classSessions = buildClassSessions(periods, holidays);

    const validated = AcademicCalendarResultSchema.parse({
      periods,
      holidays,
      classSessions,
    });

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