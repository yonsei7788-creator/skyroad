// ============================================================
// 정시 분석 오케스트레이션
//
// JeongsiInput → JeongsiAnalysis 단일 진입점.
// 흐름: 데이터 로드 → 성적 진단 → 희망조건 필터 → 모집단위별
// (제한 판정 → 환산 → 민감도 → 입결 분류 → 유리도) → 추천·조합.
// AI 는 이 결과물에 문장만 덧붙인다.
// ============================================================

import {
  DEPARTMENT_CATEGORY_MAP,
  getCategoryForDepartment,
} from "@/libs/report/constants/department-category-map";

import {
  loadAdmissionPlans,
  loadAdmissionResultIndex,
  loadExcludedUnits,
} from "../data";
import { calcAdvantageScore } from "./advantage";
import {
  COMPETITION_SURGE_RATIO,
  FILL_RATE_SIGNAL,
  FINAL_QUOTA_SIGNAL_RATIO,
  GAP_BANDS,
  RESULT_YEAR_WEIGHTS,
  SNIPING_MIN_GAP,
  classifyPlan,
  isSmallQuota,
} from "./classify";
import {
  addSnipingCombination,
  buildCombinations,
  markRecommendedCombination,
} from "./combination";
import { buildCutMovement, passRateFor } from "./cut-movement";
import {
  calcEnglishLoss,
  calcPercentileByBasis,
  calcSensitivity,
  lacksConvertibleInquiry,
  calcSimpleAveragePercentile,
  calcWeightedPercentile,
  convertScore,
  resolveAreaRatios,
  roundTo3,
  scoringRange,
} from "./convert-score";
import { diagnoseScore } from "./diagnose";
import {
  checkEligibility,
  excludeOtherTrackSplits,
  excludeWomensUniversities,
  resolveApplicantTrack,
} from "./eligibility";
import {
  blocksBroadFieldExpansion,
  categoriesOfMajorField,
  expandableCategories,
  fieldGroupDistance,
  findFieldGroup,
  findMajorField,
  isMedicalCategory,
  majorFieldCategories,
  matchesNeutralPlanField,
  NEUTRAL_GROUP,
  parseMajorFieldTarget,
  toBroadField,
} from "./field-groups";

import type { AdvantageContext } from "./advantage";
import type { CombinationCandidate, RecommendableTier } from "./combination";
import type {
  ApplyPriority,
  AdmissionGroup,
  AdmissionTier,
  JeongsiAdmissionPlan,
  JeongsiAnalysis,
  JeongsiInput,
  JeongsiPreference,
  JeongsiResultEntry,
  ExcludedUnit,
  NotComparedEntry,
  NotListedEntry,
  NotListedReason,
  PercentileReferenceEntry,
  PlanEvaluation,
  PreferredRegion,
  SafetyReviewEntry,
  StudentGender,
  SuneungScore,
} from "../types";

/** PART 2 에 노출할 유리한 대학 수 */
export const ADVANTAGE_LIST_SIZE = 5;

/**
 * PART 3 구분별 추천 수 (상한). PART 3 목록이 리포트 전체의 대학 목록이다 —
 * 원서 조합(PART 4)·상세(PART 5)·유리한 대학(PART 2)은 이 목록 안에서만 고른다.
 */
export const RECOMMENDATION_SIZE = 4;

/** 스나이핑 후보 수 (specs/014 마지막 피드백) */
export const SNIPING_SIZE = 2;

/** 희망 학과 적합도 점수 */
export const FIT_EXACT = 3;
export const FIT_SAME_CATEGORY = 2;
export const FIT_PARTIAL = 1;
export const FIT_NONE = 0;

/**
 * 근접 대체 거리 상한 (판정 격차 단위).
 * 적정 구간 경계에서 이보다 멀면 적정 칸을 채우려고 끌어오지 않는다.
 */
export const SUBSTITUTE_MAX_DISTANCE = 1.0;

/** 계열그룹 확대 항목의 적합도. 희망 학과 일치 항목보다 항상 낮다 */
export const FIT_FIELD_GROUP = 0.5;

/**
 * 확대 항목 안에서 희망 분류와 가까운 순서. 유사 전공 > 같은 그룹이거나 가까운 그룹 > 그 밖.
 * 더해도 FIT_SAME_CATEGORY 보다 낮다.
 */
const FIELD_GROUP_DISTANCE_BONUS: Record<0 | 1 | 2, number> = {
  0: 0.4,
  1: 0.2,
  2: 0,
};

/** 추천 대상 분류 (지원불가 제외) */
const RECOMMENDATION_TIERS: RecommendableTier[] = ["소신", "적정", "안정"];

/** 표준 카테고리로 정규화. 매핑에 없으면 입력값을 그대로 쓴다 */
const toCategory = (name: string): string =>
  getCategoryForDepartment(name) ?? name;

/** 표준 카테고리 집합. 2278개 매핑을 매번 훑지 않도록 1회만 만든다 */
let knownCategories: Set<string> | null = null;

const isKnownCategory = (name: string): boolean => {
  if (!knownCategories) {
    knownCategories = new Set(Object.values(DEPARTMENT_CATEGORY_MAP));
  }
  return knownCategories.has(name);
};

/**
 * 희망 학과·계열 적합도.
 * DEPARTMENT_CATEGORY_MAP 을 읽기 전용으로 재사용해 학과명을 표준
 * 카테고리로 정규화한 뒤 비교한다. 0 이면 분석 대상에서 제외된다.
 */
/** 희망 학과와 추가 관심 분야를 한 줄로 편다. 추가 관심 분야는 학과명으로 본다 */
export type TargetPreference = Pick<
  JeongsiPreference,
  "target" | "targetKind"
> &
  Pick<Partial<JeongsiPreference>, "interests">;

export const targetVariantsOf = (
  preference: TargetPreference
): Pick<JeongsiPreference, "target" | "targetKind">[] => [
  { target: preference.target, targetKind: preference.targetKind },
  ...(preference.interests ?? [])
    .map((interest) => interest.trim())
    .filter((interest) => interest && interest !== preference.target.trim())
    .map((interest) => ({
      target: interest,
      targetKind: "department" as const,
    })),
];

/** 희망 학과와 관심 분야 가운데 가장 잘 맞는 것의 적합도 */
export const calcDepartmentFit = (
  plan: Pick<JeongsiAdmissionPlan, "department" | "category">,
  preference: TargetPreference
): number =>
  Math.max(
    ...targetVariantsOf(preference).map((variant) =>
      calcSingleTargetFit(plan, variant)
    )
  );

const calcSingleTargetFit = (
  plan: Pick<JeongsiAdmissionPlan, "department" | "category">,
  preference: Pick<JeongsiPreference, "target" | "targetKind">
): number => {
  const { target, targetKind } = preference;
  const planCategory = plan.category || toCategory(plan.department);

  // 대분류만 고른 희망("공학 계열 전체")은 그 대분류의 모든 분류가 같은 분류다
  const major = parseMajorFieldTarget(target);
  if (major) {
    return categoriesOfMajorField(major).has(planCategory)
      ? FIT_SAME_CATEGORY
      : FIT_NONE;
  }

  if (targetKind === "field") {
    if (planCategory === target) {
      return FIT_EXACT;
    }
    if (isKnownCategory(target) && toCategory(plan.department) === target) {
      return FIT_SAME_CATEGORY;
    }
    if (planCategory.includes(target) || plan.department.includes(target)) {
      return FIT_PARTIAL;
    }
    return FIT_NONE;
  }

  if (plan.department === target) {
    return FIT_EXACT;
  }

  const targetCategory = toCategory(target);
  if (
    planCategory === targetCategory ||
    toCategory(plan.department) === targetCategory
  ) {
    return FIT_SAME_CATEGORY;
  }

  if (plan.department.includes(target) || target.includes(plan.department)) {
    return FIT_PARTIAL;
  }

  return FIT_NONE;
};

/** 희망 전공과의 관계. 직접 일치 > 유사 전공(SIMILAR_MAJOR_CLUSTERS) > 같은 계열의 다른 전공 */
export type DepartmentFitKind =
  | "exact"
  | "similar"
  | "sameField"
  | "open"
  | "other";

export const fitKindOf = (
  plan: Pick<JeongsiAdmissionPlan, "department" | "category">,
  preference: TargetPreference & Pick<Partial<JeongsiPreference>, "priority">
): DepartmentFitKind => {
  if (calcDepartmentFit(plan, preference) >= FIT_SAME_CATEGORY) {
    return "exact";
  }
  // 자유전공처럼 입학 뒤 전공을 고르는 곳은 어느 계열과도 같은 계열이 아니다
  if (findFieldGroup(plan.category) === NEUTRAL_GROUP) {
    return "open";
  }
  const categories = targetVariantsOf(preference).map((variant) =>
    toCategory(variant.target)
  );
  if (
    categories.some(
      (category) => fieldGroupDistance(category, plan.category) === 0
    )
  ) {
    return "similar";
  }
  // 대학 우선은 학과를 제한하지 않아 관심 분야와 대계열이 다른 곳도 담긴다
  if (
    preference.priority === "university" &&
    !categories.some(
      (category) =>
        findMajorField(category) !== null &&
        findMajorField(category) === findMajorField(plan.category)
    )
  ) {
    return "other";
  }
  return "sameField";
};

