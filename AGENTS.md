# AI-Scheduler - Agent Guidelines & Verification Harness

## Source of Truth
- All implementation must strictly follow `SPEC.md`.

## Core Architecture Rules
1. **Strict Separation of Concerns**:
   - `src/lib/schema.ts`: Zod schemas defining CalendarEvents (課題期限, テスト日程, オンデマンド日程) and TimetableCourses (科目名, 単位数, 評価基準).
   - `src/lib/parser.ts` & `src/app/api/parse/route.ts`: AI text classification & extraction engine. Must validate outputs with Zod.
   - `src/app/page.tsx`: Clean tabbed UI ("カレンダー" with 前期/後期 toggle, and "時間割" displaying credits & grading criteria).
2. **Verification First**:
   - Always run `npm test` and `npm run build` before committing changes.