"use client";

import { useState, useEffect, useMemo } from "react";
import {
  CalendarEvent,
  CalendarCategory,
  TimetableCourse,
  Semester,
  DayOfWeek,
  ParsedSyllabusResult,
  AcademicCalendarResult,
  ClassSessionMapping,
} from "@/lib/scheduler";
import {
  buildGoogleCalendarEventUrl,
  buildGoogleCalendarCourseUrl,
  generateICSContent,
} from "@/lib/googleCalendar";

// 授業回数（何曜・第何回）に動的に紐づけ可能な拡張イベント型
type LinkedCalendarEvent = CalendarEvent & {
  sessionDay?: DayOfWeek;
  sessionNumber?: number;
};

const STORAGE_KEYS = {
  EVENTS: "ai_scheduler_events_v1",
  COURSES: "ai_scheduler_courses_v1",
  ACADEMIC: "ai_scheduler_academic_v1",
};

const SAMPLE_EVENTS: LinkedCalendarEvent[] = [
  {
    id: "e1",
    date: "2026-06-15",
    semester: "前期",
    category: "課題期限",
    courseName: "基礎プログラミング",
    title: "中間演習課題 提出締切",
  },
  {
    id: "e2",
    date: "2026-07-22",
    semester: "前期",
    category: "テスト日程",
    courseName: "基礎プログラミング",
    title: "前期期末試験（筆記）",
  },
  {
    id: "e3",
    date: "2026-11-28",
    semester: "後期",
    category: "課題期限",
    courseName: "ソフトウェア開発演習",
    title: "仕様書・プロトタイプ提出期限",
  },
  {
    id: "e4",
    date: "2026-11-30",
    semester: "後期",
    category: "オンデマンド日程",
    courseName: "データベース論",
    title: "第9回 オンデマンド講義配信",
    sessionDay: "水",
    sessionNumber: 9,
  },
  {
    id: "e5",
    date: "2026-12-15",
    semester: "後期",
    category: "テスト日程",
    courseName: "アルゴリズムとデータ構造",
    title: "中間テスト実施日",
  },
];

const SAMPLE_COURSES: TimetableCourse[] = [
  {
    id: "c1",
    semester: "後期",
    day: "月",
    period: 2,
    courseName: "ソフトウェア開発演習",
    credits: 2,
    gradingCriteria: "成果物・デモ評価 70%、開発プロセス・課題 30%",
  },
  {
    id: "c2",
    semester: "後期",
    day: "火",
    period: 1,
    courseName: "アルゴリズムとデータ構造",
    credits: 2,
    gradingCriteria: "期末試験 60%、中間テスト 20%、演習課題 20%",
  },
  {
    id: "c3",
    semester: "後期",
    day: "水",
    period: 3,
    courseName: "データベース論",
    credits: 2,
    gradingCriteria: "期末試験 50%、SQL演習レポート 50%",
  },
  {
    id: "c4",
    semester: "前期",
    day: "木",
    period: 2,
    courseName: "基礎プログラミング",
    credits: 4,
    gradingCriteria: "期末実技試験 60%、毎回の小テスト 40%",
  },
];

const DEFAULT_ACADEMIC: AcademicCalendarResult = {
  periods: [
    { semester: "前期", startDate: "2026-04-10", endDate: "2026-07-31" },
    { semester: "後期", startDate: "2026-09-21", endDate: "2027-01-29" },
  ],
  holidays: [],
  classSessions: [],
};

const DAYS: DayOfWeek[] = ["月", "火", "水", "木", "金"];
const PERIODS = [1, 2, 3, 4, 5];
const CATEGORIES: CalendarCategory[] = ["課題期限", "テスト日程", "オンデマンド日程"];

const JS_DAY_TO_JA: Record<number, DayOfWeek | null> = {
  0: null,
  1: "月",
  2: "火",
  3: "水",
  4: "木",
  5: "金",
  6: null,
};

