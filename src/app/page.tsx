"use client";

import { useState } from "react";
import {
  CalendarEvent,
  TimetableCourse,
  Semester,
  DayOfWeek,
  ParsedSyllabusResult,
} from "@/lib/scheduler";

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

const DAYS: DayOfWeek[] = ["月", "火", "水", "木", "金"];
const PERIODS = [1, 2, 3, 4, 5];

export default function Home() {
  const [rawText, setRawText] = useState("");
  const [activeTab, setActiveTab] = useState<"calendar" | "timetable">("calendar");
  const [semester, setSemester] = useState<Semester>("後期");
  const [currentYear, setCurrentYear] = useState(2026);
  const [currentMonth, setCurrentMonth] = useState(11);

  const [events, setEvents] = useState<CalendarEvent[]>(SAMPLE_EVENTS);
  const [courses, setCourses] = useState<TimetableCourse[]>(SAMPLE_COURSES);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "info" | "success" | "error";
    text: string;
  }>({
    type: "info",
    text: "シラバスや連絡文をコピペしてボタンを押すと、Gemini AIが自動仕分けします",
  });

  const handleSemesterChange = (nextSemester: Semester) => {
    setSemester(nextSemester);
    if (nextSemester === "前期") {
      setCurrentYear(2026);
      setCurrentMonth(6);
    } else {
      setCurrentYear(2026);
      setCurrentMonth(11);
    }
  };

  // Gemini AI API を呼び出して自動仕分け実行
  const handleAnalyzeText = async () => {
    if (!rawText.trim() || isAnalyzing) return;

    setIsAnalyzing(true);
    setStatusMsg({ type: "info", text: "🤖 Gemini AI が文章を解析・仕分け中です..." });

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

      const parsed = data as ParsedSyllabusResult;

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

      setStatusMsg({
        type: "success",
        text: `✨ AI仕分け完了：カレンダー日程 ${parsed.calendarEvents.length}件、時間割科目 ${parsed.timetableCourses.length}件 を格納しました！`,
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
        return "bg-amber-100 text-amber-900 border-l-2 border-amber-500";
      case "テスト日程":
        return "bg-rose-100 text-rose-900 border-l-2 border-rose-500";
      case "オンデマンド日程":
        return "bg-sky-100 text-sky-900 border-l-2 border-sky-500";
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800 p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* ヘッダー */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 pb-4 gap-2">
          <div>
            <h1 className="text-2xl font-bold text-indigo-700">AI-Scheduler</h1>
            <p className="text-sm text-slate-500">
              シラバスや学校連絡をコピペするだけで、AIが「カレンダー」と「時間割」に自動仕分けする学生向けプラットフォーム
            </p>
          </div>
          <span className="inline-block bg-indigo-100 text-indigo-800 text-xs font-bold px-3 py-1 rounded-full self-start sm:self-auto">
            Gemini 2.5 Flash 搭載
          </span>
        </header>

        {/* AIテキスト入力スペース */}
        <section className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
            <h2 className="text-base font-bold flex items-center gap-2">
              <span>🤖</span> AIテキスト入力スペース
            </h2>
            <button
              type="button"
              onClick={() =>
                setRawText(
                  "【シラバス情報】\n講義名: 人工知能概論（後期・木曜2限・2単位）\n成績評価基準: 期末筆記試験 50%、中間レポート課題 30%、毎回の小テスト 20%\n\n【先生からの連絡】\n皆さんお疲れ様です。来週11月29日までに第3回レポート課題をLMSに提出してください。また、12月5日の講義回は学会出張のためオンデマンド動画配信となります。なお、期末テストは1月21日の授業時間内に実施します。"
                )
              }
              className="text-xs text-indigo-600 hover:underline self-start sm:self-auto"
            >
              長文のシラバス＆連絡メール例をセットする
            </button>
          </div>
          <textarea
            className="w-full h-32 p-3 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="ここにシラバスや講義の連絡メールをそのまま貼り付けてください（定型文でなくてもAIが文脈を読み取って自動判別します）"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            disabled={isAnalyzing}
          />
          <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div
              className={`text-xs font-medium ${
                statusMsg.type === "error"
                  ? "text-rose-600"
                  : statusMsg.type === "success"
                  ? "text-emerald-700"
                  : "text-slate-500"
              }`}
            >
              {statusMsg.text}
            </div>
            <button
              onClick={handleAnalyzeText}
              disabled={isAnalyzing || !rawText.trim()}
              className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-sm font-bold px-5 py-2.5 rounded-lg transition shadow-sm"
            >
              {isAnalyzing ? "AI解析中..." : "AIで自動仕分け・格納する"}
            </button>
          </div>
        </section>

        {/* 2つのメインタブ切り替え */}
        <div className="flex border-b border-slate-300 gap-2">
          <button
            onClick={() => setActiveTab("calendar")}
            className={`px-6 py-3 text-sm font-bold rounded-t-lg transition ${
              activeTab === "calendar"
                ? "bg-white text-indigo-700 border-t-2 border-x border-indigo-600 -mb-px"
                : "bg-slate-200/70 text-slate-600 hover:bg-slate-200"
            }`}
          >
            📅 1. カレンダー（課題・テスト・オンデマンド）
          </button>
          <button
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
                  onClick={() => {
                    if (currentMonth === 1) {
                      setCurrentYear((y) => y - 1);
                      setCurrentMonth(12);
                    } else {
                      setCurrentMonth((m) => m - 1);
                    }
                  }}
                  className="px-3 py-1 border border-slate-300 rounded hover:bg-slate-100 text-sm"
                >
                  ◀ 前月
                </button>
                <span className="font-bold text-base">
                  {currentYear}年 {currentMonth}月（{semester}）
                </span>
                <button
                  onClick={() => {
                    if (currentMonth === 12) {
                      setCurrentYear((y) => y + 1);
                      setCurrentMonth(1);
                    } else {
                      setCurrentMonth((m) => m + 1);
                    }
                  }}
                  className="px-3 py-1 border border-slate-300 rounded hover:bg-slate-100 text-sm"
                >
                  次月 ▶
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border-l-2 border-amber-500">
                  課題期限
                </span>
                <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-900 border-l-2 border-rose-500">
                  テスト日程
                </span>
                <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 border-l-2 border-sky-500">
                  オンデマンド日程
                </span>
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

                            return (
                              <td
                                key={dayIdx}
                                className="border border-slate-200 p-1.5 h-28 align-top bg-white"
                              >
                                {dayNum && (
                                  <>
                                    <div className="text-xs font-semibold text-slate-500 mb-1">
                                      {dayNum}
                                    </div>
                                    <div className="space-y-1">
                                      {dayEvents.map((ev) => (
                                        <div
                                          key={ev.id}
                                          className={`p-1 rounded text-[11px] leading-tight ${getCategoryBadgeStyle(
                                            ev.category
                                          )}`}
                                        >
                                          <div className="font-bold">
                                            [{ev.category}]
                                          </div>
                                          <div className="truncate" title={ev.title}>
                                            {ev.courseName}: {ev.title}
                                          </div>
                                        </div>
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
            <div className="flex items-center justify-between">
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                {(["前期", "後期"] as Semester[]).map((sem) => (
                  <button
                    key={sem}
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
              <div className="text-sm font-semibold text-slate-600">
                登録合計単位数：
                <span className="text-indigo-700 text-lg font-bold ml-1">
                  {courses
                    .filter((c) => c.semester === semester)
                    .reduce((sum, c) => sum + c.credits, 0)}
                </span>{" "}
                単位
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
                            className="border border-slate-200 p-2 h-32 align-top"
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
                                </div>
                                <div className="mt-2 pt-1.5 border-t border-indigo-200/70">
                                  <div className="text-[10px] font-bold text-indigo-700">
                                    【評価基準】
                                  </div>
                                  <div className="text-[11px] text-slate-700 leading-tight mt-0.5">
                                    {course.gradingCriteria}
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="text-xs text-slate-300 text-center pt-10">
                                －
                              </div>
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
    </main>
  );
}