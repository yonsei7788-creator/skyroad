// ============================================================
// 대학별 실제 점수 설명 (specs/014 D1·D2)
//
// "국어 강점·수학 약점" 같은 영역 서술 대신, 대학 환산식을 내 성적에 그대로
// 적용했을 때 몇 점을 받는지와 그 점수가 어디서 갈리는지를 실제 점수로 쓴다.
// 모든 값은 환산식 계산 결과(ScoreBreakdown)에서 바로 나온다. 추정이 없다.
//
// 영역 구성 득실: 각 영역에서 받은 점수 − (그 영역 만점 × 전체 득점률).
//   모든 영역 성적이 같았을 때와 비교해 반영비율 때문에 더 받거나 덜 받는 점수다.
//   합은 0 이다(반영비율이 점수를 영역 사이에서 옮길 뿐이다).
// ============================================================

import {
  calcEnglishLoss,
  convertScore,
  resolveAreaRatios,
  scoringRange,
} from "../engine/convert-score.ts";
import type { ScoreBreakdown, UnitJudgement } from "../report-types.ts";
import type { JeongsiAnalysis, PlanEvaluation, ScoreArea } from "../types.ts";

const AREA_LABEL: Record<ScoreArea, string> = {
  korean: "국어",
  math: "수학",
  english: "영어",
  inquiry: "탐구",
};

/** 만점 대비 이 비율(%) 미만의 득실은 문장에서 다루지 않는다 */
const MEANINGFUL_PERCENT = 0.1;

const round1 = (value: number): number => Math.round(value * 10) / 10;

