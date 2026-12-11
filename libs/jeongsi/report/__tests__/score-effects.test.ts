import { convertScore } from "../../engine/convert-score";
import {
  baseScore,
  makeEvaluation,
  makePlan,
  percentileFormula,
} from "../../engine/__tests__/fixtures";
import {
  buildScoreBreakdown,
  composeGroupNotes,
  composeScoreNotes,
  composeScoreReasons,
  computeAreaEffects,
} from "../score-effects";

import type { ScoreBreakdown } from "../../report-types";

const breakdown = (
  overrides: Partial<ScoreBreakdown> = {}
): ScoreBreakdown => ({
  areas: [
    { area: "korean", ratio: 40, earned: 380, max: 400 },
    { area: "math", ratio: 30, earned: 240, max: 300 },
    { area: "english", ratio: 10, earned: 95, max: 100 },
    { area: "inquiry", ratio: 20, earned: 180, max: 200 },
  ],
  englishVsFirstGrade: -5,
  historyAdjustment: 0,
  bonusAdjustment: 0,
  convertedScore: 895,
  totalScore: 1000,
  ...overrides,
});

describe("computeAreaEffects", () => {
  it("영어를 빼고 국·수·탐 득실을 계산하며 합은 0 이다", () => {
    // Arrange & Act
    const effects = computeAreaEffects(breakdown());

    // Assert
    expect(effects.map((effect) => effect.area)).toEqual([
      "korean",
      "math",
      "inquiry",
    ]);
    const sum = effects.reduce((total, effect) => total + effect.points, 0);
    expect(Math.abs(sum)).toBeLessThan(1e-9);
    // 국어 95% 득점 > 전체 89% → 더 받음, 수학 80% → 덜 받음
    expect(effects[0].points).toBeGreaterThan(0);
    expect(effects[1].points).toBeLessThan(0);
  });
});

describe("composeScoreReasons", () => {
  it("실제 점수로 쓰고 대학 사이에 같은 문장을 두지 않는다", () => {
    // Arrange
    const items = [
      { university: "가대학교", breakdown: breakdown() },
      { university: "나대학교", breakdown: breakdown() },
    ];

    // Act
    const reasons = composeScoreReasons(items, 2);

    // Assert
    expect(reasons[0]).toContain("내 점수는 895점(만점 1000점)");
    expect(reasons[0]).toContain("국어 40% 반영으로");
    expect(reasons[0]).toContain("영어 2등급이라 1등급보다 5점 낮게");
    const sentences = reasons.flatMap((reason) =>
      reason.split(/(?<=[.!?])\s+/)
    );
    expect(new Set(sentences).size).toBe(sentences.length);
  });
});

describe("buildScoreBreakdown", () => {
  it("영역 점수와 영어·한국사·가산점 가감을 더하면 환산점수가 된다", () => {
    // Arrange — 영어·한국사를 비율 밖에서 더하는 환산식
    const plan = makePlan({ formula: percentileFormula });
    const { convertedScore } = convertScore(baseScore, percentileFormula);
    const evaluation = makeEvaluation({ plan, convertedScore });

    // Act
    const result = buildScoreBreakdown(evaluation, baseScore);

    // Assert
    const areaSum = result.areas.reduce((sum, area) => sum + area.earned, 0);
    const total =
      areaSum +
      (result.englishAdjustment ?? 0) +
      result.historyAdjustment +
      result.bonusAdjustment;
    expect(result.englishAdjustment).toBeGreaterThan(0);
    expect(result.historyAdjustment).toBeGreaterThan(0);
    expect(total).toBeCloseTo(result.convertedScore, 2);
  });
});

describe("composeScoreNotes", () => {
  it("강한 영역의 반영비율, 반영 영역과 탐구 과목, 영어 등급 영향을 계산 결과로 쓴다", () => {
    // Arrange
    const plan = makePlan({ formula: percentileFormula });
    const { convertedScore, inquiryUsage } = convertScore(
      baseScore,
      percentileFormula
    );
    const evaluation = makeEvaluation({ plan, convertedScore });
    const result = buildScoreBreakdown(evaluation, baseScore);

    // Act
    const notes = composeScoreNotes(evaluation, baseScore, result);

    // Assert
    expect(notes[0]).toMatch(/상대적으로 높은 영역은 (국어|수학|탐구)입니다/);
    expect(notes[1]).toContain(
      `반영한 탐구 과목은 ${inquiryUsage.subjects.join(", ")}입니다.`
    );
    expect(notes[2]).toContain(`영어 ${baseScore.english.grade}등급은`);
  });
});

describe("composeGroupNotes", () => {
  it("같은 군에서 판정 지표가 같은 후보와만 여유를 견준다", () => {
    // Arrange
    const items = [
      {
        university: "A대학교",
        department: "가학과",
        group: "가",
        judgement: { metric: "convertedScore", gapRatio: 2.3 },
      },
      {
        university: "B대학교",
        department: "나학과",
        group: "가",
        judgement: { metric: "convertedScore", gapRatio: 1.1 },
      },
      {
        university: "C대학교",
        department: "다학과",
        group: "가",
        judgement: { metric: "percentile", gapRatio: 3 },
      },
      {
        university: "D대학교",
        department: "라학과",
        group: "나",
        judgement: { metric: "convertedScore", gapRatio: 0.5 },
      },
    ];

    // Act
    const notes = composeGroupNotes(items);

    // Assert
    expect(notes[0]).toBe(
      "같은 가군 후보 B대학교 나학과보다 기준컷 대비 여유가 만점 대비 1.2% 큽니다. 같은 군에서는 한 곳만 지원하므로 둘 중 하나를 고릅니다."
    );
    expect(notes[1]).toContain(
      "A대학교 가학과보다 기준컷 대비 여유가 만점 대비 1.2% 작습니다"
    );
    expect(notes[2]).toBeUndefined();
    expect(notes[3]).toBeUndefined();
  });
});