/**
 * 모집단위에 대응하는 입결을 찾는다.
 * 1차로 planKey(= plan.id), 없으면 "대학-학과-군" 조합으로 찾는다.
 */
export const findResults = (
  resultIndex: Map<string, JeongsiResultEntry[]>,
  plan: JeongsiAdmissionPlan
): JeongsiResultEntry[] => {
  const byId = resultIndex.get(plan.id);
  if (byId) {
    return byId;
  }

  // 캠퍼스를 붙인 이름이면 입결 원문의 대학 이름으로 되돌려 찾는다
  const university =
    plan.campus && plan.university.endsWith(` ${plan.campus}`)
      ? plan.university.slice(0, -(plan.campus.length + 1))
      : plan.university;
  const composed = `${university}-${plan.department}-${plan.group}`;
  return resultIndex.get(composed) ?? [];
};

const median = (values: number[]): number | null => {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

const average = (values: number[]): number | null =>
  values.length === 0
    ? null
    : values.reduce((total, value) => total + value, 0) / values.length;

/**
 * 대학 서열 대리지표 계산기. 입결이 없는 모집단위의 컷은 추정하지 않는다
 * (원문 데이터에 없는 값은 만들지 않는다 — 사용자 결정 2026-11-04).
 *
 * 이 학생 기준 판정 격차의 부호를 뒤집은 값(−gapRatio)을 쓴다. 기준컷이 높은
 * 대학일수록 격차가 작으므로 값이 커진다. "대학 우선형" 조합의 정렬에만 쓴다.
 */
const createCutEstimator = (
  score: SuneungScore,
  plans: JeongsiAdmissionPlan[],
  resultIndex: Map<string, JeongsiResultEntry[]>
): {
  universityPrestige: (university: string) => number;
  isUniversityReachable: (unit: {
    university: string;
    campus?: string;
  }) => boolean;
} => {
  const gapCache = new Map<string, number | null>();

  const gapOf = (plan: JeongsiAdmissionPlan): number | null => {
    const cached = gapCache.get(plan.id);
    if (cached !== undefined) {
      return cached;
    }
    const results = findResults(resultIndex, plan);
    let gap: number | null = null;
    if (results.length > 0) {
      const conversion = convertScore(score, plan.formula);
      gap = classifyPlan({
        convertedScore: conversion.convertedScore,
        convertedScoreExcludingBonus: roundTo3(
          conversion.convertedScore - conversion.bonusAdjustment
        ),
        percentileByBasis: calcPercentileByBasis(score, plan),
        totalScore: scoringRange(plan.formula),
        quota: plan.quota,
        results,
        group: plan.group,
        finalQuota: plan.finalQuota,
        bonusFormula: plan.formula.bonus !== undefined,
        suneungWeight: plan.suneungWeight,
      }).gapRatio;
    }
    gapCache.set(plan.id, gap);
    return gap;
  };

  /**
   * 대학 서열 대리지표 — 그 대학 전체 모집단위 격차의 중앙값(부호 반전).
   * 모집단위 단위 값은 학과 인기도가 섞여 서열 지표로 쓸 수 없어 대학 단위로 모은다.
   */
  const prestigeCache = new Map<string, number>();
  const universityPrestige = (university: string): number => {
    const cached = prestigeCache.get(university);
    if (cached !== undefined) {
      return cached;
    }
    const gaps = plans
      .filter((plan) => plan.university === university)
      .map(gapOf)
      .filter((value): value is number => value !== null);
    const middle = median(gaps);
    const value = middle === null ? 0 : -middle;
    prestigeCache.set(university, value);
    return value;
  };

  /**
   * 그 대학 모집단위 중 한 곳이라도 상향 구간(SNIPING_MIN_GAP) 이상인지. 비교할 수 있는
   * 모집단위가 없으면 판단할 근거가 없어 true. 어느 학과로도 닿지 않는 대학은
   * "목록에 넣지 않은 곳"·"비교하지 못한 곳"에 싣지 않는다(사용자 결정 2026-12-13:
   * 하위권 학생에게 연세대·고려대를 뺐다고 알릴 필요가 없다).
   */
  const isUniversityReachable = (unit: {
    university: string;
    campus?: string;
  }): boolean => {
    const gaps = plans
      .filter((plan) => plan.university === displayUniversityOf(unit))
      .map(gapOf)
      .filter((value): value is number => value !== null);
    return gaps.length === 0 || Math.max(...gaps) >= SNIPING_MIN_GAP;
  };

  return { universityPrestige, isUniversityReachable };
};

/**
 * 유리도를 뺀 분류 결과.
 *
 * 유리도는 후보 집단 평균(영어 손실)이 필요해 풀이 확정된 뒤에야
 * 계산할 수 있다. 반면 후보 풀 확대 여부는 "밴드가 찼는가"로
 * 판단하므로 분류가 먼저 필요하다. 그래서 두 단계를 나눈다.
 */
export interface PlanClassification {
  plan: JeongsiAdmissionPlan;
  eligible: boolean;
  ineligibleReason?: string;
  convertedScore: number;
  weightedPercentile: number | null;
  simpleAveragePercentile: number;
  referenceCut: PlanEvaluation["referenceCut"];
  competitionRate: number | null;
  cutHistory: PlanEvaluation["cutHistory"];
  gapRatio: number | null;
  gapPoints: number | null;
  resultYears: PlanEvaluation["resultYears"];
  quotaChange: PlanEvaluation["quotaChange"];
  additionalPass: PlanEvaluation["additionalPass"];
  safeCapped: boolean;
  belowLatestCut?: boolean;
  safeCapReasons: PlanEvaluation["safeCapReasons"];
  pastGroups: PlanEvaluation["pastGroups"];
  finalQuotaChange: PlanEvaluation["finalQuotaChange"];
  withinRecommendRange: boolean;
  latestAdmitCuts: PlanEvaluation["latestAdmitCuts"];
  tier: AdmissionTier;
  chance: PlanEvaluation["chance"];
  sensitivity: number | null;
}

/**
 * 모집단위 하나를 분류한다 (유리도 제외).
 * 선택과목 제한에 걸려도 환산점수·입결 비교는 계산해두고(리포트가
 * 왜 못 쓰는지 보여줄 수 있도록) 분류만 지원불가로 고정한다.
 */
export const classifyForStudent = (
  score: SuneungScore,
  plan: JeongsiAdmissionPlan,
  results: JeongsiResultEntry[]
): PlanClassification => {
  // 변표에 응시 과목의 열이 없으면(원문 "해당없음") 그 과목은 환산할 수 없다.
  const eligibility = lacksConvertibleInquiry(score, plan.formula)
    ? {
        eligible: false,
        reason:
          "응시한 탐구 과목이 이 대학 변환표준점수표에 없어 환산할 수 없습니다",
      }
    : checkEligibility(score, plan.restrictions);
  const conversion = convertScore(score, plan.formula);
  const sensitivity = calcSensitivity(score, plan.formula);
  const simpleAveragePercentile = calcSimpleAveragePercentile(score);
  const classification = classifyPlan({
    convertedScore: conversion.convertedScore,
    convertedScoreExcludingBonus: roundTo3(
      conversion.convertedScore - conversion.bonusAdjustment
    ),
    percentileByBasis: calcPercentileByBasis(score, plan),
    totalScore: scoringRange(plan.formula),
    quota: plan.quota,
    results,
    group: plan.group,
    finalQuota: plan.finalQuota,
    bonusFormula: plan.formula.bonus !== undefined,
    suneungWeight: plan.suneungWeight,
  });

  return {
    plan,
    eligible: eligibility.eligible,
    ineligibleReason: eligibility.reason,
    convertedScore: conversion.convertedScore,
    weightedPercentile: calcWeightedPercentile(score, plan),
    simpleAveragePercentile,
    referenceCut: classification.referenceCut,
    competitionRate: classification.competitionRate,
    cutHistory: classification.cutHistory,
    gapRatio: classification.gapRatio,
    gapPoints: classification.gapPoints,
    resultYears: classification.resultYears,
    quotaChange: classification.quotaChange,
    additionalPass: classification.additionalPass,
    safeCapped: classification.safeCapped,
    belowLatestCut: classification.belowLatestCut,
    safeCapReasons: classification.safeCapReasons,
    pastGroups: classification.pastGroups,
    finalQuotaChange: classification.finalQuotaChange,
    withinRecommendRange: classification.withinRecommendRange,
    latestAdmitCuts: classification.latestAdmitCuts,
    tier: eligibility.eligible ? classification.tier : "지원불가",
    chance: eligibility.eligible ? classification.chance : "매우낮음",
    sensitivity,
  };
};

/** 분류 결과에 유리도를 붙여 최종 평가로 만든다 */
export const toEvaluation = (
  score: SuneungScore,
  classification: PlanClassification,
  context: AdvantageContext
): PlanEvaluation => ({
  plan: classification.plan,
  eligible: classification.eligible,
  ineligibleReason: classification.ineligibleReason,
  convertedScore: classification.convertedScore,
  weightedPercentile: classification.weightedPercentile,
  simpleAveragePercentile: classification.simpleAveragePercentile,
  referenceCut: classification.referenceCut,
  competitionRate: classification.competitionRate,
  cutHistory: classification.cutHistory,
  gapRatio: classification.gapRatio,
  gapPoints: classification.gapPoints,
  resultYears: classification.resultYears,
  quotaChange: classification.quotaChange,
  additionalPass: classification.additionalPass,
  safeCapped: classification.safeCapped,
  belowLatestCut: classification.belowLatestCut,
  safeCapReasons: classification.safeCapReasons,
  pastGroups: classification.pastGroups,
  finalQuotaChange: classification.finalQuotaChange,
  withinRecommendRange: classification.withinRecommendRange,
  sensitivity: classification.sensitivity,
  historicalPassRate: null,
  latestAdmitCuts: classification.latestAdmitCuts,
  tier: classification.tier,
  chance: classification.chance,
  // 지원 자체가 불가능한 대학의 반영방식 유리도는 의미가 없다(§5.4).
  advantageScore: classification.eligible
    ? calcAdvantageScore(score, classification.plan, context)
    : 0,
});

/** 모집단위 하나에 대한 평가 결과 */
export interface PlanAssessment {
  evaluation: PlanEvaluation;
  sensitivity: number | null;
}

/**
 * 분류 + 유리도를 한 번에 (단일 모집단위 평가용).
 *
 * ⚠️ 프로덕션 경로는 이 함수를 쓰지 않는다 — analyzeJeongsi 는
 * classifyForStudent(분류) + toEvaluation(유리도 부착)을 따로 호출해
 * 후보 풀 확대 판단을 그 사이에 끼운다. 이 함수는 도메인 규칙
 * 검증 스크립트의 진입점으로 유지하는 것이므로 "죽은 export" 로
 * 보고 삭제하지 말 것.
 */
export const assessPlan = (
  score: SuneungScore,
  plan: JeongsiAdmissionPlan,
  results: JeongsiResultEntry[],
  context: AdvantageContext
): PlanAssessment => {
  const classification = classifyForStudent(score, plan, results);

  return {
    evaluation: toEvaluation(score, classification, context),
    sensitivity: classification.sensitivity,
  };
};

/**
 * 밴드별로 추천 가능한 "서로 다른 대학" 수.
 * 추천 목록이 같은 대학을 한 분류에 한 번만 담으므로, 밴드가
 * 찼는지는 대학 수로 세야 실제 채움 가능성과 일치한다.
 */
export const countFilledBands = (
  classifications: PlanClassification[]
): Record<"소신" | "적정" | "안정", number> => {
  const universitiesByTier: Record<"소신" | "적정" | "안정", Set<string>> = {
    소신: new Set(),
    적정: new Set(),
    안정: new Set(),
  };

  for (const classification of classifications) {
    if (
      !classification.eligible ||
      classification.tier === "지원불가" ||
      classification.tier === "상향" ||
      !classification.withinRecommendRange
    ) {
      continue;
    }
    universitiesByTier[classification.tier].add(classification.plan.university);
  }

  return {
    소신: universitiesByTier.소신.size,
    적정: universitiesByTier.적정.size,
    안정: universitiesByTier.안정.size,
  };
};

interface MatchedPlan {
  plan: JeongsiAdmissionPlan;
  fit: number;
}

/**
 * 후보 풀 단계 확대 (specs/013 §6.1-b).
 *
 * 1. 희망 학과와 이름이 같거나(FIT_EXACT) 같은 분류(FIT_SAME_CATEGORY)인 모집단위.
 *    세 밴드(소신·적정·안정)가 모두 찼으면 여기서 끝낸다.
 * 2. 같은 계열(+계열무관)로 넓힌다(사용자 결정 2026-11-15 "범위를 좀 더 넓혀").
 *    의약은 학과(분류)마다 따로 봐 약학 희망에 의예·수의예가 섞이지 않는다.
 * 대계열(인문/자연) 전체로 넓히지 않는다(2026-11-08: 전자공학 희망에 식품영양학과·수학과).
 * 이름 일부만 겹치는 곳(FIT_PARTIAL)은 쓰지 않는다. 칸이 비면 비었다고 안내한다.
 */
export interface CandidatePool {
  plans: MatchedPlan[];
  /** 어디까지 넓혔는지 (1 희망 학과·같은 분류 / 2 같은 계열) */
  stage: 1 | 2;
}

/**
 * 희망 학과와 추가 관심 분야마다 후보를 모아 합친다. 같은 모집단위가 여러 번 잡히면
 * 가장 높은 적합도를 쓴다. 지원 기준이 대학 우선이면 학과를 제한하지 않고 남은
 * 모집단위를 모두 담는다(적합도 FIT_NONE). 의약과 교원 자격 트랙은 희망일 때만 담는다.
 */
export const collectCandidatePlans = (
  plans: JeongsiAdmissionPlan[],
  preference: TargetPreference &
    Pick<Partial<JeongsiPreference>, "scope" | "priority">,
  /** 1단계 뒤 종료 여부 (세 밴드가 모두 찼는가) */
  shouldStop: (matched: MatchedPlan[]) => boolean
): CandidatePool => {
  const variants = targetVariantsOf(preference);
  const best = new Map<string, MatchedPlan>();
  let stage: 1 | 2 = 1;
  for (const variant of variants) {
    const pool = collectForTarget(
      plans,
      { ...variant, scope: preference.scope },
      shouldStop
    );
    if (pool.stage === 2) stage = 2;
    for (const entry of pool.plans) {
      const previous = best.get(entry.plan.id);
      if (!previous || previous.fit < entry.fit) {
        best.set(entry.plan.id, entry);
      }
    }
  }
  if (preference.priority === "university") {
    const targetCategories = variants.map((variant) =>
      toCategory(variant.target)
    );
    const wantsMedical = targetCategories.some(isMedicalCategory);
    const wantsEducation = targetCategories.some(
      (category) => findFieldGroup(category) === "교육"
    );
    // 예체능(실기)과 보건(면허 과정)은 진로가 정해지는 전공이라 관심 분야일 때만 담는다
    const wantedFields = new Set(targetCategories.map(findMajorField));
    const isTrackField = (category: string): boolean => {
      const field = findMajorField(category);
      return (
        (field === "예체능" || field === "보건") && !wantedFields.has(field)
      );
    };
    for (const plan of plans) {
      if (best.has(plan.id)) continue;
      if (!wantsMedical && isMedicalCategory(plan.category)) continue;
      if (isTrackField(plan.category)) continue;
      if (
        !wantsEducation &&
        /교육과$|교육학과$|교육학부$/.test(plan.department)
      ) {
        continue;
      }
      best.set(plan.id, { plan, fit: FIT_NONE });
    }
  }
  return { plans: [...best.values()], stage };
};

const collectForTarget = (
  plans: JeongsiAdmissionPlan[],
  preference: Pick<JeongsiPreference, "target" | "targetKind" | "scope">,
  /** 1단계 뒤 종료 여부 (세 밴드가 모두 찼는가) */
  shouldStop: (matched: MatchedPlan[]) => boolean
): CandidatePool => {
  // 희망 지역은 입력에서 뺐다(사용자 결정 2026-11-15). 모든 지역의 대학을 본다.
  const matched: MatchedPlan[] = [];
  const taken = new Set<string>();

  const targetCategory = toCategory(preference.target);
  /**
   * 사범계열(○○교육과)은 교원 자격 트랙이라 희망 학과가 교육 계열일 때만 담는다
   * (specs/014 G1). 학과 분류가 교과로 묶여 있어(컴퓨터교육과 → 컴퓨터공학) 1단계에서도
   * 걸러야 한다 — 컴공 희망 학생의 대표 조합에 컴퓨터교육과가 들어갔다(2026-11-15 실측).
   */
  const targetIsEducation = findFieldGroup(targetCategory) === "교육";
  const isTeacherTrack = (plan: JeongsiAdmissionPlan): boolean =>
    !targetIsEducation && /교육과$|교육학과$|교육학부$/.test(plan.department);

  // 1단계: 희망 학과와 이름이 같거나 같은 분류인 모집단위. 이름 일부만 겹치는 곳
  // (FIT_PARTIAL)은 쓰지 않는다("화학" → "화학공학" 같은 오매칭, 수시와 같은 기준).
  for (const plan of plans) {
    const fit = calcSingleTargetFit(plan, preference);
    if (fit < FIT_SAME_CATEGORY || isTeacherTrack(plan)) {
      continue;
    }
    matched.push({ plan, fit });
    taken.add(plan.id);
  }

  // 희망 범위가 "희망 학과만"이거나 대분류 전체를 이미 골랐으면 넓히지 않는다
  if (
    shouldStop(matched) ||
    preference.scope === "exact" ||
    parseMajorFieldTarget(preference.target)
  ) {
    return { plans: matched, stage: 1 };
  }

  // 2단계: 같은 계열로 넓힌다(사용자 결정 2026-11-15 "범위를 좀 더 넓혀"). 의약은
  // 학과마다 따로 보므로(expandableCategories) 약학 희망에 의예·수의예가 섞이지 않는다.
  const targetIsMedical = isMedicalCategory(targetCategory);
  const groupCategories =
    preference.scope === "broad"
      ? majorFieldCategories(targetCategory)
      : expandableCategories(targetCategory);
  for (const plan of plans) {
    if (taken.has(plan.id)) continue;
    // 의약·보건은 비의약과 섞지 않는다 (양방향)
    if (isMedicalCategory(plan.category) !== targetIsMedical) continue;
    if (isTeacherTrack(plan)) continue;
    if (!groupCategories.has(plan.category)) continue;
    if (
      findFieldGroup(plan.category) === NEUTRAL_GROUP &&
      !matchesNeutralPlanField(plan.department, targetCategory)
    ) {
      continue;
    }
    matched.push({
      plan,
      fit:
        FIT_FIELD_GROUP +
        FIELD_GROUP_DISTANCE_BONUS[
          fieldGroupDistance(targetCategory, plan.category)
        ],
    });
    taken.add(plan.id);
  }
  // 실제로 넓혀 담은 곳이 있을 때만 2단계다. 의약처럼 넓힐 곳이 없으면 1단계로 둬
  // "○○ 계열까지 함께 비교했습니다" 안내가 사실과 다르게 나가지 않게 한다.
  const widened = matched.some(({ fit }) => fit < FIT_SAME_CATEGORY);
  return { plans: matched, stage: widened ? 2 : 1 };
};

/**
 * 희망 학과·계열이 분석 후보를 하나라도 만드는지.
 *
 * 입력 폼이 제출 전에 "추천이 통째로 빌 입력"(예: 학과 분류에 없는
 * 줄임말 "컴공")을 걸러내는 용도다. 실제 분석과 같은 후보 수집 규칙
 * (희망 학과·같은 분류, 비면 같은 계열)을 쓴다. 성적·선택과목은 보지 않는다.
 */
export const countTargetCandidates = (
  plans: JeongsiAdmissionPlan[],
  preference: TargetPreference
): number =>
  collectCandidatePlans(plans, preference, (matched) => matched.length > 0)
    .plans.length;

/** 적정 구간에서 가장 먼저 고르는 격차 — 적정 구간의 가운데 (실측 통과율 약 60%) */
const MODERATE_TARGET_GAP = (GAP_BANDS.적정하한 + GAP_BANDS.안정하한) / 2;

/**
 * 구분 안에서 고르는 순서 (specs/014 C1). 희망 적합도가 먼저이고,
 * 같으면 대학 수준이 높은 곳, 그다음 학생 성적을 최대한 살리는 쪽을 먼저 둔다.
 *   - 소신: 적정에 가장 가까운 곳(격차가 큰 쪽)
 *   - 적정: 합격 가능성이 높음으로 바뀌는 지점(+0.5)에 가까운 곳
 *   - 안정: 안정 하한에 가장 가까운 곳(격차가 작은 쪽). 여유가 큰 곳부터 고르면
 *     합격선이 크게 낮은 대학이 추천됐다(피드백: 강서대).
 */
const closenessInTier = (tier: RecommendableTier, gap: number): number => {
  if (tier === "소신") return -gap;
  if (tier === "적정") return Math.abs(gap - MODERATE_TARGET_GAP);
  return gap;
};

const byRecommendationIn =
  (tier: RecommendableTier, priority?: ApplyPriority) =>
  (a: CombinationCandidate, b: CombinationCandidate): number =>
    // 지원 기준이 대학 우선이어도 희망 학과와 관심 분야 안의 곳을 먼저 고르고, 그 안에서
    // 대학 수준을 먼저 본다. 관심 분야와 무관한 학과(동물자원, 축산)가 앞섰다
    // (사용자 결정 2026-12-15 "관심 분야 먼저")
    (priority === "university"
      ? Number(b.fit > FIT_NONE) - Number(a.fit > FIT_NONE) ||
        b.prestige - a.prestige
      : 0) ||
    b.fit - a.fit ||
    // 같은 구분이면 수준이 높은 대학을 먼저 둔다. 격차 순으로만 고르면 경희대가 적정인
    // 학생에게 합격선이 낮은 대학이 추천됐다(컨설턴트 피드백 2026-12-12).
    b.prestige - a.prestige ||
    closenessInTier(tier, a.gapRatio ?? Infinity) -
      closenessInTier(tier, b.gapRatio ?? Infinity) ||
    b.evaluation.advantageScore - a.evaluation.advantageScore ||
    a.evaluation.plan.id.localeCompare(b.evaluation.plan.id);

/** 적정 구간까지의 거리 (판정 격차 단위) */
const distanceToModerateBand = (candidate: CombinationCandidate): number => {
  const gap = candidate.gapRatio;
  if (gap === null) {
    return Infinity;
  }
  if (gap < GAP_BANDS.적정하한) {
    return GAP_BANDS.적정하한 - gap;
  }
  if (gap >= GAP_BANDS.안정하한) {
    return gap - GAP_BANDS.안정하한;
  }
  return 0;
};

const GROUP_ORDER: AdmissionGroup[] = ["가", "나", "다"];

/**
 * 한 구분에서 RECOMMENDATION_SIZE 곳을 고른다 (사용자 결정 2026-12-15).
 *
 *   1. 선호 지역 안의 후보를 먼저 다 본 뒤, 자리가 남을 때만 지역 밖을 본다.
 *   2. 각 범위에서 희망 학과와 같은 분류(정확 일치)를 먼저 담는다. 정확 일치는 같은
 *      대학이어도 담는다 — 대학당 한 곳 규칙에 밀려 의예 희망 학생의 의학과가 빠졌다.
 *   3. 그다음 군마다 가장 앞선 한 곳씩(가·나·다), 남은 자리를 순서대로. 같은 대학은 한 번만.
 *      원서 조합이 이 목록 안에서만 만들어지므로 군이 한쪽에 몰리면 조합을 짤 수 없다.
 */
export const pickWithinTier = (
  sorted: CombinationCandidate[],
  excludedPlanIds: Set<string>,
  inRegion: (candidate: CombinationCandidate) => boolean = () => true
): CombinationCandidate[] => {
  const picked: CombinationCandidate[] = [];
  const seenUniversities = new Set<string>();
  const take = (candidate: CombinationCandidate): void => {
    picked.push(candidate);
    seenUniversities.add(candidate.evaluation.plan.university);
  };
  const isOpen = (candidate: CombinationCandidate): boolean =>
    picked.length < RECOMMENDATION_SIZE &&
    !excludedPlanIds.has(candidate.evaluation.plan.id) &&
    !picked.includes(candidate);
  const available = (candidate: CombinationCandidate): boolean =>
    isOpen(candidate) &&
    !seenUniversities.has(candidate.evaluation.plan.university);

  const pools = [
    sorted.filter(inRegion),
    sorted.filter((candidate) => !inRegion(candidate)),
  ];
  for (const pool of pools) {
    for (const candidate of pool) {
      if (candidate.fit >= FIT_SAME_CATEGORY && isOpen(candidate)) {
        take(candidate);
      }
    }
    for (const group of GROUP_ORDER) {
      if (picked.some((item) => item.evaluation.plan.group === group)) {
        continue;
      }
      const first = pool.find(
        (candidate) =>
          candidate.evaluation.plan.group === group && available(candidate)
      );
      if (first) take(first);
    }
    for (const candidate of pool) {
      if (available(candidate)) take(candidate);
    }
  }

  // 화면 순서는 고른 순서가 아니라 구분 안 정렬 순서를 따른다
  return sorted.filter((candidate) => picked.includes(candidate));
};

/** 선호 지역 안인지. 서울은 서울만, 수도권은 서울과 수도권. 전국이면 모두 안이다 */
export const isInPreferredRegion =
  (region: PreferredRegion | undefined) =>
  (plan: Pick<JeongsiAdmissionPlan, "region">): boolean => {
    if (region === "서울") return plan.region === "서울";
    if (region === "수도권") {
      return plan.region === "서울" || plan.region === "수도권";
    }
    return true;
  };

/**
 * 분류별 추천. 추천 범위(소신하한 ~ 안정상한) 밖은 넣지 않는다.
 *
 * 적정이 비면 적정 구간 가까이(SUBSTITUTE_MAX_DISTANCE 이내)에 있는 소신·안정
 * 항목으로 채운다. 그 항목의 구분은 바꾸지 않는다 — 리포트는 실제 구분을 함께
 * 보인다. 소신·안정이 비는 것은 정보이므로 그대로 둔다.
 */
const pickRecommendations = (
  candidates: CombinationCandidate[],
  priority?: ApplyPriority,
  region?: PreferredRegion
): {
  picked: Record<RecommendableTier, CombinationCandidate[]>;
  substituted: boolean;
} => {
  const inRange = candidates.filter(
    (candidate) => candidate.evaluation.withinRecommendRange
  );
  const picked: Record<RecommendableTier, CombinationCandidate[]> = {
    소신: [],
    적정: [],
    안정: [],
  };

  for (const tier of RECOMMENDATION_TIERS) {
    const sorted = inRange
      .filter((candidate) => candidate.evaluation.tier === tier)
      .sort(byRecommendationIn(tier, priority));
    picked[tier] = pickWithinTier(sorted, new Set(), (candidate) =>
      isInPreferredRegion(region)(candidate.evaluation.plan)
    );
  }

  let substituted = false;
  if (picked.적정.length < RECOMMENDATION_SIZE) {
    // 세 구분 전체에서 이미 고른 모집단위는 다시 담지 않는다(같은 학과가 두 칸에 나오지 않게)
    const alreadyPicked = new Set(
      RECOMMENDATION_TIERS.flatMap((tier) =>
        picked[tier].map((candidate) => candidate.evaluation.plan.id)
      )
    );
    const nearest = inRange
      .filter(
        (candidate) =>
          candidate.gapRatio !== null &&
          // 작년 70%컷 미달로 상향이 된 곳은 적정 칸에 넣지 않는다
          !candidate.evaluation.belowLatestCut &&
          !alreadyPicked.has(candidate.evaluation.plan.id) &&
          distanceToModerateBand(candidate) <= SUBSTITUTE_MAX_DISTANCE
      )
      .sort(
        (a, b) =>
          distanceToModerateBand(a) - distanceToModerateBand(b) ||
          byRecommendationIn("적정", priority)(a, b)
      );
    const seenUniversities = new Set(
      picked.적정.map((candidate) => candidate.evaluation.plan.university)
    );
    for (const candidate of nearest) {
      if (picked.적정.length >= RECOMMENDATION_SIZE) break;
      if (seenUniversities.has(candidate.evaluation.plan.university)) continue;
      seenUniversities.add(candidate.evaluation.plan.university);
      picked.적정.push(candidate);
      substituted = true;
    }
  }

  return { picked, substituted };
};

/** 2027 최종 모집인원이 신호만큼 늘었는지 (최종 인원이 아직 없으면 false) */
/**
 * 상향(스나이핑) 후보의 우선순위 신호. 숫자가 작을수록 먼저 고른다.
 * 실측 통과율 순서(classify.ts): 최종 모집인원 증가 23% > 경쟁률 급등+충원 많음 19% >
 * 경쟁률 급등 7~13% > 그 외 4%. 원문 값이 없는 신호는 없는 것으로 본다(추정하지 않음).
 */
export const snipingSignalRank = (evaluation: PlanEvaluation): number => {
  if (hasFinalQuotaSignal(evaluation)) return 0;
  const competitions = evaluation.plan.recentCompetitions ?? [];
  const previous = competitions.find((entry) => entry.year === 2025);
  const latest = competitions.find((entry) => entry.year === 2026);
  const surged =
    previous?.competitionRate !== undefined &&
    previous.competitionRate > 0 &&
    latest?.competitionRate !== undefined &&
    latest.competitionRate / previous.competitionRate >=
      COMPETITION_SURGE_RATIO;
  if (!surged) return 3;
  return latest?.additionalPassRate !== undefined &&
    latest.additionalPassRate >= FILL_RATE_SIGNAL
    ? 1
    : 2;
};

const hasFinalQuotaSignal = (evaluation: PlanEvaluation): boolean =>
  evaluation.finalQuotaChange !== null &&
  evaluation.finalQuotaChange.ratio >= FINAL_QUOTA_SIGNAL_RATIO;

/**
 * 스나이핑 후보 — 추천 범위 바로 아래(SNIPING_MIN_GAP ~ 소신하한) 모집단위.
 *
 * 실측 통과율을 함께 보여야 하므로 환산점수 입결로 판정했고 모집군이 바뀌지
 * 않은(실측 표본과 같은 조건) 곳만 쓴다. 순서: 실측 신호(snipingSignalRank: 최종 모집인원 증가 →
 * 경쟁률 급등과 충원 많음 → 경쟁률 급등) →
 * 희망 학과 적합도 → 기준컷에 가까운 곳. 대학당 한 곳, 추천 목록과 겹치지 않게.
 *
 * 희망 학과와 같은 분류(FIT_SAME_CATEGORY 이상)만 고른다. 수시 추천의 유사학과도
 * 같은 분류까지다. 계열그룹으로 넓히면 약학 희망 학생에게 의예·치의예가
 * 스나이핑으로 나왔다(사용자 결정 2026-11-15). 같은 분류에 없으면 비운다.
 */
const pickSniping = (
  candidates: CombinationCandidate[],
  recommended: CombinationCandidate[]
): CombinationCandidate[] => {
  const recommendedIds = new Set(
    recommended.map((candidate) => candidate.evaluation.plan.id)
  );
  const sorted = candidates
    .filter(
      ({ evaluation }) =>
        evaluation.eligible &&
        evaluation.tier === "상향" &&
        evaluation.referenceCut?.metric === "convertedScore" &&
        evaluation.pastGroups.length === 0 &&
        evaluation.historicalPassRate !== null &&
        !recommendedIds.has(evaluation.plan.id)
    )
    .filter((candidate) => candidate.fit >= FIT_SAME_CATEGORY)
    .sort(
      (a, b) =>
        snipingSignalRank(a.evaluation) - snipingSignalRank(b.evaluation) ||
        b.fit - a.fit ||
        (b.gapRatio ?? -Infinity) - (a.gapRatio ?? -Infinity) ||
        a.evaluation.plan.id.localeCompare(b.evaluation.plan.id)
    );
  const picked: CombinationCandidate[] = [];
  const seenUniversities = new Set<string>();
  for (const candidate of sorted) {
    if (picked.length >= SNIPING_SIZE) break;
    if (seenUniversities.has(candidate.evaluation.plan.university)) continue;
    seenUniversities.add(candidate.evaluation.plan.university);
    picked.push(candidate);
  }
  return picked;
};

/**
 * PART 2 유리한 대학 — 추천 목록(PART 3) 안에서, 대학당 한 곳.
 * 리포트에 나오는 대학이 모두 PART 3 에서 분석되도록 목록 밖에서 고르지 않는다.
 */
const pickAdvantageousPlans = (
  recommended: CombinationCandidate[]
): PlanEvaluation[] => {
  const seenUniversities = new Set<string>();
  return [...recommended]
    .sort(
      (a, b) =>
        b.evaluation.advantageScore - a.evaluation.advantageScore ||
        b.fit - a.fit ||
        a.evaluation.plan.id.localeCompare(b.evaluation.plan.id)
    )
    .filter(({ evaluation: { plan } }) => {
      if (seenUniversities.has(plan.university)) {
        return false;
      }
      seenUniversities.add(plan.university);
      return true;
    })
    .slice(0, ADVANTAGE_LIST_SIZE)
    .map((candidate) => candidate.evaluation);
};

// ─── 목록에 넣지 않은 곳과 비교하지 못한 곳 ───

/** PART 3 "목록에 넣지 않은 곳"에 싣는 최대 수 */
export const NOT_LISTED_SIZE = 10;

/** 추천 범위까지의 거리 (판정 격차 단위). 범위 안이면 0 */
const distanceToRecommendRange = (gap: number): number => {
  if (gap < GAP_BANDS.소신하한) return GAP_BANDS.소신하한 - gap;
  if (gap > GAP_BANDS.안정상한) return gap - GAP_BANDS.안정상한;
  return 0;
};

const NOT_LISTED_ORDER: Record<NotListedReason, number> = {
  sameUniversityListed: 0,
  tierListFull: 0,
  snipingRegrouped: 1,
  snipingSameUniversity: 1,
  snipingListFull: 1,
  aboveRange: 2,
  belowRange: 2,
  ineligible: 3,
};

/**
 * 희망 학과와 같은 분류(FIT_SAME_CATEGORY 이상)로 비교했지만 목록에 넣지 않은 곳과 이유.
 * "같은 성적대인데 왜 이 대학은 없나"에 답한다. 이유는 목록을 고른 규칙 그대로다
 * (pickRecommendations·pickSniping). 추천 범위에 가까운 곳부터 NOT_LISTED_SIZE 곳.
 */
export const collectNotListed = (
  candidates: CombinationCandidate[],
  picked: Record<RecommendableTier, CombinationCandidate[]>,
  sniping: PlanEvaluation[]
): NotListedEntry[] => {
  const listedIds = new Set([
    ...RECOMMENDATION_TIERS.flatMap((tier) =>
      picked[tier].map((candidate) => candidate.evaluation.plan.id)
    ),
    ...sniping.map((evaluation) => evaluation.plan.id),
  ]);
  const reasonOf = (
    candidate: CombinationCandidate
  ): NotListedReason | null => {
    const { evaluation } = candidate;
    const gap = candidate.gapRatio;
    if (!evaluation.eligible) return "ineligible";
    if (gap === null) return null;
    if (gap < SNIPING_MIN_GAP) return "belowRange";
    if (gap < GAP_BANDS.소신하한 || evaluation.belowLatestCut) {
      if (evaluation.pastGroups.length > 0) return "snipingRegrouped";
      return sniping.some(
        (other) => other.plan.university === evaluation.plan.university
      )
        ? "snipingSameUniversity"
        : "snipingListFull";
    }
    if (gap > GAP_BANDS.안정상한) return "aboveRange";
    const { tier } = evaluation;
    if (tier !== "소신" && tier !== "적정" && tier !== "안정") return null;
    // 목록 밖 항목은 모두 희망 학과와 같은 분류라(아래 필터) 대학당 한 곳 규칙에
    // 걸리지 않는다. 빠진 이유는 구분별 개수 제한이다(사용자 결정 2026-12-15)
    return "tierListFull";
  };
  return candidates
    .filter(
      (candidate) =>
        candidate.fit >= FIT_SAME_CATEGORY &&
        !listedIds.has(candidate.evaluation.plan.id)
    )
    .flatMap((candidate) => {
      const reason = reasonOf(candidate);
      if (!reason) return [];
      const { evaluation } = candidate;
      const entry: NotListedEntry = {
        unitKey: evaluation.plan.id,
        university: evaluation.plan.university,
        department: evaluation.plan.department,
        group: evaluation.plan.group,
        reason,
        tier: evaluation.tier,
        gapRatio: candidate.gapRatio,
        ...(evaluation.referenceCut?.metric === "percentile"
          ? { percentileCut: true }
          : {}),
        ...(evaluation.safeCapped
          ? {
              safeCapReasons: evaluation.safeCapReasons,
              pastGroups: evaluation.pastGroups,
              resultYears: evaluation.resultYears,
            }
          : {}),
        ...(evaluation.belowLatestCut ? { belowLatestCut: true } : {}),
        ...(reason === "ineligible" && evaluation.ineligibleReason
          ? { ineligibleReason: evaluation.ineligibleReason }
          : {}),
      };
      return [entry];
    })
    .sort(
      (a, b) =>
        NOT_LISTED_ORDER[a.reason] - NOT_LISTED_ORDER[b.reason] ||
        distanceToRecommendRange(a.gapRatio ?? Infinity) -
          distanceToRecommendRange(b.gapRatio ?? Infinity) ||
        a.unitKey.localeCompare(b.unitKey)
    )
    .slice(0, NOT_LISTED_SIZE);
};

const WOMENS_UNIVERSITY = /여자대학교$/;
const TEACHER_TRACK = /교육과$|교육학과$|교육학부$/;

/**
 * 희망 학과와 같은 분류인데 같은 기준(대학 환산점수 vs 그 대학 환산점수 입결)으로 비교하지
 * 못한 곳과 원문 사유. 엔진 데이터에 들어오지 못한 곳(빌드 스크립트가 사유를 남긴 일반전형)과,
 * 엔진 데이터에는 있지만 이 학생 값과 같은 기준의 입결이 없는 곳을 모은다.
 * 남학생이면 여자대학교는 지원 자격이 없어 싣지 않는다. 교원 자격 트랙은 후보 수집과 같은
 * 기준으로 뺀다.
 */
/**
 * 희망 학과와 같은 분류인지 (비교하지 못한 곳·백분위 참고가 같은 범위를 쓴다).
 * 남학생이면 여자대학교, 교육 계열 희망이 아니면 교원 자격 트랙을 뺀다.
 */
const buildTargetScope = (
  preference: Pick<JeongsiPreference, "target" | "targetKind">,
  gender: StudentGender | undefined
) => {
  const targetIsEducation =
    findFieldGroup(toCategory(preference.target)) === "교육";
  return (unit: {
    university: string;
    department: string;
    category: string;
  }): boolean =>
    calcDepartmentFit(unit, preference) >= FIT_SAME_CATEGORY &&
    !(gender === "male" && WOMENS_UNIVERSITY.test(unit.university)) &&
    !(!targetIsEducation && TEACHER_TRACK.test(unit.department));
};

/** 캠퍼스를 붙인 대학 이름. 이미 붙어 있으면(분석용 계획) 그대로 둔다 */
/** 캠퍼스 표기가 없는 본교 모집단위에 붙이는 이름 */
export const MAIN_CAMPUS_LABEL = "본캠퍼스";

export const displayUniversityOf = (unit: {
  university: string;
  campus?: string;
}): string =>
  unit.campus && !unit.university.endsWith(unit.campus)
    ? `${unit.university} ${unit.campus}`
    : unit.university;

/** 백분위 참고 목록 최대 곳 수 */
export const PERCENTILE_REFERENCE_SIZE = 8;

/**
 * 백분위 입결만 있는 같은 분류 모집단위 중 추천 범위 근처(상향 하한 ~ 안정 상한)인 곳.
 * 구분 구간은 환산점수로 실측해 백분위에는 쓰지 않는다 — 차이만 싣고 차이 큰 순으로 둔다.
 */
/** 엔진에 넣지 못한 모집단위의 참고 비교 키 */
export const excludedUnitKeyOf = (unit: ExcludedUnit): string =>
  `excluded:${unit.university}|${unit.campus ?? ""}|${unit.department}|${unit.group}`;

/** 백분위 컷의 학년도 가중평균 (classify 의 기준컷과 같은 가중치, 모집인원 보정 없음) */
const weightedPercentileCut = (
  cuts: NonNullable<ExcludedUnit["percentileCuts"]>
): number => {
  const weightSum = cuts.reduce(
    (total, cut) => total + RESULT_YEAR_WEIGHTS[cut.year],
    0
  );
  return (
    cuts.reduce(
      (total, cut) => total + cut.cut70 * RESULT_YEAR_WEIGHTS[cut.year],
      0
    ) / weightSum
  );
};

/** 환산식을 옮기지 못한 모집단위를 학생 단순평균 백분위와 백분위 컷으로 비교한다 */
export const compareExcludedByPercentile = (
  units: ExcludedUnit[],
  studentValue: number
): PercentileReferenceEntry[] =>
  units.flatMap((unit): PercentileReferenceEntry[] => {
    const cuts = unit.percentileCuts ?? [];
    if (cuts.length === 0) return [];
    const referenceCut = roundTo3(weightedPercentileCut(cuts));
    const [latest] = [...cuts].sort((a, b) => b.year - a.year);
    return [
      {
        unitKey: excludedUnitKeyOf(unit),
        university: unit.campus
          ? `${unit.university}(${unit.campus})`
          : unit.university,
        department: unit.department,
        group: unit.group,
        studentValue,
        referenceCut,
        gap: roundTo3(studentValue - referenceCut),
        latestCut: { year: latest.year, cut: latest.cut70 },
      },
    ];
  });

const isReferenceGap = (gap: number): boolean =>
  gap >= SNIPING_MIN_GAP && gap <= GAP_BANDS.안정상한;

export const collectPercentileReference = ({
  plans,
  excludedComparisons = [],
  classify,
  preference,
  gender,
  track,
}: {
  plans: JeongsiAdmissionPlan[];
  /** compareExcludedByPercentile 결과 (범위 밖 포함) */
  excludedComparisons?: PercentileReferenceEntry[];
  classify: (plan: JeongsiAdmissionPlan) => PlanClassification;
  preference: Pick<JeongsiPreference, "target" | "targetKind">;
  gender: StudentGender | undefined;
  track: ReturnType<typeof resolveApplicantTrack>;
}): PercentileReferenceEntry[] => {
  const inScope = buildTargetScope(preference, gender);
  const fromExcluded = excludedComparisons.filter((entry) =>
    isReferenceGap(entry.gap)
  );
  return excludeOtherTrackSplits(plans.filter(inScope), track)
    .flatMap((plan): PercentileReferenceEntry[] => {
      const classification = classify(plan);
      const cut = classification.referenceCut;
      const gap = classification.gapRatio;
      if (
        !classification.eligible ||
        cut?.metric !== "percentile" ||
        gap === null ||
        !isReferenceGap(gap)
      ) {
        return [];
      }
      const latest = [...classification.cutHistory]
        .sort((a, b) => b.year - a.year)
        .find((entry) => entry.cut !== null);
      return [
        {
          unitKey: plan.id,
          university: displayUniversityOf(plan),
          department: plan.department,
          group: plan.group,
          studentValue: roundTo3(cut.value + gap),
          referenceCut: cut.value,
          gap: roundTo3(gap),
          latestCut:
            latest && latest.cut !== null
              ? { year: latest.year, cut: latest.cut }
              : null,
        },
      ];
    })
    .concat(fromExcluded)
    .sort((a, b) => b.gap - a.gap || a.unitKey.localeCompare(b.unitKey))
    .slice(0, PERCENTILE_REFERENCE_SIZE);
};

export const collectNotCompared = ({
  plans,
  excludedUnits,
  comparedExcludedKeys = new Set<string>(),
  comparedPlanIds,
  isComparable,
  preference,
  gender,
  track,
  isReachable = () => true,
}: {
  plans: JeongsiAdmissionPlan[];
  excludedUnits: ExcludedUnit[];
  /** 어느 학과로도 닿지 않는 대학은 싣지 않는다 */
  isReachable?: (unit: { university: string; campus?: string }) => boolean;
  /** 백분위로 비교한 제외 모집단위 키 (excludedUnitKeyOf) */
  comparedExcludedKeys?: Set<string>;
  comparedPlanIds: Set<string>;
  isComparable: (plan: JeongsiAdmissionPlan) => boolean;
  preference: Pick<JeongsiPreference, "target" | "targetKind">;
  gender: StudentGender | undefined;
  track: ReturnType<typeof resolveApplicantTrack>;
}): NotComparedEntry[] => {
  const inScope = buildTargetScope(preference, gender);

  const fromPlans: NotComparedEntry[] = excludeOtherTrackSplits(
    plans.filter(inScope),
    track
  )
    .filter(
      (plan) =>
        !comparedPlanIds.has(plan.id) &&
        !isComparable(plan) &&
        isReachable(plan)
    )
    .map((plan) => ({
      university: plan.university,
      department: plan.department,
      group: plan.group,
      reason: "noComparableResults" as const,
      ...(plan.formulaChangedYears
        ? { formulaChangedYears: plan.formulaChangedYears }
        : {}),
    }));
  const fromExcluded: NotComparedEntry[] = excludedUnits
    .filter(
      (unit) =>
        inScope(unit) &&
        !comparedExcludedKeys.has(excludedUnitKeyOf(unit)) &&
        isReachable(unit)
    )
    .map((unit) => ({
      university: unit.campus
        ? `${unit.university}(${unit.campus})`
        : unit.university,
      department: unit.department,
      group: unit.group,
      reason: unit.reason,
    }));
  return [...fromPlans, ...fromExcluded].sort(
    (a, b) =>
      a.reason.localeCompare(b.reason) ||
      a.university.localeCompare(b.university) ||
      a.department.localeCompare(b.department)
  );
};

/** 안정 추천이 없을 때 싣는 추가 검토 대상 수 */
export const SAFETY_REVIEW_SIZE = 4;

/**
 * 안정 추천이 한 곳 이하일 때 추가로 검토할 곳 (컨설턴트 요청 2026-12-13).
 * 추천 목록 밖에서 환산점수 입결 기준 여유가 안정 하한 이상인 곳을. 안정 상한을
 * 넘는 곳도 담는다(사용자 결정 2026-12-15, 고객사 최종본의 한림대 +8.8% 안정 검토).
 * 고르는 순서는
 * 희망 계열 안의 남은 곳, 그다음 같은 대계열 순으로 고른다. 대학마다 한 곳.
 * 면허 트랙(의약, 보건, 교육)과 대계열을 판정할 수 없는 계열(예체능 등)은 넣지 않는다.
 */
export const collectSafetyReview = ({
  plans,
  classify,
  listedIds,
  fitOfPlan,
  prestigeOf,
  targetCategory,
}: {
  plans: JeongsiAdmissionPlan[];
  classify: (plan: JeongsiAdmissionPlan) => PlanClassification;
  listedIds: Set<string>;
  /** 후보 범위 안이면 적합도, 밖이면 undefined */
  fitOfPlan: (plan: JeongsiAdmissionPlan) => number | undefined;
  prestigeOf: (university: string) => number;
  targetCategory: string;
}): SafetyReviewEntry[] => {
  const targetBroadField = toBroadField(targetCategory);
  const rows = plans.flatMap((plan) => {
    if (listedIds.has(plan.id)) return [];
    const fit = fitOfPlan(plan);
    if (fit === undefined) {
      if (
        targetBroadField === null ||
        toBroadField(plan.category) !== targetBroadField ||
        blocksBroadFieldExpansion(plan.category) ||
        isMedicalCategory(plan.category) ||
        TEACHER_TRACK.test(plan.department)
      ) {
        return [];
      }
    }
    const classification = classify(plan);
    const gap = classification.gapRatio;
    if (
      !classification.eligible ||
      gap === null ||
      classification.referenceCut?.metric !== "convertedScore" ||
      gap < GAP_BANDS.안정하한
    ) {
      return [];
    }
    return [{ plan, classification, gap, fit: fit ?? -1 }];
  });
  rows.sort(
    (a, b) =>
      b.fit - a.fit ||
      prestigeOf(b.plan.university) - prestigeOf(a.plan.university) ||
      a.gap - b.gap ||
      a.plan.id.localeCompare(b.plan.id)
  );
  const seen = new Set<string>();
  const picked: SafetyReviewEntry[] = [];
  for (const { plan, classification, gap, fit } of rows) {
    if (picked.length >= SAFETY_REVIEW_SIZE) break;
    if (seen.has(plan.university)) continue;
    seen.add(plan.university);
    picked.push({
      unitKey: plan.id,
      university: plan.university,
      department: plan.department,
      category: plan.category,
      group: plan.group,
      tier: classification.tier,
      gapRatio: roundTo3(gap),
      safeCapReasons: classification.safeCapReasons,
      inTargetField: fit >= 0,
      sameCategory: plan.category === targetCategory,
    });
  }
  return picked;
};

/** 비어 있는 분석 결과 (지원 가능한 모집단위가 없을 때) */
const emptyRecommendations = (): Record<
  "소신" | "적정" | "안정",
  PlanEvaluation[]
> => ({ 소신: [], 적정: [], 안정: [] });

/** 정시 분석 전체 수행 */
export const analyzeJeongsi = async (
  input: JeongsiInput
): Promise<JeongsiAnalysis> => {
  const [sourcePlans, resultIndex] = await Promise.all([
    loadAdmissionPlans(),
    loadAdmissionResultIndex(),
  ]);
  // 분교·캠퍼스는 대학 이름에 붙여 다른 대학으로 다룬다. 화면에 본교처럼 보였고,
  // 대학 서열이 본교 모집단위와 섞여 매겨졌다(2026-12-15 검수: 동국대 WISE, 건국대 글로컬)
  // 캠퍼스 표기가 없는 모집단위는 원문에서 본캠퍼스다. 같은 대학에 다른 캠퍼스가 있으면
  // "본캠퍼스"를 붙여 분교와 구분한다(검수 2026-12-15: 상명대 서울과 천안이 섞여 보임)
  const multiCampus = new Set(
    sourcePlans.filter((plan) => plan.campus).map((plan) => plan.university)
  );
  const plans = sourcePlans.map((plan) => {
    const campus =
      plan.campus ??
      (multiCampus.has(plan.university) ? MAIN_CAMPUS_LABEL : undefined);
    return campus
      ? {
          ...plan,
          campus,
          university: displayUniversityOf({ ...plan, campus }),
        }
      : plan;
  });

  const { score, preference, gender } = input;
  const diagnosis = diagnoseScore(score);

  const { universityPrestige, isUniversityReachable } = createCutEstimator(
    score,
    plans,
    resultIndex
  );

  // 분류는 유리도보다 먼저 필요하다 — 후보 풀 확대 여부를
  // "밴드가 찼는가"로 판단하기 때문이다. 모집단위별로 1회만 계산.
  const classificationCache = new Map<string, PlanClassification>();
  const classificationOf = (plan: JeongsiAdmissionPlan): PlanClassification => {
    const cached = classificationCache.get(plan.id);
    if (cached) {
      return cached;
    }

    const results = findResults(resultIndex, plan);
    const classification = classifyForStudent(score, plan, results);
    classificationCache.set(plan.id, classification);
    return classification;
  };

  // 같은 학과의 인문·자연 분리 모집은 학생 계열에 맞는 단위만 후보로 둔다
  // 입결이 없거나, 있어도 이 학생 값과 원문만으로 비교할 수 없는 모집단위
  // (예: 표준점수 반영 대학의 환산점수 입결 — 민감도가 원문에 없음)는
  // 후보에서 뺀다. 기준컷 없이 구분을 매기면 추측이다(실측: 기본값 "적정"이
  // 붙은 40곳이 "공개 기준컷이 없어 … 판단한 구분"으로 추천됨).
  // 남학생이면 여자대학교는 지원 자격이 없어 후보에 넣지 않는다.
  // 평균 백분위 입결만 공개한 대학(경희대, 중앙대, 연세대, 국민대)도 후보에 넣는다
  // (사용자 결정 2026-12-12: 빼면 경희대 수준 학생에게 그 아래 대학만 추천됐다).
  // 영어와 반영비율이 빠진 비교라 안정으로는 매기지 않고(SafeCapReason "백분위 입결"),
  // 리포트가 백분위 비교임을 밝힌다. 2026-11-15 의 제외 결정을 대체한다.
  const studentPlans = excludeOtherTrackSplits(
    excludeWomensUniversities(plans, gender).filter(
      (plan) =>
        findResults(resultIndex, plan).length > 0 &&
        classificationOf(plan).gapRatio !== null
    ),
    resolveApplicantTrack(score)
  );

  // 희망 조건 필터 — 희망 학과·같은 분류, 밴드가 안 차면 같은 계열(의약은 학과별)
  const pool = collectCandidatePlans(studentPlans, preference, (staged) => {
    const counts = countFilledBands(
      staged.map((entry) => classificationOf(entry.plan))
    );
    return RECOMMENDATION_TIERS.every(
      (tier) => counts[tier] >= RECOMMENDATION_SIZE
    );
  });
  const matched = pool.plans;

  // 영어 영향력 보정의 기준이 되는 후보 집단 평균
  const averageEnglishLoss =
    average(
      matched.map((entry) =>
        calcEnglishLoss(
          entry.plan.formula,
          score.english.grade,
          resolveAreaRatios(score, entry.plan.formula).english
        )
      )
    ) ?? 0;
  const context: AdvantageContext = { averageEnglishLoss };

  // 다음 해 컷 이동 실측 — 학생과 무관한 데이터 통계라 분석마다 한 번 만든다.
  // 소수 모집 모집단위는 컷이 더 크게 움직여(classify.ts SMALL_QUOTA_MAX) 소수 모집끼리 잰다.
  const resultsOfPlan = (plan: JeongsiAdmissionPlan): JeongsiResultEntry[] =>
    findResults(resultIndex, plan);
  const movement = buildCutMovement(plans, resultsOfPlan);
  const smallQuotaMovement = buildCutMovement(
    plans,
    resultsOfPlan,
    "smallQuota"
  );

  const candidates: CombinationCandidate[] = matched.map((entry) => {
    const classification = classificationOf(entry.plan);
    const evaluation = toEvaluation(score, classification, context);

    const smallQuota = isSmallQuota(entry.plan.quota);
    const historicalPassRate =
      evaluation.gapRatio === null ||
      evaluation.referenceCut?.metric !== "convertedScore"
        ? null
        : passRateFor(
            smallQuota ? smallQuotaMovement : movement,
            evaluation.gapRatio
          );
    return {
      evaluation: {
        ...evaluation,
        historicalPassRate,
        ...(historicalPassRate === null
          ? {}
          : {
              historicalPassRateScope: smallQuota
                ? ("smallQuota" as const)
                : ("all" as const),
            }),
      },
      fit: entry.fit,
      gapRatio: classification.gapRatio,
      prestige: universityPrestige(entry.plan.university),
    };
  });

  /**
   * 희망 계열이 선택과목 제한으로 전멸한 경우 (specs/013 §6.1-e).
   *
   * 문과 선택과목으로 의대를 희망하는 식의 케이스다. 이때 학생에게
   * 가장 중요한 정보는 "응시 과목 때문에 지원 자체가 불가능하다"
   * 이므로, 다른 대계열로 대체해 추천하지 않는다. 간호·생명과학을
   * 대신 제시하는 것은 질문에 답하지 않는 것이다.
   *
   * 판정 범위는 "희망 학과 일치 + 같은 계열그룹"까지다. 의대 지망생의
   * 치·한·수의·약처럼 같은 계열그룹 안의 모집단위는 실제 하향
   * 선택지이므로 그중 지원 가능한 곳이 있으면 전멸이 아니다.
   * 대계열(3단계) 확대분은 범위에서 제외한다 — 거기까지 끌어오는 것이
   * 금지된 "다른 계열로 대체" 다.
   */
  const desiredScope = candidates.filter(
    (_candidate, index) => matched[index].fit >= FIT_FIELD_GROUP
  );
  const desiredScopeAllIneligible =
    desiredScope.length > 0 &&
    desiredScope.every((candidate) => !candidate.evaluation.eligible);

  /**
   * 제한에 걸린 모집단위 — "왜 이 대학이 목록에 없는지" 설명 근거.
   * 적합도 높은 순으로 싣는다.
   */
  const ineligiblePlans = [...candidates]
    .filter((candidate) => !candidate.evaluation.eligible)
    .sort(
      (a, b) =>
        b.fit - a.fit ||
        a.evaluation.plan.id.localeCompare(b.evaluation.plan.id)
    )
    .map((candidate) => candidate.evaluation);

  if (desiredScopeAllIneligible) {
    return {
      input,
      diagnosis,
      selection: {
        poolStage: pool.stage,
        moderateBandSubstituted: false,
        blockedByRestrictions: true,
      },
      ineligiblePlans,
      advantageousPlans: [],
      recommendations: emptyRecommendations(),
      sniping: [],
      combinations: [],
    };
  }

  // 후보는 희망 학과와 같은 계열그룹까지만 모은다(대계열 확대 없음).
  const applicable = candidates.filter(
    (candidate) =>
      candidate.evaluation.eligible && candidate.evaluation.tier !== "지원불가"
  );

  const { picked, substituted } = pickRecommendations(
    applicable,
    preference.priority,
    preference.region
  );

  // PART 3 목록이 리포트의 대학 목록이다. 유리한 대학(PART 2)·원서 조합(PART 4)·
  // 상세(PART 5)는 모두 이 안에서만 고른다(specs/014 A1).
  const recommended = RECOMMENDATION_TIERS.flatMap((tier) => picked[tier]);
  const advantageousPlans = pickAdvantageousPlans(recommended);
  const sniping = pickSniping(applicable, recommended).map(
    (candidate) => candidate.evaluation
  );
  const notListed = collectNotListed(candidates, picked, sniping).filter(
    (entry) => {
      const plan = plans.find((candidate) => candidate.id === entry.unitKey);
      return !plan || isUniversityReachable(plan);
    }
  );
  const excludedUnits = await loadExcludedUnits();
  const applicantTrack = resolveApplicantTrack(score);
  const inTargetScope = buildTargetScope(preference, gender);
  // 범위 밖(성적과 동떨어진 곳)도 비교는 한 것이므로 "비교하지 못한 곳"에서 뺀다
  const excludedComparisons = compareExcludedByPercentile(
    excludeOtherTrackSplits(
      excludedUnits.filter(inTargetScope),
      applicantTrack
    ),
    calcSimpleAveragePercentile(score)
  );
  // 추천 목록에 실은 곳은 참고 목록에서 뺀다
  const listedIds = new Set([
    ...recommended.map((candidate) => candidate.evaluation.plan.id),
    ...sniping.map((evaluation) => evaluation.plan.id),
  ]);
  const percentileReference = collectPercentileReference({
    plans: plans.filter(
      (plan) =>
        findResults(resultIndex, plan).length > 0 && !listedIds.has(plan.id)
    ),
    excludedComparisons,
    classify: classificationOf,
    preference,
    gender,
    track: resolveApplicantTrack(score),
  });
  const percentileReferenceIds = new Set(
    percentileReference.map((entry) => entry.unitKey)
  );
  const notCompared = collectNotCompared({
    plans,
    excludedUnits,
    comparedExcludedKeys: new Set(
      excludedComparisons.map((entry) => entry.unitKey)
    ),
    comparedPlanIds: new Set(studentPlans.map((plan) => plan.id)),
    // 백분위 참고 목록에 실은 곳은 그 목록이 다룬다
    isComparable: (plan) =>
      percentileReferenceIds.has(plan.id) ||
      (findResults(resultIndex, plan).length > 0 &&
        classificationOf(plan).gapRatio !== null &&
        classificationOf(plan).referenceCut?.metric === "convertedScore"),
    preference,
    gender,
    track: resolveApplicantTrack(score),
    isReachable: isUniversityReachable,
  });
  // 안정 추천이 없으면 목록 밖에서 여유가 안정 구간인 곳을 추가 검토 대상으로 싣는다
  const fitByPlanId = new Map(
    matched.map((entry) => [entry.plan.id, entry.fit])
  );
  const safetyReview =
    picked.안정.length <= 1 && recommended.length > 0
      ? collectSafetyReview({
          plans: studentPlans,
          classify: classificationOf,
          listedIds,
          fitOfPlan: (plan) => fitByPlanId.get(plan.id),
          prestigeOf: universityPrestige,
          targetCategory: toCategory(preference.target),
        })
      : [];
  const combinations = addSnipingCombination(
    markRecommendedCombination(
      buildCombinations(recommended, preference.risk, {
        priority: preference.priority,
        region: preference.region,
      }),
      recommended,
      preference.risk,
      preference.region
    ),
    sniping,
    preference.risk
  );

  return {
    input,
    diagnosis,
    selection: {
      poolStage: pool.stage,
      moderateBandSubstituted: substituted,
      outsideRegionTiers: RECOMMENDATION_TIERS.filter((tier) =>
        picked[tier].some(
          (candidate) =>
            !isInPreferredRegion(preference.region)(candidate.evaluation.plan)
        )
      ),
      blockedByRestrictions: false,
      outOfRange: {
        tooHigh: candidates.filter(
          (candidate) =>
            candidate.evaluation.eligible &&
            candidate.gapRatio !== null &&
            candidate.gapRatio < GAP_BANDS.소신하한
        ).length,
        tooLow: candidates.filter(
          (candidate) =>
            candidate.evaluation.eligible &&
            candidate.gapRatio !== null &&
            candidate.gapRatio > GAP_BANDS.안정상한
        ).length,
      },
    },
    ineligiblePlans,
    advantageousPlans,
    recommendations: {
      소신: picked.소신.map((candidate) => candidate.evaluation),
      적정: picked.적정.map((candidate) => candidate.evaluation),
      안정: picked.안정.map((candidate) => candidate.evaluation),
    },
    sniping,
    combinations,
    notListed,
    notCompared,
    percentileReference,
    ...(safetyReview.length > 0 ? { safetyReview } : {}),
  };
};
