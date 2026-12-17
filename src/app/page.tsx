"use client";

import { useState, useEffect, useRef } from "react";
import {
  CalendarEvent,
  CalendarCategory,
  TimetableCourse,
  Semester,
  DayOfWeek,
  ParsedSyllabusResult,
  AcademicCalendarResult,
} from "@/lib/scheduler";
import {
  buildGoogleCalendarEventUrl,
  buildGoogleCalendarCourseUrl,
  generateICSContent,
} from "@/lib/googleCalendar";

const STORAGE_KEYS = {
  EVENTS: "ai_scheduler_events_v1",
  COURSES: "ai_scheduler_courses_v1",
  ACADEMIC: "ai_scheduler_academic_v1",
};

const SAMPLE_EVENTS: CalendarEvent[] = [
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

const EMPTY_ACADEMIC: AcademicCalendarResult = {
  periods: [],
  holidays: [],
  classSessions: [],
};

const DAYS: DayOfWeek[] = ["月", "火", "水", "木", "金"];
const PERIODS = [1, 2, 3, 4, 5];
const CATEGORIES: CalendarCategory[] = ["課題期限", "テスト日程", "オンデマンド日程"];

export default function Home() {
  const today = new Date();
  const [rawText, setRawText] = useState("");
  const [activeTab, setActiveTab] = useState<"calendar" | "timetable">("calendar");
  const [semester, setSemester] = useState<Semester>("後期");
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth() + 1);

  const [events, setEvents] = useState<CalendarEvent[]>(SAMPLE_EVENTS);
  const [courses, setCourses] = useState<TimetableCourse[]>(SAMPLE_COURSES);
  const [academicData, setAcademicData] =
    useState<AcademicCalendarResult>(EMPTY_ACADEMIC);

  const [isStorageLoaded, setIsStorageLoaded] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);
  const [selectedImageName, setSelectedImageName] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [statusMsg, setStatusMsg] = useState<{
    type: "info" | "success" | "error";
    text: string;
  }>({
    type: "info",
    text: "シラバスや連絡文のコピペ、または学事日程の画像・PDFを読み込ませるとAIが自動判別＆保存します",
  });

  // 科目編集・新規追加モーダル用 state
  const [editingCourse, setEditingCourse] = useState<TimetableCourse | null>(null);
  const [isNewCourse, setIsNewCourse] = useState(false);

  // カレンダー予定編集・新規追加モーダル用 state
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [isNewEvent, setIsNewEvent] = useState(false);

  // 初回マウント時に localStorage からデータを復元
  useEffect(() => {
    try {
      const savedEvents = localStorage.getItem(STORAGE_KEYS.EVENTS);
      const savedCourses = localStorage.getItem(STORAGE_KEYS.COURSES);
      const savedAcademic = localStorage.getItem(STORAGE_KEYS.ACADEMIC);
      if (savedEvents !== null) setEvents(JSON.parse(savedEvents));
      if (savedCourses !== null) setCourses(JSON.parse(savedCourses));
      if (savedAcademic !== null) setAcademicData(JSON.parse(savedAcademic));
    } catch (e) {
      console.error("Failed to load schedule from localStorage:", e);
    } finally {
      setIsStorageLoaded(true);
    }
  }, []);

  // 変更されるたびに localStorage へ自動保存
  useEffect(() => {
    if (!isStorageLoaded) return;
    try {
      localStorage.setItem(STORAGE_KEYS.EVENTS, JSON.stringify(events));
      localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(courses));
      localStorage.setItem(STORAGE_KEYS.ACADEMIC, JSON.stringify(academicData));
    } catch (e) {
      console.error("Failed to save schedule to localStorage:", e);
    }
  }, [events, courses, academicData, isStorageLoaded]);

  // 月切り替えハンドラ（安全な状態更新）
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

  // 学期切り替えハンドラ（学事日程の開始月へ自動ジャンプ）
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
    if (nextSemester === "前期") {
      setCurrentYear(2026);
      setCurrentMonth(4);
    } else {
      setCurrentYear(2026);
      setCurrentMonth(10);
    }
  };

  // 学事日程画像・PDFのアップロード＆AI解析
  const handleAcademicImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const maxBytes = 4 * 1024 * 1024;
    if (file.size > maxBytes) {
      setStatusMsg({
        type: "error",
        text: "⚠️ ファイルサイズが大きすぎます（4MB以下のPDFまたは画像を選択してください）。",
      });
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setSelectedImageName(file.name);
    setIsAnalyzingImage(true);
    const isPdf = file.type === "application/pdf";
    setStatusMsg({
      type: "info",
      text: `${
        isPdf ? "📄" : "🖼️"
      } 学事日程「${file.name}」をAIが読み取り中です（学期期間・休日・授業回数を解析中）...`,
    });

    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          const base64 = result.split(",")[1];
          resolve(base64);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const res = await fetch("/api/parse-academic-calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileBase64: base64Data,
          mimeType: file.type || (isPdf ? "application/pdf" : "image/png"),
        }),
      });

      const rawResponseText = await res.text();
      if (rawResponseText.trim().startsWith("<")) {
        throw new Error(
          res.status === 404
            ? "解析APIが見つかりません（404）。最新のコードを GitHub へ push して Vercel にデプロイしてください。"
            : `サーバーがタイムアウトまたはエラー応答（HTTP ${res.status}）を返しました。少し待つか、ページを画像化して再度お試しください。`
        );
      }

      const data = JSON.parse(rawResponseText);
      if (!res.ok) {
        throw new Error(data.error || "学事日程の解析に失敗しました");
      }

      const parsed = data as AcademicCalendarResult;
      setAcademicData(parsed);

      if (parsed.periods.length > 0) {
        const targetPeriod =
          parsed.periods.find((p) => p.semester === semester) ?? parsed.periods[0];
        setSemester(targetPeriod.semester);
        const [y, m] = targetPeriod.startDate.split("-").map(Number);
        if (y && m) {
          setCurrentYear(y);
          setCurrentMonth(m);
        }
      }

      setStatusMsg({
        type: "success",
        text: `🎓 学事日程の解析完了！学期期間 ${parsed.periods.length}件、休日・休講 ${parsed.holidays.length}日、授業回数マッピング ${parsed.classSessions.length}日分をカレンダーに反映しました！`,
      });
    } catch (err) {
      setStatusMsg({
        type: "error",
        text: `⚠️ 解析エラー: ${
          err instanceof Error ? err.message : "読み取りに失敗しました"
        }`,
      });
    } finally {
      setIsAnalyzingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Googleカレンダー一括インポート用 .ics ファイルダウンロード
  const handleExportICS = () => {
    const icsContent = generateICSContent(events, courses);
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
      text: "📆 Googleカレンダー取り込み用ファイル（.ics）をダウンロードしました！Googleカレンダーの「設定 ＞ インポート」から一括反映できます。",
    });
  };

  // 全データクリア
  const handleClearAll = () => {
    if (!window.confirm("登録されているすべての予定・時間割・学事日程を消去しますか？"))
      return;
    setEvents([]);
    setCourses([]);
    setAcademicData(EMPTY_ACADEMIC);
    setSelectedImageName("");
    setStatusMsg({
      type: "info",
      text: "🗑️ すべてのデータを消去しました。",
    });
  };

  // サンプルデータへ復元
  const handleResetToSample = () => {
    if (!window.confirm("現在のデータを初期サンプルデータに戻しますか？")) return;
    setEvents(SAMPLE_EVENTS);
    setCourses(SAMPLE_COURSES);
    setAcademicData(EMPTY_ACADEMIC);
    setStatusMsg({
      type: "info",
      text: "🔄 初期サンプルデータに復元しました。",
    });
  };

  // --- 科目削除・編集ハンドラ ---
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

    setStatusMsg({
      type: "success",
      text: `✅ 科目「${normalized.courseName}」（${normalized.semester}・${normalized.day}曜${normalized.period}限）を保存しました！`,
    });
    setEditingCourse(null);
  };

  // --- カレンダー予定削除・編集ハンドラ ---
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

  const openEditEventModal = (ev: CalendarEvent) => {
    setIsNewEvent(false);
    setEditingEvent({ ...ev });
  };

  const handleSaveEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent || !editingEvent.title.trim()) return;

    const normalized: CalendarEvent = {
      ...editingEvent,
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
      text: `✅ 予定「${normalized.title}」（${normalized.date}）を保存しました！`,
    });
    setEditingEvent(null);
  };

  const handleDeleteEvent = (ev: CalendarEvent) => {
    if (!window.confirm(`予定「${ev.title}」（${ev.date}）を削除しますか？`)) return;
    setEvents((prev) => prev.filter((item) => item.id !== ev.id));
    setEditingEvent(null);
    setStatusMsg({
      type: "info",
      text: `🗑️ 予定「${ev.title}」を削除しました。`,
    });
  };

  // テキスト解析 API 呼び出し
  const handleAnalyzeText = async () => {
    if (!rawText.trim() || isAnalyzing) return;

    setIsAnalyzing(true);
    setStatusMsg({ type: "info", text: "🤖 AI が文章を解析・仕分け中です..." });

    try {
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "解析に失敗しました");
      }

      const parsed = data as ParsedSyllabusResult & { source?: string };

      if (parsed.calendarEvents.length > 0) {
        setEvents((prev) => [...prev, ...parsed.calendarEvents]);
      }
      if (parsed.timetableCourses.length > 0) {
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
      }

      const engineNote =
        parsed.source === "fallback" ? "（高速ローカル解析モード）" : "";
      setStatusMsg({
        type: "success",
        text: `✨ AI仕分け完了${engineNote}：カレンダー日程 ${parsed.calendarEvents.length}件、時間割科目 ${parsed.timetableCourses.length}件 を保存しました！`,
      });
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

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* ヘッダー */}
        <header className="flex flex-col md:flex-row md:items-center justify-between border-b border-slate-200 pb-4 gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-bold text-indigo-700">AI-Scheduler</h1>
              <span className="bg-emerald-100 text-emerald-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full">
                自動保存 ON
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-0.5">
              シラバスや連絡文の解析、さらに学事日程画像・PDFのAI読み取りで授業回数・休日まで一元管理
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <button
              type="button"
              onClick={handleExportICS}
              className="text-xs font-bold px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition shadow-sm flex items-center gap-1"
            >
              📆 Googleカレンダーに一括同期 (.ics)
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="text-xs font-medium px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition"
            >
              全データクリア
            </button>
            <button
              type="button"
              onClick={handleResetToSample}
              className="text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 transition"
            >
              サンプルに戻す
            </button>
          </div>
        </header>

        {/* AI入力エリア（2カラム：左＝シラバス連絡テキスト / 右＝学事日程画像・PDF） */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* 左2カラム：シラバス・連絡文テキスト入力 */}
          <section className="lg:col-span-2 bg-white p-5 rounded-xl shadow-sm border border-slate-200 flex flex-col justify-between">
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <h2 className="text-base font-bold flex items-center gap-2">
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
                className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold px-5 py-2 rounded-lg transition shadow-sm"
              >
                {isAnalyzing ? "AI解析中..." : "AIで自動仕分け・格納する"}
              </button>
            </div>
          </section>

          {/* 右1カラム：学事日程（授業カレンダー画像・PDF）AI読み取り */}
          <section className="bg-gradient-to-br from-indigo-50/80 to-sky-50/80 p-5 rounded-xl shadow-sm border border-indigo-200 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold text-indigo-950 flex items-center gap-2 mb-1.5">
                <span>🗓️</span> 学事日程（画像 / PDF）AI読み取り
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed mb-3">
                大学の年間行事予定表・学事日程の<strong>画像またはPDF（4MB以下）</strong>をアップロードすると、<strong>学期期間・休日・各日の授業回数（第何回か）</strong>をAIが自動判別してカレンダーに反映します。
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                onChange={handleAcademicImageUpload}
                className="hidden"
              />

              <button
                type="button"
                disabled={isAnalyzingImage}
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3 px-4 border-2 border-dashed border-indigo-400 hover:border-indigo-600 bg-white/80 hover:bg-white rounded-lg text-sm font-bold text-indigo-700 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isAnalyzingImage
                  ? "⏳ ファイルをAI解析中..."
                  : "📄 学事日程の画像 / PDF を選択"}
              </button>

              {selectedImageName && (
                <div className="mt-2 text-[11px] text-slate-500 truncate">
                  読込ファイル: {selectedImageName}
                </div>
              )}
            </div>

            {/* 抽出済み学事日程サマリー */}
            {academicData.periods.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-indigo-200/70 text-[11px] space-y-1">
                <div className="font-bold text-indigo-900">📌 認識済みの学期期間：</div>
                {academicData.periods.map((p, idx) => (
                  <div key={idx} className="text-slate-700">
                    ・<strong>{p.semester}</strong>: {p.startDate} 〜 {p.endDate}
                  </div>
                ))}
                <div className="text-slate-500 pt-0.5">
                  （休日 {academicData.holidays.length}日 / 授業実施{" "}
                  {academicData.classSessions.length}日 反映済）
                </div>
              </div>
            )}
          </section>
        </div>

        {/* 共通ステータスメッセージバー */}
        <div
          className={`px-4 py-2.5 rounded-lg text-xs font-medium border ${
            statusMsg.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-700"
              : statusMsg.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-white border-slate-200 text-slate-600"
          }`}
        >
          {statusMsg.text}
        </div>

        {/* 2つのメインタブ切り替え */}
        <div className="flex border-b border-slate-300 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("calendar")}
            className={`px-6 py-3 text-sm font-bold rounded-t-lg transition ${
              activeTab === "calendar"
                ? "bg-white text-indigo-700 border-t-2 border-x border-indigo-600 -mb-px"
                : "bg-slate-200/70 text-slate-600 hover:bg-slate-200"
            }`}
          >
            📅 1. カレンダー（課題・テスト・オンデマンド・授業回数）
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("timetable")}
            className={`px-6 py-3 text-sm font-bold rounded-t-lg transition ${
              activeTab === "timetable"
                ? "bg-white text-indigo-700 border-t-2 border-x border-indigo-600 -mb-px"
                : "bg-slate-200/70 text-slate-600 hover:bg-slate-200"
            }`}
          >
            🏫 2. 時間割（科目名・単位数・評価基準）
          </button>
        </div>

        {/* タブ1：カレンダー */}
        {activeTab === "calendar" && (
          <section className="bg-white p-5 rounded-b-xl rounded-tr-xl shadow-sm border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                {(["前期", "後期"] as Semester[]).map((sem) => (
                  <button
                    key={sem}
                    type="button"
                    onClick={() => handleSemesterChange(sem)}
                    className={`px-4 py-1.5 text-sm font-bold rounded-md transition ${
                      semester === sem
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {sem}カレンダー
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="px-3 py-1 border border-slate-300 rounded hover:bg-slate-100 text-sm"
                >
                  ◀ 前月
                </button>
                <span className="font-bold text-base">
                  {currentYear}年 {currentMonth}月（{semester}）
                </span>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="px-3 py-1 border border-slate-300 rounded hover:bg-slate-100 text-sm"
                >
                  次月 ▶
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold">
                  第N回（授業回）
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-bold">
                  休日・休講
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
                <button
                  type="button"
                  onClick={() => openCreateEventModal()}
                  className="ml-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-3 py-1.5 rounded-lg transition"
                >
                  ＋ 予定を手動追加
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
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
                              ? events.filter(
                                  (e) =>
                                    e.date === dateStr && e.semester === semester
                                )
                              : [];
                            const holidayInfo = dayNum
                              ? academicData.holidays.find((h) => h.date === dateStr)
                              : undefined;
                            const sessionInfo = dayNum
                              ? academicData.classSessions.find(
                                  (s) => s.date === dateStr
                                )
                              : undefined;

                            const scheduledCoursesOnDay = sessionInfo
                              ? courses.filter(
                                  (c) =>
                                    c.semester === sessionInfo.semester &&
                                    c.day === sessionInfo.dayOfWeek
                                )
                              : [];

                            return (
                              <td
                                key={dayIdx}
                                className={`border border-slate-200 p-1.5 h-32 align-top group ${
                                  holidayInfo ? "bg-slate-100/80" : "bg-white"
                                }`}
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
                                            className="bg-slate-600 text-white text-[10px] font-bold px-1.5 py-0.2 rounded truncate max-w-[76px]"
                                          >
                                            休: {holidayInfo.name}
                                          </span>
                                        )}
                                        {!holidayInfo && sessionInfo && (
                                          <span
                                            title={
                                              scheduledCoursesOnDay.length > 0
                                                ? `対象科目: ${scheduledCoursesOnDay
                                                    .map((c) => c.courseName)
                                                    .join(", ")}`
                                                : `${sessionInfo.dayOfWeek}曜第${sessionInfo.sessionNumber}回`
                                            }
                                            className="bg-indigo-100 text-indigo-800 text-[10px] font-bold px-1.5 py-0.2 rounded"
                                          >
                                            {sessionInfo.dayOfWeek}第
                                            {sessionInfo.sessionNumber}回
                                          </span>
                                        )}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => openCreateEventModal(dateStr)}
                                        title={`${dateStr} に予定を追加`}
                                        className="opacity-0 group-hover:opacity-100 text-[11px] text-indigo-600 hover:bg-indigo-50 px-1 rounded transition"
                                      >
                                        ＋
                                      </button>
                                    </div>

                                    <div className="space-y-1">
                                      {dayEvents.map((ev) => (
                                        <button
                                          key={ev.id}
                                          type="button"
                                          onClick={() => openEditEventModal(ev)}
                                          className={`w-full text-left p-1 rounded text-[11px] leading-tight transition cursor-pointer ${getCategoryBadgeStyle(
                                            ev.category
                                          )}`}
                                          title="クリックして編集・Googleカレンダー登録"
                                        >
                                          <div className="font-bold">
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
          <section className="bg-white p-5 rounded-b-xl rounded-tr-xl shadow-sm border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                {(["前期", "後期"] as Semester[]).map((sem) => (
                  <button
                    key={sem}
                    type="button"
                    onClick={() => setSemester(sem)}
                    className={`px-4 py-1.5 text-sm font-bold rounded-md transition ${
                      semester === sem
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {sem}時間割
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-4">
                <div className="text-sm font-semibold text-slate-600">
                  登録合計単位数：
                  <span className="text-indigo-700 text-lg font-bold ml-1">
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
                  ＋ 科目を手動追加
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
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
                                    title="Googleカレンダーに毎週の授業予定として登録"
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

      {/* 科目 編集・新規追加モーダル */}
      {editingCourse && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-800">
              {isNewCourse ? "🏫 科目の新規追加" : "✏️ 科目の手動編集（曜日・時限変更可）"}
            </h3>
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
                    placeholder="例：ソフトウェアクリエイション2"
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
                  placeholder="例：レポート80%、成果発表会20%"
                  className="w-full border border-slate-300 rounded-lg p-2"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingCourse(null)}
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
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-800">
                {isNewEvent ? "📅 予定の新規追加" : "✏️ 予定の手動編集・削除"}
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
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    日付
                  </label>
                  <input
                    type="date"
                    required
                    value={editingEvent.date}
                    onChange={(e) =>
                      setEditingEvent({ ...editingEvent, date: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-2"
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
                    placeholder="例：データベース論"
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
                  placeholder="例：第3回レポート提出期限"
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
                    この予定を削除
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