const formatPoint = (value: number): string => {
  const rounded = round1(Math.abs(value));
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

const formatSigned = (value: number): string =>
  `${value > 0 ? "+" : value < 0 ? "−" : "±"}${formatPoint(value)}`;

/** 만점 대비 %. 기본점수가 있으면 만점 − 기본점수 기준 (scoringRange) */
const percentOfMax = (points: number, breakdown: ScoreBreakdown): number => {
  const range = breakdown.totalScore - (breakdown.baseScore ?? 0);
  return range > 0 ? (points / range) * 100 : 0;
};

/** 소수 셋째 자리 반올림 (엔진 roundTo3 와 같은 규칙) */
const round3 = (value: number): number =>
  Math.round((value + Number.EPSILON) * 1000) / 1000;

/** PART 2 대학별 실제 점수. 환산식을 학생 성적에 그대로 적용한 값이다 */
export const buildScoreBreakdown = (
  evaluation: PlanEvaluation,
  score: JeongsiAnalysis["input"]["score"]
): ScoreBreakdown => {
  const { formula } = evaluation.plan;
  const conversion = convertScore(score, formula);
  const ratios = resolveAreaRatios(score, formula);
  const areaOrder: ScoreArea[] =
    formula.english.type === "ratioIncluded"
      ? ["korean", "math", "english", "inquiry"]
      : ["korean", "math", "inquiry"];
  const areas = areaOrder
    .filter((area) => ratios[area] > 0)
    .map((area) => ({
      area,
      ratio: round3(ratios[area]),
      earned: round3(conversion.areaScores[area]),
      max: round3((ratios[area] / 100) * scoringRange(formula)),
    }));
  const englishVsFirstGrade =
    formula.english.type === "ratioIncluded" ||
    formula.english.type === "add" ||
    formula.english.type === "subtract"
      ? // calcEnglishLoss 는 만점 대비 % 라 점수로 되돌린다
        -round3(
          (calcEnglishLoss(formula, score.english.grade, ratios.english) *
            scoringRange(formula)) /
            100
        )
      : null;
  return {
    areas,
    englishVsFirstGrade,
    englishAdjustment: round3(conversion.englishAdjustment),
    historyAdjustment: round3(conversion.historyAdjustment),
    bonusAdjustment: round3(conversion.bonusAdjustment),
    convertedScore: evaluation.convertedScore,
    totalScore: formula.totalScore,
    ...(formula.baseScore ? { baseScore: formula.baseScore } : {}),
  };
};

/**
 * 대학별 상세의 점수 설명 문장 (컨설턴트 공통 코멘트 2026-12-12).
 * 상담자가 표를 보고 검산할 때 궁금해할 세 가지 — 강한 영역의 반영비율, 실제로 쓰인
 * 영역과 탐구 과목, 영어 등급의 영향 — 을 환산식 계산 결과로만 쓴다.
 */
export const composeScoreNotes = (
  evaluation: PlanEvaluation,
  score: JeongsiAnalysis["input"]["score"],
  breakdown: ScoreBreakdown
): string[] => {
  const { formula } = evaluation.plan;
  const notes: string[] = [];

  const percentiles: [ScoreArea, number][] = [
    ["korean", score.korean.percentile],
    ["math", score.math.percentile],
    ["inquiry", (score.inquiry1.percentile + score.inquiry2.percentile) / 2],
  ];
  const [strongest] = [...percentiles].sort((a, b) => b[1] - a[1]);
  const strongestArea = breakdown.areas.find(
    (area) => area.area === strongest[0]
  );
  notes.push(
    strongestArea
      ? `국어, 수학, 탐구 중 상대적으로 높은 영역은 ${AREA_LABEL[strongest[0]]}입니다. 이 대학에서는 해당 영역을 ${formatPoint(strongestArea.ratio)}% 반영합니다.`
      : `국어, 수학, 탐구 중 상대적으로 높은 영역은 ${AREA_LABEL[strongest[0]]}입니다. 이 대학의 이번 계산에는 해당 영역이 쓰이지 않았습니다.`
  );

  const usedAreas = breakdown.areas.map((area) => AREA_LABEL[area.area]);
  const usesInquiry = breakdown.areas.some((area) => area.area === "inquiry");
  const { subjects } = convertScore(score, formula).inquiryUsage;
  notes.push(
    usesInquiry && subjects.length > 0
      ? `이 대학이 점수 계산에 사용한 영역은 ${usedAreas.join(", ")}이고, 반영한 탐구 과목은 ${subjects.join(", ")}입니다.`
      : `이 대학이 점수 계산에 사용한 영역은 ${usedAreas.join(", ")}입니다.`
  );

  const { grade } = score.english;
  const gradePoints =
    formula.english.type === "subtract"
      ? formula.english.penaltyByGrade[grade]
      : formula.english.scoreByGrade[grade];
  if (gradePoints !== undefined && breakdown.englishVsFirstGrade !== null) {
    const standing =
      formula.english.type === "subtract"
        ? `감점 ${formatPoint(gradePoints)}점`
        : `${formatPoint(gradePoints)}점`;
    notes.push(
      `영어 ${grade}등급은 이 대학 기준 ${standing}이며, 1등급과의 차이는 최종 환산점수 기준 ${formatPoint(breakdown.englishVsFirstGrade)}점입니다.`
    );
  }

  return notes;
};

export interface AreaEffect {
  area: ScoreArea;
  ratio: number;
  /** 반영비율 때문에 더 받거나(+) 덜 받는(−) 점수 */
  points: number;
  /** 같은 값의 만점 대비 % */
  percent: number;
}

/** 영역 구성 득실 */
export const computeAreaEffects = (breakdown: ScoreBreakdown): AreaEffect[] => {
  // 영어는 등급 점수표로 환산돼 백분위·표준점수 영역과 득점률을 같은 잣대로 견줄 수
  // 없다(3등급인데 "영어 반영으로 더 받는다"가 나왔다). 영어는 별도 문장으로 다룬다.
  const areas = breakdown.areas.filter((area) => area.area !== "english");
  const earned = areas.reduce((sum, area) => sum + area.earned, 0);
  const max = areas.reduce((sum, area) => sum + area.max, 0);
  if (max <= 0) return [];
  const rate = earned / max;
  return areas.map((area) => {
    const points = area.earned - area.max * rate;
    return {
      area: area.area,
      ratio: area.ratio,
      points,
      percent: percentOfMax(points, breakdown),
    };
  });
};

/** 득실이 가장 큰 영역(+)과 가장 작은 영역(−). 의미 없는 크기는 뺀다 */
const pickExtremeEffects = (
  effects: AreaEffect[]
): { gain: AreaEffect | null; loss: AreaEffect | null } => {
  const meaningful = effects.filter(
    (effect) => Math.abs(effect.percent) >= MEANINGFUL_PERCENT
  );
  const sorted = [...meaningful].sort((a, b) => b.points - a.points);
  const gain = sorted.find((effect) => effect.points > 0) ?? null;
  const loss =
    [...sorted].reverse().find((effect) => effect.points < 0) ?? null;
  return { gain, loss };
};

/**
 * 반영비율 때문에 더 받거나 덜 받는 점수 한 문장.
 * PART 2 대학별 설명과 PART 5 추천 이유 첫 문장이 같이 쓴다.
 */
export const composeAreaEffectSentence = (
  breakdown: ScoreBreakdown,
  variant = 0
): string => {
  const { gain, loss } = pickExtremeEffects(computeAreaEffects(breakdown));
  const label = (effect: AreaEffect) =>
    `${AREA_LABEL[effect.area]} ${formatPoint(effect.ratio)}% 반영`;
  if (gain && loss) {
    const forms = [
      `국어, 수학, 탐구 성적이 모두 같았을 때와 견주면 ${label(gain)}으로 ${formatPoint(gain.points)}점을 더 받고, ${label(loss)}으로 ${formatPoint(loss.points)}점을 덜 받습니다.`,
      `${label(gain)}에서 ${formatPoint(gain.points)}점을 더 얻고 ${label(loss)}에서 ${formatPoint(loss.points)}점을 덜 얻는 환산 구조입니다.`,
      `이 대학 환산식에서는 ${label(gain)}이 ${formatPoint(gain.points)}점을 보태고 ${label(loss)}이 ${formatPoint(loss.points)}점을 깎습니다.`,
    ];
    return forms[variant % forms.length];
  }
  const effect = gain ?? loss;
  if (effect) {
    const direction = effect.points > 0 ? "더" : "덜";
    const forms = [
      `국어, 수학, 탐구 성적이 모두 같았을 때와 견주면 ${label(effect)}으로 ${formatPoint(effect.points)}점을 ${direction} 받습니다.`,
      `${label(effect)}에서 ${formatPoint(effect.points)}점을 ${direction} 얻는 환산 구조입니다.`,
    ];
    return forms[variant % forms.length];
  }
  const forms = [
    "영역별 반영비율로 더 받거나 덜 받는 점수가 거의 없어, 영역 구성이 점수를 크게 바꾸지 않는 대학입니다.",
    "반영비율에 따른 영역별 득실이 거의 없는 환산 구조입니다.",
  ];
  return forms[variant % forms.length];
};

export interface ScoreReasonInput {
  university: string;
  breakdown: ScoreBreakdown;
  judgement?: UnitJudgement;
}

/** 목록에서 이 대학의 영어 손실 순위 문구 */
const englishRankPhrase = (
  index: number,
  items: ScoreReasonInput[]
): string | null => {
  const losses = items.map((item) =>
    item.breakdown.englishVsFirstGrade === null
      ? null
      : percentOfMax(-item.breakdown.englishVsFirstGrade, item.breakdown)
  );
  const own = losses[index];
  const comparable = losses.filter((loss): loss is number => loss !== null);
  if (own === null || comparable.length < 2) return null;
  const max = Math.max(...comparable);
  const min = Math.min(...comparable);
  if (max - min < MEANINGFUL_PERCENT) return null;
  if (own === max) return "목록에서 영어로 잃는 점수가 가장 큰 대학입니다";
  if (own === min) return "목록에서 영어로 잃는 점수가 가장 작은 대학입니다";
  return null;
};

/**
 * PART 2 대학별 설명. 세 문장 모두 환산식 계산값으로 쓴다.
 *  1. 내 환산점수와 기준컷 대비 차이
 *  2. 반영비율 때문에 더 받거나 덜 받는 점수 (영역 구성 득실)
 *  3. 영어 등급으로 달라지는 점수와 목록 안 비교
 */
export const composeScoreReason = (
  index: number,
  items: ScoreReasonInput[],
  englishGrade: number
): string => {
  const { breakdown, judgement } = items[index];
  const total = breakdown.totalScore;
  const sentences: string[] = [];

  // 가산점으로 만점을 넘으면 그 이유를 함께 밝힌다(만점보다 높은 점수가 오류처럼 보였다)
  const score = formatPoint(breakdown.convertedScore);
  const head =
    breakdown.convertedScore > total + 0.05
      ? `이 대학 환산식으로 내 점수는 ${score}점으로, 가산점이 더해져 만점 ${formatPoint(total)}점을 넘었습니다`
      : `이 대학 환산식으로 내 점수는 ${score}점(만점 ${formatPoint(total)}점)입니다`;
  if (judgement) {
    const gap = judgement.gapPoints;
    const unit = judgement.metric === "percentile" ? "평균 백분위" : "환산점수";
    const position =
      Math.abs(gap) < 0.05
        ? `기준컷과 같은 수준이라`
        : judgement.metric === "percentile"
          ? `이 대학 입결은 평균 백분위로 공개되어, 내 평균 백분위로 견주면 ${formatSigned(gap)}점 차이로`
          : `기준컷과 비교하면 ${unit} ${formatSigned(gap)}점으로`;
    sentences.push(`${head}. ${position} ${judgement.tier}에 해당합니다.`);
  } else {
    sentences.push(`${head}.`);
  }

  sentences.push(composeAreaEffectSentence(breakdown));

  const english = breakdown.englishVsFirstGrade;
  if (english === null) {
    sentences.push("영어 등급은 이 대학 환산점수에 반영되지 않습니다.");
  } else if (Math.abs(english) < 0.05) {
    sentences.push(
      englishGrade === 1
        ? "영어 1등급이라 영어에서 잃는 점수가 없습니다."
        : `영어 ${englishGrade}등급이어도 1등급과 같은 점수로 환산됩니다.`
    );
  } else {
    const rank = englishRankPhrase(index, items);
    const base = `영어 ${englishGrade}등급이라 1등급보다 ${formatPoint(english)}점 낮게 환산`;
    sentences.push(rank ? `${base}되며, ${rank}.` : `${base}됩니다.`);
  }

  return sentences.join(" ");
};

const splitSentenceList = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);

