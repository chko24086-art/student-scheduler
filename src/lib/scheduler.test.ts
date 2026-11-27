import { describe, it, expect } from "vitest";
import { parseRawTextToSchedule, detectSemesterFromMonth } from "./scheduler";

describe("AI-Scheduler 仕様書準拠テスト", () => {
  it("月から前期（4〜9月）と後期（10〜3月）を正しく判別できること", () => {
    expect(detectSemesterFromMonth(5)).toBe("前期");
    expect(detectSemesterFromMonth(9)).toBe("前期");
    expect(detectSemesterFromMonth(10)).toBe("後期");
    expect(detectSemesterFromMonth(1)).toBe("後期");
  });

  it("シラバス文から時間割（科目名・単位数・評価基準）を抽出できること", () => {
    const text = `
      科目名：データベース論
      水曜3限 2単位
      評価基準：期末試験60%、レポート課題40%
    `;
    const result = parseRawTextToSchedule(text);
    expect(result.timetableCourses).toHaveLength(1);
    expect(result.timetableCourses[0].courseName).toBe("データベース論");
    expect(result.timetableCourses[0].day).toBe("水");
    expect(result.timetableCourses[0].period).toBe(3);
    expect(result.timetableCourses[0].credits).toBe(2);
    expect(result.timetableCourses[0].gradingCriteria).toBe("期末試験60%、レポート課題40%");
  });

  it("連絡文から課題期限・テスト日程・オンデマンド日程を自動仕分けできること", () => {
    const text = `
      【情報システム概論】
      11月28日 第2回レポート課題提出締切
      12月10日 第8回はオンデマンド日程として動画を配信します
      1月20日 期末テスト日程
    `;
    const result = parseRawTextToSchedule(text);
    expect(result.calendarEvents).toHaveLength(3);
    expect(result.calendarEvents[0].category).toBe("課題期限");
    expect(result.calendarEvents[1].category).toBe("オンデマンド日程");
    expect(result.calendarEvents[2].category).toBe("テスト日程");
  });
});