function calculateClassSessions(
  periods: AcademicCalendarResult["periods"],
  holidays: AcademicCalendarResult["holidays"]
): ClassSessionMapping[] {
  const holidaySet = new Set(holidays.map((h) => h.date));
  const sessions: ClassSessionMapping[] = [];

  for (const period of periods) {
    const start = new Date(`${period.startDate}T00:00:00`);
    const end = new Date(`${period.endDate}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) continue;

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

      if (jaDay && !holidaySet.has(dateStr) && counts[jaDay] < 15) {
        counts[jaDay] += 1;
        sessions.push({
          date: dateStr,
          semester: period.semester,
          dayOfWeek: jaDay,
          sessionNumber: counts[jaDay],
        });
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  }

  return sessions;
}

function hasExplicitDayAndPeriod(text: string): boolean {
  const hasDay = /([月火水木金]曜(日)?|[月火水木金][・\s]*[1-5１-５](限|時限)|[月火水木金]曜日?)/.test(
    text
  );
  const hasPeriod = /([1-5１-５]\s*(限|時限)|第\s*[1-5１-５]\s*時限)/.test(text);
  return hasDay && hasPeriod;
}

/**
 * シラバスの授業計画から「試験・テスト・小テスト・オンデマンド」を抽出し、
 * 日付固定ではなく「学期・曜日・第何回の授業か」に紐づけて生成する
 */
function extractSessionEventsFromSyllabusText(
  rawText: string,
  course: TimetableCourse,
  sessions: ClassSessionMapping[]
): LinkedCalendarEvent[] {
  const lines = rawText.split(/\r?\n/);
  const result: LinkedCalendarEvent[] = [];
  let currentSessionNum: number | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const match = trimmed.match(/^(?:第\s*)?([1-9]|1[0-5])(?:\s*回)?[\s\t :：]/);
    if (match) {
      currentSessionNum = Number(match[1]);
    }

    if (currentSessionNum === null) continue;

    const targetSession = sessions.find(
      (s) =>
        s.semester === course.semester &&
        s.dayOfWeek === course.day &&
        s.sessionNumber === currentSessionNum
    );
    const fallbackDate = targetSession ? targetSession.date : "2026-12-01";

    if (
      /(筆記試験|期末試験|中間試験|授業内試験|確認テスト|小テスト|テスト|試験)/.test(
        trimmed
      )
    ) {
      const title = `第${currentSessionNum}回 試験・テスト`;
      if (
        !result.some(
          (e) =>
            e.sessionDay === course.day &&
            e.sessionNumber === currentSessionNum &&
            e.category === "テスト日程"
        )
      ) {
        result.push({
          id: `evt-auto-test-${Date.now()}-${currentSessionNum}`,
          date: fallbackDate,
          semester: course.semester,
          category: "テスト日程",
          courseName: course.courseName,
          title,
          sessionDay: course.day,
          sessionNumber: currentSessionNum,
        });
      }
    }

    if (/オンデマンド型授業|オンデマンド/.test(trimmed)) {
      const title = `第${currentSessionNum}回 オンデマンド授業`;
      if (
        !result.some(
          (e) =>
            e.sessionDay === course.day &&
            e.sessionNumber === currentSessionNum &&
            e.category === "オンデマンド日程"
        )
      ) {
        result.push({
          id: `evt-auto-od-${Date.now()}-${currentSessionNum}`,
          date: fallbackDate,
          semester: course.semester,
          category: "オンデマンド日程",
          courseName: course.courseName,
          title,
          sessionDay: course.day,
          sessionNumber: currentSessionNum,
        });
      }
    }
  }

  return result;
}

export default function Home() {
  const [rawText, setRawText] = useState("");
  const [activeTab, setActiveTab] = useState<"calendar" | "timetable">("calendar");
  const [semester, setSemester] = useState<Semester>("後期");
  const [currentYear, setCurrentYear] = useState(2026);
  const [currentMonth, setCurrentMonth] = useState(12);

  const [events, setEvents] = useState<LinkedCalendarEvent[]>(SAMPLE_EVENTS);
  const [courses, setCourses] = useState<TimetableCourse[]>(SAMPLE_COURSES);
  const [academicData, setAcademicData] =
    useState<AcademicCalendarResult>(DEFAULT_ACADEMIC);

  const [isStorageLoaded, setIsStorageLoaded] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // 長期休み一括設定用 state
  const [bulkHolidayStart, setBulkHolidayStart] = useState("2026-12-24");
  const [bulkHolidayEnd, setBulkHolidayEnd] = useState("2027-01-06");
  const [bulkHolidayName, setBulkHolidayName] = useState("冬休み");

  const [statusMsg, setStatusMsg] = useState<{
    type: "info" | "success" | "error";
    text: string;
  }>({
    type: "info",
    text: "授業回（例：月曜・第13回）に紐づいたテストやオンデマンド日程は、長期休みや休講を変更しても自動で正しい授業日にスライドします。",
  });

  // 科目編集・新規追加モーダル用 state
  const [editingCourse, setEditingCourse] = useState<TimetableCourse | null>(null);
  const [isNewCourse, setIsNewCourse] = useState(false);
  const [isCourseSchedulePrompt, setIsCourseSchedulePrompt] = useState(false);
  const [pendingSyllabusText, setPendingSyllabusText] = useState<string>("");

  // カレンダー予定編集・新規追加モーダル用 state
  const [editingEvent, setEditingEvent] = useState<LinkedCalendarEvent | null>(null);
  const [isNewEvent, setIsNewEvent] = useState(false);

  // 日付詳細（拡大表示）モーダル用 state
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth() + 1);

    try {
      const savedEvents = localStorage.getItem(STORAGE_KEYS.EVENTS);
      const savedCourses = localStorage.getItem(STORAGE_KEYS.COURSES);
      const savedAcademic = localStorage.getItem(STORAGE_KEYS.ACADEMIC);
      if (savedEvents !== null) setEvents(JSON.parse(savedEvents));
      if (savedCourses !== null) setCourses(JSON.parse(savedCourses));
      if (savedAcademic !== null) {
        const parsed = JSON.parse(savedAcademic) as AcademicCalendarResult;
        setAcademicData({
          periods:
            parsed.periods && parsed.periods.length > 0
              ? parsed.periods
              : DEFAULT_ACADEMIC.periods,
          holidays: Array.isArray(parsed.holidays) ? parsed.holidays : [],
          classSessions: [],
        });
      }
    } catch (e) {
      console.error("Failed to load schedule from localStorage:", e);
    } finally {
      setIsStorageLoaded(true);
    }
  }, []);

  // 最新の学期期間＋休講設定から全授業回（第1回〜第15回）を自動計算
  const computedSessions = useMemo(
    () => calculateClassSessions(academicData.periods, academicData.holidays),
    [academicData.periods, academicData.holidays]
  );

  // ★ 核心ロジック：「何曜・第何回」に紐づいた予定は、常に最新の computedSessions から日付を動的解決する
  const resolvedEvents = useMemo<LinkedCalendarEvent[]>(() => {
    return events.map((ev) => {
      if (ev.sessionDay && ev.sessionNumber) {
        const matched = computedSessions.find(
          (s) =>
            s.semester === ev.semester &&
            s.dayOfWeek === ev.sessionDay &&
            s.sessionNumber === ev.sessionNumber
        );
        if (matched) {
          return { ...ev, date: matched.date };
        }
      }
      return ev;
    });
  }, [events, computedSessions]);

  useEffect(() => {
    if (!isStorageLoaded) return;
    try {
      localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(events));
      localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(courses));
      localStorage.setItem(
        STORAGE_KEYS.ACADEMIC,
        JSON.stringify({
          periods: academicData.periods,
          holidays: academicData.holidays,
          classSessions: computedSessions,
        })
      );
    } catch (e) {
      console.error("Failed to save schedule to localStorage:", e);
    }
  }, [
    events,
    courses,
    academicData.periods,
    academicData.holidays,
    computedSessions,
    isStorageLoaded,
  ]);

  const handlePeriodChange = (
    targetSemester: Semester,
    field: "startDate" | "endDate",
    value: string
  ) => {
    setAcademicData((prev) => {
      const exists = prev.periods.some((p) => p.semester === targetSemester);
      const updatedPeriods = exists
        ? prev.periods.map((p) =>
            p.semester === targetSemester ? { ...p, [field]: value } : p
          )
        : [
            ...prev.periods,
            {
              semester: targetSemester,
              startDate: field === "startDate" ? value : "2026-04-01",
              endDate: field === "endDate" ? value : "2026-07-31",
            },
          ];
      return { ...prev, periods: updatedPeriods };
    });
    setStatusMsg({
      type: "success",
      text: `📅 ${targetSemester}の${
        field === "startDate" ? "開始日" : "終了日"
      }を更新し、授業回数とテスト日程を自動スライドしました。`,
    });
  };

  const handleToggleHoliday = (dateStr: string) => {
    setAcademicData((prev) => {
      const isHoliday = prev.holidays.some((h) => h.date === dateStr);
      if (isHoliday) {
        setStatusMsg({
          type: "info",
          text: `✅ ${dateStr} を「授業実施日」に戻し、回数と紐づけ済み予定を再計算しました。`,
        });
        return {
          ...prev,
          holidays: prev.holidays.filter((h) => h.date !== dateStr),
        };
      } else {
        setStatusMsg({
          type: "info",
          text: `🚫 ${dateStr} を「休講・休日」に設定し、紐づけ済み予定を次の授業日へ自動スライドしました。`,
        });
        return {
          ...prev,
          holidays: [...prev.holidays, { date: dateStr, name: "休講" }],
        };
      }
    });
  };

  const handleAddBulkHolidays = () => {
    if (!bulkHolidayStart || !bulkHolidayEnd) {
      setStatusMsg({
        type: "error",
        text: "⚠️ 開始日と終了日の両方を指定してください。",
      });
      return;
    }
    const start = new Date(`${bulkHolidayStart}T00:00:00`);
    const end = new Date(`${bulkHolidayEnd}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
      setStatusMsg({
        type: "error",
        text: "⚠️ 日付の範囲が正しくありません（開始日 ≦ 終了日にしてください）。",
      });
      return;
    }

    const label = bulkHolidayName.trim() || "長期休み";
    const newDates: { date: string; name: string }[] = [];
    const cursor = new Date(start);
    while (cursor <= end) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, "0");
      const d = String(cursor.getDate()).padStart(2, "0");
      newDates.push({ date: `${y}-${m}-${d}`, name: label });
      cursor.setDate(cursor.getDate() + 1);
    }

    setAcademicData((prev) => {
      const existingMap = new Map(prev.holidays.map((h) => [h.date, h]));
      for (const item of newDates) {
        existingMap.set(item.date, item);
      }
      return { ...prev, holidays: Array.from(existingMap.values()) };
    });

    setStatusMsg({
      type: "success",
      text: `🏖️ ${bulkHolidayStart} 〜 ${bulkHolidayEnd} を「${label}」に設定しました。授業回に紐づいたテスト・オンデマンドも休暇外へ自動スライド済みです！`,
    });
  };

  const handleRemoveBulkHolidays = () => {
    if (!bulkHolidayStart || !bulkHolidayEnd) return;
    const start = new Date(`${bulkHolidayStart}T00:00:00`);
    const end = new Date(`${bulkHolidayEnd}T00:00:00`);
    if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return;

    const removeSet = new Set<string>();
    const cursor = new Date(start);
    while (cursor <= end) {
      const y = cursor.getFullYear();
      const m = String(cursor.getMonth() + 1).padStart(2, "0");
      const d = String(cursor.getDate()).padStart(2, "0");
      removeSet.add(`${y}-${m}-${d}`);
      cursor.setDate(cursor.getDate() + 1);
    }

    setAcademicData((prev) => ({
      ...prev,
      holidays: prev.holidays.filter((h) => !removeSet.has(h.date)),
    }));

    setStatusMsg({
      type: "info",
      text: `🔄 ${bulkHolidayStart} 〜 ${bulkHolidayEnd} の休講設定を一括解除し、紐づけ済み予定を再計算しました。`,
    });
  };

  const handlePrevMonth = () => {
    if (currentMonth === 1) {
      setCurrentYear((y) => y - 1);
      setCurrentMonth(12);
    } else {
      setCurrentMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 12) {
      setCurrentYear((y) => y + 1);
      setCurrentMonth(1);
    } else {
      setCurrentMonth((m) => m + 1);
    }
  };

  const handleSemesterChange = (nextSemester: Semester) => {
    setSemester(nextSemester);
    const targetPeriod = academicData.periods.find(
      (p) => p.semester === nextSemester
    );
    if (targetPeriod) {
      const [y, m] = targetPeriod.startDate.split("-").map(Number);
      if (y && m) {
        setCurrentYear(y);
        setCurrentMonth(m);
        return;
      }
    }
  };

  const handleExportICS = () => {
    // エクスポート時も最新の動的解決済み日付（resolvedEvents）を使用
    const icsContent = generateICSContent(resolvedEvents, courses);
    const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ai-scheduler-${semester}.ics`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setStatusMsg({
      type: "success",
      text: "📆 最新の授業日・テスト日程で .ics ファイルをダウンロードしました！",
    });
  };

  const handleClearAll = () => {
    if (!window.confirm("登録されているすべての予定・時間割・休講設定を消去しますか？"))
      return;
    setEvents([]);
    setCourses([]);
    setAcademicData(DEFAULT_ACADEMIC);
    setStatusMsg({
      type: "info",
      text: "🗑️ 予定・時間割・休講設定をクリアしました。",
    });
  };

  const handleResetToSample = () => {
    if (!window.confirm("現在のデータを初期サンプルデータに戻しますか？")) return;
    setEvents(SAMPLE_EVENTS);
    setCourses(SAMPLE_COURSES);
    setAcademicData(DEFAULT_ACADEMIC);
    setStatusMsg({
      type: "info",
      text: "🔄 初期サンプルデータに復元しました。",
    });
  };

  const handleDeleteCourse = (course: TimetableCourse) => {
    if (
      !window.confirm(
        `「${course.courseName}」（${course.day}曜${course.period}限）を削除しますか？`
      )
    ) {
      return;
    }
    setCourses((prev) => prev.filter((c) => c.id !== course.id));
    setStatusMsg({
      type: "info",
      text: `🗑️ 科目「${course.courseName}」を削除しました。`,
    });
  };

  const openCreateCourseModal = (day: DayOfWeek = "月", period: number = 1) => {
    setIsNewCourse(true);
    setIsCourseSchedulePrompt(false);
    setEditingCourse({
      id: `course-${Date.now()}`,
      semester,
      day,
      period,
      courseName: "",
      credits: 2,
      gradingCriteria: "期末試験 60%、レポート 40%",
    });
  };

  const openEditCourseModal = (course: TimetableCourse) => {
    setIsNewCourse(false);
    setIsCourseSchedulePrompt(false);
    setEditingCourse({ ...course });
  };

  const handleSaveCourse = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCourse || !editingCourse.courseName.trim()) return;

    const normalized: TimetableCourse = {
      ...editingCourse,
      courseName: editingCourse.courseName.trim(),
      credits: Math.max(1, Math.min(10, Number(editingCourse.credits) || 2)),
      period: Math.max(1, Math.min(5, Number(editingCourse.period) || 1)),
      gradingCriteria:
        editingCourse.gradingCriteria.trim() || "シラバス記載の評価基準（要確認）",
    };

    setCourses((prev) => {
      const filtered = prev.filter(
        (c) =>
          c.id !== normalized.id &&
          !(
            c.semester === normalized.semester &&
            c.day === normalized.day &&
            c.period === normalized.period
          )
      );
      return [...filtered, normalized];
    });

    if (isCourseSchedulePrompt && pendingSyllabusText) {
      const autoEvents = extractSessionEventsFromSyllabusText(
        pendingSyllabusText,
        normalized,
        computedSessions
      );
      if (autoEvents.length > 0) {
        setEvents((prev) => [...prev, ...autoEvents]);
      }
      setPendingSyllabusText("");
    }

    setStatusMsg({
      type: "success",
      text: `✅ 科目「${normalized.courseName}」（${normalized.semester}・${normalized.day}曜${normalized.period}限）を保存し、授業回にテスト・オンデマンドを紐づけました！`,
    });
    setEditingCourse(null);
    setIsCourseSchedulePrompt(false);
  };

  const openCreateEventModal = (defaultDate?: string) => {
    const fallbackDate = `${currentYear}-${String(currentMonth).padStart(2, "0")}-01`;
    setIsNewEvent(true);
    setEditingEvent({
      id: `evt-${Date.now()}`,
      date: defaultDate || fallbackDate,
      semester,
      category: "課題期限",
      courseName: "",
      title: "",
    });
  };

  const openEditEventModal = (ev: LinkedCalendarEvent) => {
    setIsNewEvent(false);
    setEditingEvent({ ...ev });
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || !editingEvent.title.trim()) return;

    let resolvedDate = editingEvent.date;
    if (editingEvent.sessionDay && editingEvent.sessionNumber) {
      const matched = computedSessions.find(
        (s) =>
          s.semester === editingEvent.semester &&
          s.dayOfWeek === editingEvent.sessionDay &&
          s.sessionNumber === editingEvent.sessionNumber
      );
      if (matched) resolvedDate = matched.date;
    }

    const normalized: LinkedCalendarEvent = {
      ...editingEvent,
      date: resolvedDate,
      courseName: editingEvent.courseName.trim() || "未分類科目",
      title: editingEvent.title.trim(),
    };

    setEvents((prev) => {
      const exists = prev.some((ev) => ev.id === normalized.id);
      if (exists) {
        return prev.map((ev) => (ev.id === normalized.id ? normalized : ev));
      }
      return [...prev, normalized];
    });

    setStatusMsg({
      type: "success",
      text: normalized.sessionDay && normalized.sessionNumber
        ? `✅ 予定「${normalized.title}」を ${normalized.semester}・${normalized.sessionDay}曜第${normalized.sessionNumber}回（現在: ${normalized.date}）に紐づけて保存しました！`
        : `✅ 予定「${normalized.title}」（${normalized.date}）を保存しました！`,
    });
    setEditingEvent(null);
  };

  const handleDeleteEvent = (ev: LinkedCalendarEvent) => {
    if (!window.confirm(`予定「${ev.title}」（${ev.date}）を削除しますか？`)) return;
    setEvents((prev) => prev.filter((item) => item.id !== ev.id));
    setEditingEvent(null);
    setStatusMsg({
      type: "info",
      text: `🗑️ 予定「${ev.title}」を削除しました。`,
    });
  };

  const handleAnalyzeText = async () => {
    if (!rawText.trim() || isAnalyzing) return;

    const submittedText = rawText;
    const scheduleIncluded = hasExplicitDayAndPeriod(submittedText);

    setIsAnalyzing(true);
    setStatusMsg({ type: "info", text: "🤖 AI が文章を解析・仕分け中です..." });

    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: submittedText,
          classSessions: computedSessions,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "解析に失敗しました");
      }

      const parsed = data as ParsedSyllabusResult & { source?: string };

      if (parsed.calendarEvents.length > 0) {
        setEvents((prev) => [...prev, ...parsed.calendarEvents]);
      }

      const engineNote =
        parsed.source === "fallback" ? "（高速ローカル解析モード）" : "";

      if (parsed.timetableCourses.length > 0) {
        if (scheduleIncluded) {
          const autoEvents = parsed.timetableCourses.flatMap((c) =>
            extractSessionEventsFromSyllabusText(submittedText, c, computedSessions)
          );
          if (autoEvents.length > 0) {
            setEvents((prev) => [...prev, ...autoEvents]);
          }

          setCourses((prev) => {
            const updated = [...prev];
            for (const newCourse of parsed.timetableCourses) {
              const idx = updated.findIndex(
                (c) =>
                  c.semester === newCourse.semester &&
                  c.day === newCourse.day &&
                  c.period === newCourse.period
              );
              if (idx >= 0) updated[idx] = newCourse;
              else updated.push(newCourse);
            }
            return updated;
          });

          setStatusMsg({
            type: "success",
            text: `✨ AI仕分け完了${engineNote}：授業回に紐づけた日程を含む ${
              parsed.calendarEvents.length + autoEvents.length
            }件、時間割科目 ${parsed.timetableCourses.length}件 を反映しました！`,
          });
        } else {
          setPendingSyllabusText(submittedText);

          const [firstCourse, ...restCourses] = parsed.timetableCourses;
          if (restCourses.length > 0) {
            setCourses((prev) => [...prev, ...restCourses]);
          }
          setIsNewCourse(true);
          setIsCourseSchedulePrompt(true);
          setEditingCourse({ ...firstCourse });

          setStatusMsg({
            type: "info",
            text: `⚠️ 曜日・時限が見つからなかったため、入力画面を表示しました。保存すると試験・オンデマンド日程が各授業回に紐づいてカレンダーに反映されます。`,
          });
        }
      } else {
        setStatusMsg({
          type: "success",
          text: `✨ AI仕分け完了${engineNote}：カレンダー日程 ${parsed.calendarEvents.length}件を保存しました！`,
        });
      }

      setRawText("");
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: `⚠️ エラー: ${err instanceof Error ? err.message : "通信に失敗しました"}`,
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
  const firstDayOfWeek = new Date(currentYear, currentMonth - 1, 1).getDay();
  const calendarCells: (number | null)[] = [
    ...Array(firstDayOfWeek).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  // スマホ用：今月の日付リスト（動的解決済みの resolvedEvents を使用）
  const monthDaysList = Array.from({ length: daysInMonth }, (_, i) => {
    const dayNum = i + 1;
    const dateStr = `${currentYear}-${String(currentMonth).padStart(
      2,
      "0"
    )}-${String(dayNum).padStart(2, "0")}`;
    const dObj = new Date(`${dateStr}T00:00:00`);
    const dayIdx = dObj.getDay();
    const dayLabel = ["日", "月", "火", "水", "木", "金", "土"][dayIdx] ?? "";
    const dayEvents = resolvedEvents.filter(
      (e) => e.date === dateStr && e.semester === semester
    );
    const holidayInfo = academicData.holidays.find((h) => h.date === dateStr);
    const sessionInfo = computedSessions.find((s) => s.date === dateStr);
    return { dayNum, dateStr, dayIdx, dayLabel, dayEvents, holidayInfo, sessionInfo };
  });

  const getCategoryBadgeStyle = (category: CalendarEvent["category"]) => {
    switch (category) {
      case "課題期限":
        return "bg-amber-100 text-amber-900 border-l-2 border-amber-500 hover:bg-amber-200/80";
      case "テスト日程":
        return "bg-rose-100 text-rose-900 border-l-2 border-rose-500 hover:bg-rose-200/80";
      case "オンデマンド日程":
        return "bg-sky-100 text-sky-900 border-l-2 border-sky-500 hover:bg-sky-200/80";
    }
  };

  const firstPeriod = academicData.periods.find((p) => p.semester === "前期") ?? {
    semester: "前期" as Semester,
    startDate: "2026-04-10",
    endDate: "2026-07-31",
  };
  const secondPeriod = academicData.periods.find((p) => p.semester === "後期") ?? {
    semester: "後期" as Semester,
    startDate: "2026-09-21",
    endDate: "2027-01-29",
  };

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800 p-3 sm:p-5 md:p-8">
      <div className="max-w-6xl mx-auto space-y-4 sm:space-y-6">
        {/* ヘッダー */}
        <header className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-200 pb-4 gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-indigo-700">
                AI-Scheduler
              </h1>
              <span className="bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                自動保存 ON
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              授業回（何曜・第何回）に予定を自動紐づけ。長期休みを入れてもテスト日程が自動スライドします
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportICS}
              className="flex-1 sm:flex-none text-xs font-bold px-3 py-2 sm:py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition shadow-sm"
            >
              📆 Gカレンダー同期 (.ics)
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="text-xs font-medium px-3 py-2 sm:py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
            >
              全クリア
            </button>
            <button
              type="button"
              onClick={handleResetToSample}
              className="text-xs font-medium px-3 py-2 sm:py-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 transition"
            >
              サンプル復元
            </button>
          </div>
        </header>

        {/* 上段（2カラム） */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <section className="lg:col-span-2 bg-white p-4 sm:p-5 rounded-xl shadow-sm border border-slate-200 flex flex-col justify-between">
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <h2 className="text-sm sm:text-base font-bold flex items-center gap-2">
                  <span>🤖</span> シラバス・連絡文 AI自動仕分け
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setRawText(
                      "【シラバス情報】\n講義名: 人工知能概論（後期・木曜2限・2単位）\n成績評価基準: 期末筆記試験 50%、中間レポート課題 30%、毎回の小テスト 20%\n\n【先生からの連絡】\n皆さんお疲れ様です。来週12月18日までに第3回レポート課題をLMSに提出してください。また、12月22日の講義回は学会出張のためオンデマンド動画配信となります。なお、期末テストは1月21日の授業時間内に実施します。"
                    )
                  }
                  className="text-xs text-indigo-600 hover:underline self-start sm:self-auto"
                >
                  サンプル文章をセット
                </button>
              </div>
              <textarea
                className="w-full h-28 p-3 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="シラバスや講義連絡メールをそのまま貼り付けてください"
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                disabled={isAnalyzing}
              />
            </div>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={handleAnalyzeText}
                disabled={isAnalyzing || !rawText.trim()}
                className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold px-5 py-2.5 sm:py-2 rounded-lg transition shadow-sm"
              >
                {isAnalyzing ? "AI解析中..." : "AIで自動仕分け・格納する"}
              </button>
            </div>
          </section>

          <section className="bg-gradient-to-br from-indigo-50/80 to-sky-50/80 p-4 sm:p-5 rounded-xl shadow-sm border border-indigo-200 flex flex-col justify-between space-y-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-indigo-950 flex items-center gap-2 mb-1">
                <span>⚙️</span> 学期期間・長期休み設定
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed mb-3">
                期間や長期休みを変更すると、各授業回に紐づいたテスト・オンデマンド日程も自動でスライドします。
              </p>

              <div className="space-y-2.5 text-xs">
                <div className="bg-white/80 p-2.5 rounded-lg border border-indigo-100 space-y-1.5">
                  <div className="font-bold text-indigo-900">前期</div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={firstPeriod.startDate}
                      onChange={(e) =>
                        handlePeriodChange("前期", "startDate", e.target.value)
                      }
                      className="flex-1 min-w-0 border border-slate-300 rounded px-1.5 py-1.5 text-[11px]"
                    />
                    <span className="text-slate-400">〜</span>
                    <input
                      type="date"
                      value={firstPeriod.endDate}
                      onChange={(e) =>
                        handlePeriodChange("前期", "endDate", e.target.value)
                      }
                      className="flex-1 min-w-0 border border-slate-300 rounded px-1.5 py-1.5 text-[11px]"
                    />
                  </div>
                </div>

                <div className="bg-white/80 p-2.5 rounded-lg border border-indigo-100 space-y-1.5">
                  <div className="font-bold text-indigo-900">後期</div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={secondPeriod.startDate}
                      onChange={(e) =>
                        handlePeriodChange("後期", "startDate", e.target.value)
                      }
                      className="flex-1 min-w-0 border border-slate-300 rounded px-1.5 py-1.5 text-[11px]"
                    />
                    <span className="text-slate-400">〜</span>
                    <input
                      type="date"
                      value={secondPeriod.endDate}
                      onChange={(e) =>
                        handlePeriodChange("後期", "endDate", e.target.value)
                      }
                      className="flex-1 min-w-0 border border-slate-300 rounded px-1.5 py-1.5 text-[11px]"
                    />
                  </div>
                </div>

                <div className="bg-white/90 p-2.5 rounded-lg border border-sky-200 space-y-1.5">
                  <div className="font-bold text-sky-900">
                    🏖️ 長期休み・連休を一括設定
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={bulkHolidayStart}
                      onChange={(e) => setBulkHolidayStart(e.target.value)}
                      className="flex-1 min-w-0 border border-slate-300 rounded px-1.5 py-1.5 text-[11px]"
                    />
                    <span className="text-slate-400">〜</span>
                    <input
                      type="date"
                      value={bulkHolidayEnd}
                      onChange={(e) => setBulkHolidayEnd(e.target.value)}
                      className="flex-1 min-w-0 border border-slate-300 rounded px-1.5 py-1.5 text-[11px]"
                    />
                  </div>
                  <input
                    type="text"
                    value={bulkHolidayName}
                    onChange={(e) => setBulkHolidayName(e.target.value)}
                    placeholder="名称（例：冬休み、GW、春休み）"
                    className="w-full border border-slate-300 rounded px-2 py-1.5 text-[11px]"
                  />
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={handleAddBulkHolidays}
                      className="flex-1 bg-sky-600 hover:bg-sky-700 text-white font-bold py-2 sm:py-1.5 rounded text-[11px] transition"
                    >
                      一括で休講にする
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveBulkHolidays}
                      className="px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold py-2 sm:py-1.5 rounded text-[11px] transition"
                    >
                      解除
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="text-[11px] text-slate-600 pt-2 border-t border-indigo-200/70">
              登録中の休講日：<strong>{academicData.holidays.length}日</strong> ／
              計算済みの授業日：<strong>{computedSessions.length}日</strong>
            </div>
          </section>
        </div>

        {/* ステータスメッセージ */}
        <div
          className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
            statusMsg.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-700"
              : statusMsg.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-white border-slate-200 text-slate-600"
          }`}
        >
          {statusMsg.text}
        </div>

        {/* メインタブ切り替え */}
        <div className="grid grid-cols-2 sm:flex border-b border-slate-300 gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("calendar")}
            className={`px-3 sm:px-6 py-3 text-xs sm:text-sm font-bold rounded-t-lg transition ${
              activeTab === "calendar"
                ? "bg-white text-indigo-700 border-t-2 border-x border-indigo-600 -mb-px"
                : "bg-slate-200/70 text-slate-600 hover:bg-slate-200"
            }`}
          >
            📅 カレンダー
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("timetable")}
            className={`px-3 sm:px-6 py-3 text-xs sm:text-sm font-bold rounded-t-lg transition ${
              activeTab === "timetable"
                ? "bg-white text-indigo-700 border-t-2 border-x border-indigo-600 -mb-px"
                : "bg-slate-200/70 text-slate-600 hover:bg-slate-200"
            }`}
          >
            🏫 時間割
          </button>
        </div>

        {/* タブ1：カレンダー */}
        {activeTab === "calendar" && (
          <section className="bg-white p-3.5 sm:p-5 rounded-b-xl sm:rounded-tr-xl shadow-sm border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3">
              <div className="inline-flex rounded-lg bg-slate-100 p-1 self-start">
                {(["前期", "後期"] as Semester[]).map((sem) => (
                  <button
                    key={sem}
                    type="button"
                    onClick={() => handleSemesterChange(sem)}
                    className={`px-4 py-1.5 text-xs sm:text-sm font-bold rounded-md transition ${
                      semester === sem
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {sem}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between sm:justify-center gap-3">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-100 text-xs sm:text-sm font-medium"
                >
                  ◀ 前月
                </button>
                <span className="font-bold text-sm sm:text-base">
                  {currentYear}年 {currentMonth}月
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-100 text-xs sm:text-sm font-medium"
                >
                  次月 ▶
                </button>
              </div>

              <button
                type="button"
                onClick={() => openCreateEventModal()}
                className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition"
              >
                ＋ 予定を手動追加
              </button>
            </div>

            {/* 凡例 */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px]">
              <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold">
                第N回
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold">
                休講
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border-l-2 border-amber-500">
                課題期限
              </span>
              <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 border-l-2 border-rose-500">
                テスト日程
              </span>
              <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 border-l-2 border-sky-500">
                オンデマンド
              </span>
              <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                🔗 = 授業回に自動追従
              </span>
            </div>

            {/* スマホ用リスト表示（md未満） */}
            <div className="md:hidden space-y-2">
              {monthDaysList.map(
                ({
                  dayNum,
                  dateStr,
                  dayIdx,
                  dayLabel,
                  dayEvents,
                  holidayInfo,
                  sessionInfo,
                }) => (
                  <div
                    key={dateStr}
                    onClick={() => setSelectedDateStr(dateStr)}
                    className={`p-3 rounded-xl border transition active:scale-[0.99] cursor-pointer ${
                      holidayInfo
                        ? "bg-slate-100/90 border-slate-200"
                        : dayEvents.length > 0
                        ? "bg-indigo-50/40 border-indigo-200"
                        : "bg-white border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`font-bold text-sm ${
                            dayIdx === 0
                              ? "text-rose-600"
                              : dayIdx === 6
                              ? "text-blue-600"
                              : "text-slate-800"
                          }`}
                        >
                          {currentMonth}/{dayNum}（{dayLabel}）
                        </span>
                        {holidayInfo && (
                          <span className="bg-slate-600 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
                            休: {holidayInfo.name}
                          </span>
                        )}
                        {!holidayInfo && sessionInfo && (
                          <span className="bg-indigo-100 text-indigo-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            {sessionInfo.dayOfWeek}曜 第{sessionInfo.sessionNumber}回
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400">詳細 ＞</span>
                    </div>

                    {dayEvents.length > 0 && (
                      <div className="mt-2 space-y-1.5">
                        {dayEvents.map((ev) => (
                          <div
                            key={ev.id}
                            className={`px-2.5 py-1.5 rounded text-xs ${getCategoryBadgeStyle(
                              ev.category
                            )}`}
                          >
                            <span className="font-bold mr-1">
                              {ev.sessionDay && ev.sessionNumber ? "🔗" : ""}[
                              {ev.category}]
                            </span>
                            <span>
                              {ev.courseName}: {ev.title}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              )}
            </div>

            {/* タブレット・PC用テーブル表示（md以上） */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse table-fixed min-w-[640px]">
                <thead>
                  <tr className="bg-slate-100 text-xs text-slate-600">
                    {["日", "月", "火", "水", "木", "金", "土"].map((d, i) => (
                      <th
                        key={d}
                        className={`border border-slate-200 p-2 ${
                          i === 0 ? "text-rose-600" : i === 6 ? "text-blue-600" : ""
                        }`}
                      >
                        {d}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from(
                    { length: Math.ceil(calendarCells.length / 7) },
                    (_, weekIdx) => (
                      <tr key={weekIdx}>
                        {calendarCells
                          .slice(weekIdx * 7, weekIdx * 7 + 7)
                          .map((dayNum, dayIdx) => {
                            const dateStr = dayNum
                              ? `${currentYear}-${String(currentMonth).padStart(
                                  2,
                                  "0"
                                )}-${String(dayNum).padStart(2, "0")}`
                              : "";
                            const dayEvents = dayNum
                              ? resolvedEvents.filter(
                                  (e) =>
                                    e.date === dateStr && e.semester === semester
                                )
                              : [];
                            const holidayInfo = dayNum
                              ? academicData.holidays.find((h) => h.date === dateStr)
                              : undefined;
                            const sessionInfo = dayNum
                              ? computedSessions.find((s) => s.date === dateStr)
                              : undefined;
                            const isWeekday = dayIdx >= 1 && dayIdx <= 5;

                            return (
                              <td
                                key={dayIdx}
                                onClick={() => {
                                  if (dayNum) setSelectedDateStr(dateStr);
                                }}
                                className={`border border-slate-200 p-1.5 h-32 align-top group transition ${
                                  dayNum
                                    ? "cursor-pointer hover:ring-2 hover:ring-inset hover:ring-indigo-300"
                                    : ""
                                } ${holidayInfo ? "bg-slate-100/90" : "bg-white"}`}
                              >
                                {dayNum && (
                                  <>
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                      <div className="flex items-center gap-1 flex-wrap">
                                        <span className="text-xs font-semibold text-slate-600">
                                          {dayNum}
                                        </span>
                                        {holidayInfo && (
                                          <span
                                            title={holidayInfo.name}
                                            className="bg-slate-600 text-white text-[10px] font-bold px-1.5 py-0.2 rounded truncate max-w-[70px]"
                                          >
                                            休: {holidayInfo.name}
                                          </span>
                                        )}
                                        {!holidayInfo && sessionInfo && (
                                          <span className="bg-indigo-100 text-indigo-800 text-[10px] font-bold px-1.5 py-0.2 rounded">
                                            {sessionInfo.dayOfWeek}第
                                            {sessionInfo.sessionNumber}回
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-0.5">
                                        {isWeekday && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleToggleHoliday(dateStr);
                                            }}
                                            className={`opacity-0 group-hover:opacity-100 text-[10px] font-bold px-1 rounded transition ${
                                              holidayInfo
                                                ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                                                : "bg-slate-200 text-slate-600 hover:bg-slate-300"
                                            }`}
                                          >
                                            {holidayInfo ? "戻" : "休"}
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openCreateEventModal(dateStr);
                                          }}
                                          className="opacity-0 group-hover:opacity-100 text-[11px] text-indigo-600 hover:bg-indigo-50 px-1 rounded transition"
                                        >
                                          ＋
                                        </button>
                                      </div>
                                    </div>

                                    <div className="space-y-1">
                                      {dayEvents.map((ev) => (
                                        <button
                                          key={ev.id}
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openEditEventModal(ev);
                                          }}
                                          className={`w-full text-left p-1 rounded text-[11px] leading-tight transition cursor-pointer ${getCategoryBadgeStyle(
                                            ev.category
                                          )}`}
                                          title={
                                            ev.sessionDay && ev.sessionNumber
                                              ? `${ev.sessionDay}曜・第${ev.sessionNumber}回に紐づけ済み（休暇設定に自動追従）`
                                              : "日付固定の予定"
                                          }
                                        >
                                          <div className="font-bold">
                                            {ev.sessionDay && ev.sessionNumber
                                              ? "🔗"
                                              : ""}
                                            [{ev.category}]
                                          </div>
                                          <div className="truncate">
                                            {ev.courseName}: {ev.title}
                                          </div>
                                        </button>
                                      ))}
                                    </div>
                                  </>
                                )}
                              </td>
                            );
                          })}
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* タブ2：時間割 */}
        {activeTab === "timetable" && (
          <section className="bg-white p-3.5 sm:p-5 rounded-b-xl sm:rounded-tr-xl shadow-sm border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex rounded-lg bg-slate-100 p-1 self-start">
                {(["前期", "後期"] as Semester[]).map((sem) => (
                  <button
                    key={sem}
                    type="button"
                    onClick={() => setSemester(sem)}
                    className={`px-4 py-1.5 text-xs sm:text-sm font-bold rounded-md transition ${
                      semester === sem
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {sem}時間割
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-3">
                <div className="text-xs sm:text-sm font-semibold text-slate-600">
                  合計単位：
                  <span className="text-indigo-700 text-base sm:text-lg font-bold ml-1">
                    {courses
                      .filter((c) => c.semester === semester)
                      .reduce((sum, c) => sum + c.credits, 0)}
                  </span>{" "}
                  単位
                </div>
                <button
                  type="button"
                  onClick={() => openCreateCourseModal("月", 1)}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition shadow-sm"
                >
                  ＋ 科目を追加
                </button>
              </div>
            </div>

            {/* スマホ用リスト表示（md未満） */}
            <div className="md:hidden space-y-4">
              {DAYS.map((day) => {
                const dayCourses = courses
                  .filter((c) => c.semester === semester && c.day === day)
                  .sort((a, b) => a.period - b.period);

                return (
                  <div
                    key={day}
                    className="border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <div className="bg-slate-100 px-3.5 py-2 flex items-center justify-between">
                      <span className="font-bold text-sm text-slate-700">
                        {day}曜日
                      </span>
                      <button
                        type="button"
                        onClick={() => openCreateCourseModal(day, 1)}
                        className="text-xs font-bold text-indigo-600 hover:underline"
                      >
                        ＋ 追加
                      </button>
                    </div>
                    <div className="p-2.5 space-y-2">
                      {dayCourses.length > 0 ? (
                        dayCourses.map((course) => (
                          <div
                            key={course.id}
                            className="bg-indigo-50/80 border-l-4 border-indigo-600 p-3 rounded-lg space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-[11px] font-bold text-indigo-700">
                                  {course.period}限
                                </div>
                                <div className="font-bold text-indigo-950 text-sm">
                                  {course.courseName}
                                </div>
                              </div>
                              <span className="shrink-0 bg-indigo-600 text-white text-[10px] font-bold px-2 py-0.5 rounded">
                                {course.credits}単位
                              </span>
                            </div>
                            <div className="text-xs text-slate-600">
                              評価基準：{course.gradingCriteria}
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-indigo-200/60">
                              <a
                                href={buildGoogleCalendarCourseUrl(course)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-bold px-2.5 py-1 rounded bg-blue-600 text-white"
                              >
                                Gカレンダー
                              </a>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditCourseModal(course)}
                                  className="text-xs font-semibold px-3 py-1 rounded bg-white text-indigo-700 border border-indigo-200"
                                >
                                  編集
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCourse(course)}
                                  className="text-xs font-semibold px-3 py-1 rounded bg-white text-rose-600 border border-rose-200"
                                >
                                  削除
                                </button>
                              </div>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-slate-400 py-2 text-center">
                          登録科目なし
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* タブレット・PC用テーブル表示（md以上） */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse text-sm min-w-[680px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-600">
                    <th className="border border-slate-200 p-2 w-14">時限</th>
                    {DAYS.map((day) => (
                      <th key={day} className="border border-slate-200 p-2 w-1/5">
                        {day}曜
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {PERIODS.map((period) => (
                    <tr key={period}>
                      <td className="border border-slate-200 p-2 text-center font-bold bg-slate-50">
                        {period}限
                      </td>
                      {DAYS.map((day) => {
                        const course = courses.find(
                          (c) =>
                            c.semester === semester &&
                            c.day === day &&
                            c.period === period
                        );
                        return (
                          <td
                            key={day}
                            className="border border-slate-200 p-2 h-40 align-top"
                          >
                            {course ? (
                              <div className="bg-indigo-50/80 border-l-4 border-indigo-600 p-2.5 rounded h-full flex flex-col justify-between">
                                <div>
                                  <div className="flex items-start justify-between gap-1">
                                    <span className="font-bold text-indigo-950 text-xs leading-snug">
                                      {course.courseName}
                                    </span>
                                    <span className="shrink-0 bg-indigo-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">
                                      {course.credits}単位
                                    </span>
                                  </div>
                                  <div className="mt-1.5 pt-1.5 border-t border-indigo-200/70">
                                    <div className="text-[10px] font-bold text-indigo-700">
                                      【評価基準】
                                    </div>
                                    <div className="text-[11px] text-slate-700 leading-tight mt-0.5 line-clamp-3">
                                      {course.gradingCriteria}
                                    </div>
                                  </div>
                                </div>

                                <div className="mt-2 pt-1.5 border-t border-indigo-200/60 flex items-center justify-between gap-1">
                                  <a
                                    href={buildGoogleCalendarCourseUrl(course)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-600 text-white hover:bg-blue-700 transition"
                                  >
                                    Gカレンダー
                                  </a>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => openEditCourseModal(course)}
                                      className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition"
                                    >
                                      編集
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCourse(course)}
                                      className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 transition"
                                    >
                                      削除
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openCreateCourseModal(day, period)}
                                className="w-full h-full min-h-[128px] flex items-center justify-center text-xs text-slate-300 hover:text-indigo-600 hover:bg-indigo-50/40 rounded border border-transparent hover:border-dashed hover:border-indigo-300 transition"
                              >
                                ＋ 追加
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* 日付詳細（拡大表示）モーダル */}
      {selectedDateStr && (() => {
        const selectedEvents = resolvedEvents.filter(
          (e) => e.date === selectedDateStr && e.semester === semester
        );
        const selectedHoliday = academicData.holidays.find(
          (h) => h.date === selectedDateStr
        );
        const selectedSession = computedSessions.find(
          (s) => s.date === selectedDateStr
        );
        const selectedDateObj = new Date(`${selectedDateStr}T00:00:00`);
        const dayIndex = selectedDateObj.getDay();
        const isWeekday = dayIndex >= 1 && dayIndex <= 5;
        const dayLabel = ["日", "月", "火", "水", "木", "金", "土"][dayIndex] ?? "";
        const scheduledCourses = selectedSession
          ? courses
              .filter(
                (c) =>
                  c.semester === selectedSession.semester &&
                  c.day === selectedSession.dayOfWeek
              )
              .sort((a, b) => a.period - b.period)
          : [];

        return (
          <div
            className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 z-50"
            onClick={() => setSelectedDateStr(null)}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[88vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg sm:text-xl font-bold text-slate-800">
                    {selectedDateStr}（{dayLabel}）
                  </h3>
                  {selectedHoliday ? (
                    <span className="bg-slate-600 text-white text-xs font-bold px-2.5 py-0.5 rounded-full">
                      休講・休日: {selectedHoliday.name}
                    </span>
                  ) : selectedSession ? (
                    <span className="bg-indigo-100 text-indigo-800 text-xs font-bold px-2.5 py-0.5 rounded-full">
                      {selectedSession.semester}・{selectedSession.dayOfWeek}曜 第
                      {selectedSession.sessionNumber}回
                    </span>
                  ) : (
                    <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2.5 py-0.5 rounded-full">
                      授業期間外 / 休日
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDateStr(null)}
                  className="text-slate-400 hover:text-slate-700 text-lg font-bold px-2 py-0.5 rounded-lg hover:bg-slate-100"
                >
                  ✕
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedDateStr;
                    setSelectedDateStr(null);
                    openCreateEventModal(target);
                  }}
                  className="flex-1 sm:flex-none bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3.5 py-2.5 sm:py-2 rounded-lg transition shadow-sm"
                >
                  ＋ この日に予定を追加
                </button>
                {isWeekday && (
                  <button
                    type="button"
                    onClick={() => handleToggleHoliday(selectedDateStr)}
                    className={`flex-1 sm:flex-none text-xs font-bold px-3.5 py-2.5 sm:py-2 rounded-lg border transition ${
                      selectedHoliday
                        ? "bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100"
                        : "bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200"
                    }`}
                  >
                    {selectedHoliday ? "授業実施日に戻す" : "休講・休日にする"}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-sm font-bold text-slate-700">
                  📌 この日の予定（{selectedEvents.length}件）
                </h4>
                {selectedEvents.length > 0 ? (
                  <div className="space-y-2">
                    {selectedEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className={`p-3 rounded-lg flex items-start justify-between gap-3 ${getCategoryBadgeStyle(
                          ev.category
                        )}`}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-bold">
                            {ev.sessionDay && ev.sessionNumber
                              ? `🔗 ${ev.sessionDay}曜第${ev.sessionNumber}回・`
                              : ""}
                            [{ev.category}] {ev.courseName}
                          </div>
                          <div className="text-sm font-semibold break-words">
                            {ev.title}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDateStr(null);
                            openEditEventModal(ev);
                          }}
                          className="shrink-0 bg-white/90 hover:bg-white text-slate-700 border border-slate-300 text-xs font-bold px-2.5 py-1.5 rounded-md transition"
                        >
                          編集
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-3">
                    この日に登録されている予定はありません。
                  </p>
                )}
              </div>

              {!selectedHoliday && selectedSession && (
                <div className="space-y-2">
                  <h4 className="text-sm font-bold text-slate-700">
                    🏫 この日の授業科目（{selectedSession.dayOfWeek}曜・第
                    {selectedSession.sessionNumber}回）
                  </h4>
                  {scheduledCourses.length > 0 ? (
                    <div className="space-y-2">
                      {scheduledCourses.map((c) => (
                        <div
                          key={c.id}
                          className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-3 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-indigo-950 text-sm">
                              {c.period}限：{c.courseName}
                            </span>
                            <span className="bg-indigo-600 text-white text-[10px] font-bold px-2 py-0.5 rounded">
                              {c.credits}単位
                            </span>
                          </div>
                          <div className="text-xs text-slate-600">
                            評価基準：{c.gradingCriteria}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-lg p-3">
                      {selectedSession.dayOfWeek}曜に登録されている科目はありません。
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 科目 編集・新規追加モーダル */}
      {editingCourse && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base sm:text-lg font-bold text-slate-800">
              {isCourseSchedulePrompt
                ? "⏰ 曜日・時限を入力してください"
                : isNewCourse
                ? "🏫 科目の新規追加"
                : "✏️ 科目の手動編集"}
            </h3>
            {isCourseSchedulePrompt && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg p-2.5">
                読み込んだ文章に「何曜何限」が含まれていませんでした。曜日・時限を選んで保存すると、試験・オンデマンド日程も各授業回に紐づいてカレンダーに反映されます。
              </div>
            )}
            <form onSubmit={handleSaveCourse} className="space-y-3 text-sm">
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    学期
                  </label>
                  <select
                    value={editingCourse.semester}
                    onChange={(e) =>
                      setEditingCourse({
                        ...editingCourse,
                        semester: e.target.value as Semester,
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  >
                    <option value="前期">前期</option>
                    <option value="後期">後期</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    曜日
                  </label>
                  <select
                    value={editingCourse.day}
                    onChange={(e) =>
                      setEditingCourse({
                        ...editingCourse,
                        day: e.target.value as DayOfWeek,
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  >
                    {DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}曜
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    時限
                  </label>
                  <select
                    value={editingCourse.period}
                    onChange={(e) =>
                      setEditingCourse({
                        ...editingCourse,
                        period: Number(e.target.value),
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  >
                    {PERIODS.map((p) => (
                      <option key={p} value={p}>
                        {p}限
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    科目名 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={editingCourse.courseName}
                    onChange={(e) =>
                      setEditingCourse({
                        ...editingCourse,
                        courseName: e.target.value,
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    単位数
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={editingCourse.credits}
                    onChange={(e) =>
                      setEditingCourse({
                        ...editingCourse,
                        credits: Number(e.target.value),
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  成績評価基準
                </label>
                <textarea
                  rows={3}
                  value={editingCourse.gradingCriteria}
                  onChange={(e) =>
                    setEditingCourse({
                      ...editingCourse,
                      gradingCriteria: e.target.value,
                    })
                  }
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingCourse(null);
                    setIsCourseSchedulePrompt(false);
                    setPendingSyllabusText("");
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                >
                  保存する
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* カレンダー予定 編集・新規追加モーダル */}
      {editingEvent && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base sm:text-lg font-bold text-slate-800">
                {isNewEvent ? "📅 予定の新規追加" : "✏️ 予定の編集・削除"}
              </h3>
              {!isNewEvent && (
                <a
                  href={buildGoogleCalendarEventUrl(editingEvent)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition"
                >
                  📆 Googleカレンダーに追加
                </a>
              )}
            </div>

            <form onSubmit={handleSaveEvent} className="space-y-3 text-sm">
              {/* 紐づけモード切り替え */}
              <div className="bg-indigo-50/70 border border-indigo-200 rounded-lg p-3 space-y-2">
                <div className="text-xs font-bold text-indigo-900">
                  🔗 日付の決め方（休暇変更時の自動追従）
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      授業曜日（任意）
                    </label>
                    <select
                      value={editingEvent.sessionDay || ""}
                      onChange={(e) =>
                        setEditingEvent({
                          ...editingEvent,
                          sessionDay: (e.target.value || undefined) as
                            | DayOfWeek
                            | undefined,
                        })
                      }
                      className="w-full border border-slate-300 rounded-lg p-1.5 bg-white"
                    >
                      <option value="">日付を固定</option>
                      {DAYS.map((d) => (
                        <option key={d} value={d}>
                          {d}曜
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      第何回（任意）
                    </label>
                    <select
                      value={editingEvent.sessionNumber || ""}
                      onChange={(e) =>
                        setEditingEvent({
                          ...editingEvent,
                          sessionNumber: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                      className="w-full border border-slate-300 rounded-lg p-1.5 bg-white"
                    >
                      <option value="">未指定</option>
                      {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          第{n}回
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    {editingEvent.sessionDay && editingEvent.sessionNumber
                      ? "自動算出される日付"
                      : "日付"}
                  </label>
                  <input
                    type="date"
                    required
                    disabled={Boolean(
                      editingEvent.sessionDay && editingEvent.sessionNumber
                    )}
                    value={editingEvent.date}
                    onChange={(e) =>
                      setEditingEvent({ ...editingEvent, date: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2 disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    学期区分
                  </label>
                  <select
                    value={editingEvent.semester}
                    onChange={(e) =>
                      setEditingEvent({
                        ...editingEvent,
                        semester: e.target.value as Semester,
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  >
                    <option value="前期">前期</option>
                    <option value="後期">後期</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    カテゴリ
                  </label>
                  <select
                    value={editingEvent.category}
                    onChange={(e) =>
                      setEditingEvent({
                        ...editingEvent,
                        category: e.target.value as CalendarCategory,
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    対象科目名
                  </label>
                  <input
                    type="text"
                    value={editingEvent.courseName}
                    onChange={(e) =>
                      setEditingEvent({
                        ...editingEvent,
                        courseName: e.target.value,
                      })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  予定の内容 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editingEvent.title}
                  onChange={(e) =>
                    setEditingEvent({ ...editingEvent, title: e.target.value })
                  }
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                {!isNewEvent ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteEvent(editingEvent)}
                    className="px-3 py-2 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 hover:bg-rose-100 font-semibold"
                  >
                    削除
                  </button>
                ) : (
                  <div />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                  >
                    保存する
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}