/**
 * 목록 전체의 대학별 설명. 한 섹션 안에서 같은 문장이 되풀이되면(같은 영어 감점,
 * 득실이 없는 대학 등) 대학 이름을 넣은 다른 표현으로 바꿔 모든 문장을 서로 다르게 한다.
 */
export const composeScoreReasons = (
  items: ScoreReasonInput[],
  englishGrade: number
): string[] => {
  const used = new Set<string>();
  const verdicts = composeGainVerdicts(items);
  return items.map((item, index) => {
    // 목록 전체에 해당하는 판단(예: 득실이 모두 비슷함)은 처음 한 번만 쓴다
    const verdict = used.has(verdicts[index]) ? [] : [verdicts[index]];
    const sentences = [
      ...splitSentenceList(composeScoreReason(index, items, englishGrade)),
      ...verdict,
    ].map((sentence) => {
      if (!used.has(sentence)) return sentence;
      const body = sentence.replace(
        /^국어, 수학, 탐구 성적이 모두 같았을 때와 견주면 /,
        ""
      );
      // "○○대학교도 영어 1등급도…"처럼 조사가 겹쳐 "에서는"으로 대학을 밝힌다
      return `${item.university}에서는 ${body}`;
    });
    sentences.forEach((sentence) => used.add(sentence));
    return sentences.join(" ");
  });
};

