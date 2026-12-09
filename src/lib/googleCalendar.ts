import { CalendarEvent, TimetableCourse, DayOfWeek } from "./scheduler";

// 大学の標準的な時限ごとの開始・終了時刻（HHMMSS形式）
const PERIOD_TIMES: Record<number, { start: string; end: string }> = {
  1: { start: "090000", end: "103000" },
  2: { start: "104000", end: "121000" },
  3: { start: "130000", end: "143000" },
  4: { start: "144500", end: "161500" },
  5: { start: "163000", end: "180000" },
};

const DAY_TO_BYDAY: Record<DayOfWeek, string> = {
  月: "MO",
  火: "TU",
  水: "WE",
  木: "TH",
  金: "FR",
};

const DAY_TO_OFFSET: Record<DayOfWeek, number> = {
  月: 0,
  火: 1,
  水: 2,
  木: 3,
  金: 4,
};

/**
 * 1件のカレンダー予定から Googleカレンダー「予定を追加」URL を生成する
 */
export function buildGoogleCalendarEventUrl(event: CalendarEvent): string {
  const yyyymmdd = event.date.replace(/-/g, "");
  // 終日イベントとして翌日を終了日に設定
  const dateObj = new Date(`${event.date}T00:00:00`);
  dateObj.setDate(dateObj.getDate() + 1);
  const nextYyyymmdd = `${dateObj.getFullYear()}${String(
    dateObj.getMonth() + 1
  ).padStart(2, "0")}${String(dateObj.getDate()).padStart(2, "0")}`;

  const title = `【${event.category}】${event.courseName}: ${event.title}`;
  const details = `AI-Scheduler から登録\n学期: ${event.semester}\nカテゴリ: ${event.category}\n科目名: ${event.courseName}\n内容: ${event.title}`;

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${yyyymmdd}/${nextYyyymmdd}`,
    details,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * 1件の時間割科目（毎週繰り返し）から Googleカレンダー「予定を追加」URL を生成する
 */
export function buildGoogleCalendarCourseUrl(course: TimetableCourse): string {
  // 2026年前期開始目安: 2026-04-06(月) / 後期開始目安: 2026-10-05(月)
  const baseDateStr =
    course.semester === "前期" ? "2026-04-06" : "2026-10-05";
  const baseDate = new Date(`${baseDateStr}T00:00:00`);
  baseDate.setDate(baseDate.getDate() + DAY_TO_OFFSET[course.day]);

  const yyyymmdd = `${baseDate.getFullYear()}${String(
    baseDate.getMonth() + 1
  ).padStart(2, "0")}${String(baseDate.getDate()).padStart(2, "0")}`;

  const times = PERIOD_TIMES[course.period] ?? PERIOD_TIMES[1];
  const byday = DAY_TO_BYDAY[course.day];

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${course.courseName}（${course.credits}単位）`,
    dates: `${yyyymmdd}T${times.start}/${yyyymmdd}T${times.end}`,
    recur: `RRULE:FREQ=WEEKLY;COUNT=15;BYDAY=${byday}`,
    details: `AI-Scheduler から登録\n学期: ${course.semester}（${course.day}曜${course.period}限）\n単位数: ${course.credits}単位\n成績評価基準: ${course.gradingCriteria}`,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * すべてのカレンダー予定・時間割を Googleカレンダー等に一括インポート可能な .ics 文字列に変換する
 */
export function generateICSContent(
  events: CalendarEvent[],
  courses: TimetableCourse[]
): string {
  const escapeICS = (text: string) =>
    text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//AI-Scheduler//Student Schedule//JP",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  // 1. カレンダーイベント（課題・テスト・オンデマンド）
  for (const ev of events) {
    const yyyymmdd = ev.date.replace(/-/g, "");
    const dateObj = new Date(`${ev.date}T00:00:00`);
    dateObj.setDate(dateObj.getDate() + 1);
    const nextYyyymmdd = `${dateObj.getFullYear()}${String(
      dateObj.getMonth() + 1
    ).padStart(2, "0")}${String(dateObj.getDate()).padStart(2, "0")}`;

    lines.push(
      "BEGIN:VEVENT",
      `UID:${ev.id}@ai-scheduler`,
      `DTSTART;VALUE=DATE:${yyyymmdd}`,
      `DTEND;VALUE=DATE:${nextYyyymmdd}`,
      `SUMMARY:${escapeICS(`【${ev.category}】${ev.courseName}: ${ev.title}`)}`,
      `DESCRIPTION:${escapeICS(`学期: ${ev.semester} / カテゴリ: ${ev.category}`)}`,
      "END:VEVENT"
    );
  }

  // 2. 時間割（毎週繰り返し15回分）
  for (const course of courses) {
    const baseDateStr =
      course.semester === "前期" ? "2026-04-06" : "2026-10-05";
    const baseDate = new Date(`${baseDateStr}T00:00:00`);
    baseDate.setDate(baseDate.getDate() + DAY_TO_OFFSET[course.day]);

    const yyyymmdd = `${baseDate.getFullYear()}${String(
      baseDate.getMonth() + 1
    ).padStart(2, "0")}${String(baseDate.getDate()).padStart(2, "0")}`;
    const times = PERIOD_TIMES[course.period] ?? PERIOD_TIMES[1];
    const byday = DAY_TO_BYDAY[course.day];

    lines.push(
      "BEGIN:VEVENT",
      `UID:${course.id}@ai-scheduler`,
      `DTSTART;TZID=Asia/Tokyo:${yyyymmdd}T${times.start}`,
      `DTEND;TZID=Asia/Tokyo:${yyyymmdd}T${times.end}`,
      `RRULE:FREQ=WEEKLY;COUNT=15;BYDAY=${byday}`,
      `SUMMARY:${escapeICS(`${course.courseName}（${course.credits}単位）`)}`,
      `DESCRIPTION:${escapeICS(`評価基準: ${course.gradingCriteria}`)}`,
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}