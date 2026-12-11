import { z } from "zod";

// 1. カレンダー用スキーマ（課題期限・テスト日程・オンデマンド日程）
export const CalendarCategorySchema = z.enum([
  "課題期限",
  "テスト日程",
  "オンデマンド日程",
]);
export type CalendarCategory = z.infer<typeof CalendarCategorySchema>;

export const SemesterSchema = z.enum(["前期", "後期"]);
export type Semester = z.infer<typeof SemesterSchema>;

export const CalendarEventSchema = z.object({
  id: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), // YYYY-MM-DD
  semester: SemesterSchema,
  category: CalendarCategorySchema,
  courseName: z.string(),
  title: z.string(),
});
export type CalendarEvent = z.infer<typeof CalendarEventSchema>;

// 2. 時間割用スキーマ（科目名・単位数・評価基準）
export const DaySchema = z.enum(["月", "火", "水", "木", "金"]);
export type DayOfWeek = z.infer<typeof DaySchema>;

export const TimetableCourseSchema = z.object({
  id: z.string(),
  semester: SemesterSchema,
  day: DaySchema,
  period: z.number().int().min(1).max(5),
  courseName: z.string(),
  credits: z.number().int().min(1).max(10), // 単位数
  gradingCriteria: z.string(), // 評価基準
});
export type TimetableCourse = z.infer<typeof TimetableCourseSchema>;

// AI仕分け結果の統合型
export const ParsedSyllabusResultSchema = z.object({
  calendarEvents: z.array(CalendarEventSchema),
  timetableCourses: z.array(TimetableCourseSchema),
});
export type ParsedSyllabusResult = z.infer<typeof ParsedSyllabusResultSchema>;

/**
 * 月から「前期（4〜9月）」「後期（10〜3月）」を自動判定する
 */
export function detectSemesterFromMonth(month: number): Semester {
  return month >= 4 && month <= 9 ? "前期" : "後期";
}

/**
 * シラバス・連絡文のテキストから情報を自動判別・仕分けする
 * （Gemini API 混雑・未設定時の高速ローカルフォールバックとしても機能）
 */
export function parseRawTextToSchedule(rawText: string): ParsedSyllabusResult {
  const calendarEvents: CalendarEvent[] = [];
  const timetableCourses: TimetableCourse[] = [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 科目名の推測（「令和7年度以降入学者	科目名」「講義名：〇〇」「【〇〇】」に対応）
  let detectedCourse = "未分類科目";
  const courseMatch = rawText.match(
    /(?:令和[0-9０-９]+年度以降入学者\s+|科目名[:：]\s*|講義名[:：]\s*|【)([^】\t\n\r]+)/
  );
  if (courseMatch) {
    detectedCourse = courseMatch[1].trim();
  }

  // 学期の推測（「学期	後期」や「前期」記載があれば優先）
  let detectedSemester: Semester = "後期";
  const semesterMatch = rawText.match(/学期[\t:：\s]*(前期|後期)/);
  if (semesterMatch) {
    detectedSemester = semesterMatch[1] as Semester;
  }

  // 時間割情報（曜日・時限・単位数・評価基準）の抽出
  const slotMatch = rawText.match(/([月火水木金])曜?\s*([1-5])限/);
  const creditMatch = rawText.match(/(?:単位数\s*)?([1-8])\s*単位?/);
  const gradingMatch = rawText.match(
    /(?:成績評価の方法及び基準|評価基準|成績評価)[:：\t ]*([^\n\r]+)/
  );

  if (slotMatch || creditMatch || gradingMatch) {
    const day = (slotMatch ? slotMatch[1] : "月") as DayOfWeek;
    const period = slotMatch ? Number(slotMatch[2]) : 1;
    const credits = creditMatch ? Number(creditMatch[1]) : 2;
    const gradingCriteria = gradingMatch
      ? gradingMatch[1].trim()
      : "シラバス記載の評価基準（要確認）";

    timetableCourses.push({
      id: `course-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      semester: detectedSemester,
      day,
      period,
      courseName: detectedCourse,
      credits,
      gradingCriteria,
    });
  }

  // カレンダー日程（課題期限・テスト日程・オンデマンド日程）の抽出
  for (const line of lines) {
    const dateMatch = line.match(
      /(?:(\d{4})[\/\-年])?(\d{1,2})[\/\-月](\d{1,2})日?/
    );
    if (!dateMatch) continue;

    const year = dateMatch[1] ? Number(dateMatch[1]) : 2026;
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    const formattedDate = `${year}-${String(month).padStart(2, "0")}-${String(
      day
    ).padStart(2, "0")}`;
    const semester = detectSemesterFromMonth(month);

    let category: CalendarCategory = "課題期限";
    if (/テスト|試験|中間|期末/.test(line)) {
      category = "テスト日程";
    } else if (/オンデマンド|動画|録画|配信/.test(line)) {
      category = "オンデマンド日程";
    }

    calendarEvents.push({
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: formattedDate,
      semester,
      category,
      courseName: detectedCourse,
      title: line,
    });
  }

  return ParsedSyllabusResultSchema.parse({
    calendarEvents,
    timetableCourses,
  });
}

// 3. 学事日程（画像解析結果）用スキーマ
export const SemesterPeriodSchema = z.object({
  semester: SemesterSchema,
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type SemesterPeriod = z.infer<typeof SemesterPeriodSchema>;

export const AcademicHolidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  name: z.string(),
});
export type AcademicHoliday = z.infer<typeof AcademicHolidaySchema>;

export const ClassSessionMappingSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  semester: SemesterSchema,
  dayOfWeek: DaySchema, // その日に実施される授業の曜日（振替授業にも対応）
  sessionNumber: z.number().int().min(1).max(30), // 第何回授業か
});
export type ClassSessionMapping = z.infer<typeof ClassSessionMappingSchema>;

export const AcademicCalendarResultSchema = z.object({
  periods: z.array(SemesterPeriodSchema),
  holidays: z.array(AcademicHolidaySchema),
  classSessions: z.array(ClassSessionMappingSchema),
});
export type AcademicCalendarResult = z.infer<typeof AcademicCalendarResultSchema>;