/**
 * 반영비율로 생기는 득실의 합 (만점 대비 %). 더 받는 점수만 보면 다른 영역에서 더 크게
 * 잃는 대학이 "가장 유리"로 나왔다. 만점이 대학마다 달라 점수가 아닌 %로 견준다.
 */
const netEffectPercent = (breakdown: ScoreBreakdown): number =>
  computeAreaEffects(breakdown).reduce(
    (total, effect) => total + effect.percent,
    0
  );

const formatSignedPercent = (percent: number): string =>
  `만점 대비 ${formatSigned(Math.round(percent * 10) / 10)}%`;

/**
 * 목록 안에서 견준 판단 문장. "강점이 산다" 같은 영역 서술 대신, 반영비율로
 * 생기는 득실의 합(만점 대비 %)을 목록 대학끼리 비교한다.
 */
export const composeGainVerdicts = (items: ScoreReasonInput[]): string[] => {
  const nets = items.map((item) => netEffectPercent(item.breakdown));
  const max = Math.max(...nets);
  const min = Math.min(...nets);
  return nets.map((net) => {
    if (items.length < 2 || max - min < MEANINGFUL_PERCENT) {
      return items.length < 2
        ? "목록에 견줄 다른 대학이 없어, 기준컷 대비 차이로 판단하시면 됩니다."
        : "반영비율에 따른 득실을 합하면 목록 대학끼리 비슷해, 기준컷 대비 차이로 고르시는 게 낫습니다.";
    }
    if (net === max) {
      return `반영비율에 따른 득실을 합하면 ${formatSignedPercent(net)}로 목록에서 가장 커, 같은 성적이 가장 유리하게 환산되는 대학입니다.`;
    }
    if (net === min) {
      return `반영비율에 따른 득실을 합하면 ${formatSignedPercent(net)}로 목록에서 가장 작아, 반영방식보다 기준컷 대비 차이를 보고 고를 대학입니다.`;
    }
    return "반영비율에 따른 득실의 합은 목록 중간 수준이라, 기준컷 대비 차이와 함께 판단할 대학입니다.";
  });
};

/**
 * PART 2 총평 — 목록 대학끼리 실제 점수로 견준다(모델을 부르지 않는다).
 * 모델 총평은 "A·B 가 유리… 다만 A 는 손실"처럼 한 문단 안에서 엇갈렸다(실측).
 */
export const composeMatchOverall = (
  items: ScoreReasonInput[],
  englishGrade: number
): string => {
  const sentences: string[] = [];
  const nets = items
    .map((item) => ({
      university: item.university,
      percent: netEffectPercent(item.breakdown),
    }))
    .sort((a, b) => b.percent - a.percent);
  const [best] = nets;
  const worst = nets[nets.length - 1];
  if (items.length >= 2 && best.percent - worst.percent >= MEANINGFUL_PERCENT) {
    sentences.push(
      `목록 ${items.length}곳 중 반영비율에 따른 득실을 합해 가장 유리한 곳은 ${best.university}(${formatSignedPercent(best.percent)})이고, 가장 불리한 곳은 ${worst.university}(${formatSignedPercent(worst.percent)})입니다.`
    );
  } else {
    sentences.push(
      `목록 ${items.length}곳은 반영비율에 따른 득실을 합하면 서로 비슷합니다. 영역별로 더 받는 점수가 커도 다른 영역에서 그만큼 덜 받는 곳이 있습니다.`
    );
  }

  const english = items
    .filter((item) => item.breakdown.englishVsFirstGrade !== null)
    .map((item) => ({
      university: item.university,
      loss: -(item.breakdown.englishVsFirstGrade ?? 0),
      percent: percentOfMax(
        -(item.breakdown.englishVsFirstGrade ?? 0),
        item.breakdown
      ),
    }))
    .sort((a, b) => b.percent - a.percent);
  if (
    english.length >= 2 &&
    english[0].percent - english[english.length - 1].percent >=
      MEANINGFUL_PERCENT
  ) {
    const [most] = english;
    const least = english[english.length - 1];
    sentences.push(
      `영어 ${englishGrade}등급으로 1등급보다 낮게 환산되는 점수는 만점 대비로 견주면 ${most.university}가 ${formatPoint(most.loss)}점(${formatPoint(most.percent)}%)으로 가장 크고, ${least.university}가 ${formatPoint(least.loss)}점(${formatPoint(least.percent)}%)으로 가장 작습니다.`
    );
  } else if (englishGrade === 1) {
    sentences.push(
      "영어 1등급이라 목록 대학 모두에서 영어로 잃는 점수가 없습니다."
    );
  } else {
    sentences.push(
      `영어 ${englishGrade}등급으로 달라지는 점수는 목록 대학 사이에 큰 차이가 없습니다.`
    );
  }
  sentences.push(
    "이 득실은 기준컷 대비 차이(PART 2)와 함께 보고, 기준컷 대비 차이가 비슷한 대학 사이에서 고르는 기준으로 쓰시면 됩니다."
  );
  return sentences.join(" ");
};

interface GroupNoteItem {
  university: string;
  department: string;
  group: string;
  judgement?: { metric: string; gapRatio: number };
}

/**
 * 같은 군의 다른 후보와 견준 문장. 같은 군에서는 한 곳만 지원하므로 둘 중
 * 무엇을 고를지의 근거가 된다(컨설턴트 요청 2026-12-12). 판정 지표가 같은
 * 후보끼리만 견준다 — 환산점수 격차와 백분위 격차는 단위가 다르다.
 */
export const composeGroupNotes = (
  items: GroupNoteItem[]
): (string | undefined)[] =>
  items.map((item, index) => {
    const { judgement } = item;
    if (!judgement) return undefined;
    const other = items.find(
      (candidate, otherIndex) =>
        otherIndex !== index &&
        candidate.group === item.group &&
        candidate.judgement?.metric === judgement.metric
    );
    if (!other?.judgement) return undefined;
    const diff = judgement.gapRatio - other.judgement.gapRatio;
    const amount =
      judgement.metric === "percentile"
        ? `백분위 ${Math.abs(diff).toFixed(1)}점`
        : `만점 대비 ${Math.abs(diff).toFixed(1)}%`;
    const name = `${other.university} ${other.department}`;
    const compared =
      Math.abs(diff) < 0.05
        ? `${name}도 기준컷 대비 여유가 비슷합니다`
        : `${name}보다 기준컷 대비 여유가 ${amount} ${diff > 0 ? "큽니다" : "작습니다"}`;
    return `같은 ${item.group}군 후보 ${compared}. 같은 군에서는 한 곳만 지원하므로 둘 중 하나를 고릅니다.`;
  });
