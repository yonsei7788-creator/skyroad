/**
 * 정규화 원본(libs/jeongsi/data/source) → 엔진 입력 JSON 변환기
 *
 * 출력
 * - libs/jeongsi/data/admission-plans-2027.json   JeongsiAdmissionPlan[]
 * - libs/jeongsi/data/admission-results.json      JeongsiResultEntry[]
 * - libs/jeongsi/data/source/engine-conversion-report.json  제외 사유·검증 통계
 *
 * 원칙 — 틀린 환산식보다 빠진 모집단위가 낫다.
 * 엔진의 ConversionFormula 로 **정확히** 표현되는 모집단위만 옮기고,
 * 나머지는 사유를 남기고 제외한다. 근거는 specs/012 §8.
 *
 * Usage: npx tsx scripts/jeongsi/build-engine-data.ts
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  validateAdmissionPlans,
  validateAdmissionResults,
} from "../../libs/jeongsi/data/index.ts";
import { convertScore } from "../../libs/jeongsi/engine/convert-score.ts";
import { DEPARTMENT_CATEGORY_MAP } from "../../libs/report/constants/department-category-map.ts";
import { classifyDepartmentByKeyword } from "./department-keywords.ts";

import type {
  SourceBonus,
  SourceCompetition,
  SourceConvertedTable,
  SourceFormula,
  SourceGradeScoreTable,
  SourceReference,
  SourceResultScore,
  SourceStandardMax,
  SourceUnit,
  SourceUniversity,
} from "../../libs/jeongsi/source-types.ts";
import type {
  AdmissionGroup,
  AreaSelectionRule,
  SelectionItem,
  BonusPolicy,
  BonusRule,
  ConversionFormula,
  ConvertedTableSource,
  EnglishPolicy,
  ExcludedUnit,
  GradeScoreTable,
  HistoryPolicy,
  InquiryBonusRule,
  InquirySubject,
  JeongsiAdmissionPlan,
  JeongsiResultEntry,
  MathElective,
  NotComparedReason,
  ResultCut,
  ResultYear,
  ScoreArea,
  ScoreMetric,
  SelectionRankBasis,
  SubjectRestriction,
  SuneungGrade,
  SuneungScore,
} from "../../libs/jeongsi/types.ts";

const DATA_DIR = path.join(process.cwd(), "libs", "jeongsi", "data");
const SOURCE_DIR = path.join(DATA_DIR, "source");

const ADMISSION_YEAR = 2027;
const RESULT_YEARS: ResultYear[] = [2026, 2025, 2024];
/** 엔진이 판정에 쓰는 입결 학년도 (engine/classify.ts RESULT_YEARS) */
const ENGINE_RESULT_YEARS: ResultYear[] = [2025, 2026];
const GRADES: SuneungGrade[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * 일반전형 판정. 특별전형(농어촌·특성화고·기회균형 등)은 지원자격이
 * 있어야 해서 일반 학생 추천 후보가 될 수 없다.
 */
const GENERAL_TRACK_PATTERN = /일반|수능|정시/;
const SPECIAL_TRACK_PATTERN =
  /농|어촌|특성화|기초|차상위|저소득|기회|배려|재외|북한|서해|만학|성인|특수교육|장애|보훈|인재|지역|군사|실기|실적|특기|다문화|독립|직업|재직|선취업|평생|통합|위탁|국방|안보|계약|정원외|교과|외국인|특별|신학|성김대건|야간|교차|사범계|자율전공/;

/**
 * 표준점수 "전국 최고점" 추정치. 원문(35 시트)에 확정 최고점이 없는 영역에만 쓴다.
 * 이 값으로 정규화하는 대학은 환산점수 절대값이 몇 % 어긋날 수 있어
 * 환산점수 입결 비교에 쓰지 않는다(confidence = "estimated").
 * 탐구 표준점수는 과목마다 최고점이 달라 하나의 분모로 쓸 수 없어 늘 추정이다.
 */
const ESTIMATED_STANDARD_MAX = { main: 140, inquiry: 72 };

/**
 * 전형 총점 중 수능 비율 하한(%). 서울대(80)·연세대(95)·중앙대(90) 같은
 * 주요 대학 일반전형이 교과 평가를 소폭 섞는다. 이 경우 수능만으로 계산한
 * 입결(백분위·수능 환산점수)만 비교하고, plan.suneungWeight 로 남긴다.
 * 수능이 절반 이상이면 넣고, 80% 미만은 엔진이 안정으로 매기지 않는다
 * (classify.ts "수능 외 전형 요소", 사용자 결정 2026-12-13). 절반 미만은 수능만으로 본
 * 판정이 전형 결과를 말해 주지 못해 뺀다.
 */
const MIN_SUNEUNG_WEIGHT = 50;

/** 비율 합 허용 오차 */
const RATIO_SUM_TOLERANCE = 0.01;

/** 일관성 검증에서 이 이상 벗어나면 리포트에 경고로 남긴다 (%) */
const CONSISTENCY_WARN_RATIO = 8;

// ─── 제외 사유 ───

const RELIGION_CATEGORIES = new Set(["신학", "불교학"]);

const REASON = {
  notRecruiting: "2027 미모집",
  groupUnknown: "모집군 가·나·다 아님",
  specialTrack: "특별전형(일반전형 아님)",
  suneungWeight: "수능 비율 50% 미만",
  formulaMissing: "2027 반영방법 없음",
  areaRule: "상위 영역 선택 규칙 미지원(한국사·과목 단위·중첩 선택 등)",
  metric: "활용지표 미지원(등급점수·미반영)",
  totalScore: "수능 환산 만점 미기재",
  baseConstant: "기본점수 상수 포함(엔진 미지원)",
  rankText: "산출식에 순위·가중치 규칙",
  commonDenominator: "공통 분모형 산출식(엔진 미지원)",
  denominator: "정규화 분모를 산출식에서 확정할 수 없음",
  ratioSum: "반영비율 합 100 아님(가중치형)",
  englishTable: "영어 환산표 없음·미확정",
  englishScale: "영어 환산표 스케일과 산출식 불일치",
  englishMode: "영어 반영방식 미지원",
  historyMode: "한국사 반영방식 미지원",
  inquiryCombine: "탐구 반영방식 미지원",
  convertedTable: "탐구 변환표준점수표 없음·불완전",
  convertedTableSplitMax:
    "사탐·과탐 변표 최고점이 달라 환산 분모를 원문으로 정할 수 없음",
  bonus: "가산점 유형 미지원",
  estimatedMax: "원문에 없는 최고점·만점이 필요한 환산식",
  mathRestriction: "수학 지정과목 해석 불가",
  inquiryRestriction: "탐구 지정 원문 확인 필요",
  quota: "2027 모집인원 미공개·0명",
  category: "표준 카테고리 매칭 실패",
  religion: "종교 계열 학과(추천 제외)",
  noResults: "공개 입결 없음(근거 없는 대학은 노출하지 않음)",
} as const;

type ReasonText = (typeof REASON)[keyof typeof REASON];

type Outcome<T> = { ok: true; value: T } | { ok: false; reason: ReasonText };

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const fail = <T>(reason: ReasonText): Outcome<T> => ({ ok: false, reason });

// ─── 원본 읽기 ───

const readSource = <T>(name: string): T[] =>
  JSON.parse(
    readFileSync(path.join(SOURCE_DIR, `${name}.json`), "utf-8")
  ) as T[];

const groupBy = <T>(
  entries: T[],
  keyOf: (entry: T) => string
): Map<string, T[]> => {
  const map = new Map<string, T[]>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const bucket = map.get(key);
    if (bucket) {
      bucket.push(entry);
      continue;
    }
    map.set(key, [entry]);
  }
  return map;
};

const units = readSource<SourceUnit>("units");
const admissionsUrlByCode = new Map(
  readSource<SourceUniversity>("universities").map((entry) => [
    entry.code,
    entry.admissionsUrl,
  ])
);
const sourceById = new Map(
  readSource<SourceReference>("sources").map((entry) => [entry.id, entry])
);

/** 출처 문서가 2027 정시 모집요강이면 그 쪽 표기 (예: "p.18~19") */
const guidePagesOf = (unit: SourceUnit): string | undefined =>
  sourceById
    .get(unit.sourceId ?? "")
    ?.doc?.match(/^2027 정시 모집요강 (p\.[^(]+?)\s*\(/)?.[1];
const formulaById = new Map(
  readSource<SourceFormula>("formulas").map((entry) => [entry.id, entry])
);
const englishTableById = new Map(
  readSource<SourceGradeScoreTable>("english-tables").map((entry) => [
    entry.id,
    entry,
  ])
);
const historyTableById = new Map(
  readSource<SourceGradeScoreTable>("history-tables").map((entry) => [
    entry.id,
    entry,
  ])
);
const convertedTableById = new Map(
  readSource<SourceConvertedTable>("converted-standard-tables").map((entry) => [
    entry.id,
    entry,
  ])
);
/** 35 시트의 2027 확정 표준점수 최고점 (국어·수학). 없으면 null */
const officialStandardMax = (area: "국어" | "수학"): number | null => {
  const row = readSource<SourceStandardMax>("standard-max").find(
    (entry) =>
      entry.year === ADMISSION_YEAR &&
      entry.area === area &&
      entry.subject === "전체" &&
      entry.status === "확정"
  );
  return typeof row?.highest === "number" ? row.highest : null;
};
const OFFICIAL_STANDARD_MAX = {
  korean: officialStandardMax("국어"),
  math: officialStandardMax("수학"),
  inquiry: null,
} as const;

/**
 * 35 시트의 2027 확정 탐구 과목별 최고점. 엔진 과목명(평가원 표기에서 띄어쓰기·가운뎃점
 * 제거, Ⅰ→I)으로 옮긴다. 엔진 과목이 하나라도 빠지면 null — 그 과목 학생을 계산할 수 없다.
 */
const INQUIRY_MAX_BY_SUBJECT = ((): Record<InquirySubject, number> | null => {
  const engineName = (subject: string): string =>
    subject.replace(/[\s·]/g, "").replace(/Ⅱ/g, "II").replace(/Ⅰ/g, "I");
  const map: Record<string, number> = {};
  for (const row of readSource<SourceStandardMax>("standard-max")) {
    if (
      row.year === ADMISSION_YEAR &&
      row.status === "확정" &&
      (row.area === "사회탐구" || row.area === "과학탐구") &&
      typeof row.highest === "number"
    ) {
      map[engineName(row.subject)] = row.highest;
    }
  }
  const subjects: InquirySubject[] = [
    "생활과윤리",
    "윤리와사상",
    "한국지리",
    "세계지리",
    "동아시아사",
    "세계사",
    "경제",
    "정치와법",
    "사회문화",
    "물리학I",
    "화학I",
    "생명과학I",
    "지구과학I",
    "물리학II",
    "화학II",
    "생명과학II",
    "지구과학II",
  ];
  return subjects.every((subject) => map[subject] !== undefined)
    ? (Object.fromEntries(
        subjects.map((subject) => [subject, map[subject]])
      ) as Record<InquirySubject, number>)
    : null;
})();

/**
 * 탐구 표준점수를 과목별 최고점으로 나눈다고 밝힌 산출식 원문.
 * 서울과기대 · 울산대 의예 · 전남대 · 대구교대 · 한림대 의학의 표기를 그대로 잡는다.
 */
const PER_SUBJECT_MAX_PATTERN =
  /과목별\s*\(?\s*표준점수\s*\/\s*과목(별\s*표준점수)?\s*최고점|탐구는\s*과목\)\s*별\s*전국\s*최고\s*표준점수|과목\s*표준점수\s*\/\s*해당\s*과목\s*전국\s*최고\s*표준점수|\(a\s*\/\s*a\s*최고\)\s*\+\s*\(b\s*\/\s*b\s*최고\)/;

/** 표준점수 분모. 원문 확정값이 없으면 추정치(호출부가 estimated 로 표시) */
const standardMaxOf = (area: "korean" | "math" | "inquiry"): number =>
  OFFICIAL_STANDARD_MAX[area] ??
  (area === "inquiry"
    ? ESTIMATED_STANDARD_MAX.inquiry
    : ESTIMATED_STANDARD_MAX.main);

/** 표준점수 분모를 원문 확정값이 아니라 추정치로 채우는지 */
const usesEstimatedStandardMax = (
  metric: ScoreMetric,
  area: "korean" | "math" | "inquiry"
): boolean => metric === "standard" && OFFICIAL_STANDARD_MAX[area] === null;

const bonusesByFormula = groupBy(
  readSource<SourceBonus>("bonuses"),
  (entry) => entry.formulaId
);
const competitionsByUnit = groupBy(
  readSource<SourceCompetition>("competitions"),
  (entry) => `${entry.unitId}|${entry.year}`
);
const resultScoresByUnit = groupBy(
  readSource<SourceResultScore>("result-scores"),
  (entry) => `${entry.unitId}|${entry.year}`
);

// ─── 값 헬퍼 ───

const toNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const nearlyEqual = (a: number, b: number): boolean =>
  Math.abs(a - b) <= RATIO_SUM_TOLERANCE * Math.max(1, Math.abs(b));

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

/** 원본 등급표 → 9칸이 모두 숫자인 GradeScoreTable */
const toGradeTable = (
  table: SourceGradeScoreTable | undefined,
  transform: (value: number) => number = (value) => value
): GradeScoreTable | null => {
  if (!table) {
    return null;
  }
  const result = {} as GradeScoreTable;
  for (const grade of GRADES) {
    const value = toNumber(table.scoreByGrade[String(grade)]);
    if (value === null) {
      return null;
    }
    result[grade] = round3(transform(value));
  }
  return result;
};

const ZERO_TABLE = Object.fromEntries(
  GRADES.map((grade) => [grade, 0])
) as GradeScoreTable;

// ─── 환산식 변환 ───

const METRIC_BY_LABEL: Record<string, ScoreMetric> = {
  표준점수: "standard",
  백분위: "percentile",
  변환표준점수: "convertedStandard",
};

/** 정규화 분모 체계. 산출식 원문에서 판정한다 */
type DenominatorFamily = "percentile" | "fixed200" | "highest" | "weighted";

const BASE_CONSTANT_PATTERN =
  /기본\s*점수(?!\s*없음)|[{[(=]\s*\d{2,4}\s*\+|^\s*\d{2,4}\s*\+|\(\s*\d+%\s*\+\s*\d+%\s*×|[×x]\s*\d+(?:\.\d+)?\s*\+\s*\d{2,4}(?![\d.]|\s*[×x%])/;

/**
 * 산출식 원문의 기본점수 (모든 지원자에게 똑같이 더하는 상수).
 * - 맨 앞 상수: "800 + [...] × 2", "=90 + {...}", "전형총점 = 기본점수 700 + [...]"
 * - 배율 뒤 상수: "(상위 3개 영역 평균×8.5+150)×수능 반영비율(50%)" → 150 × 50%
 * - 영역 기본점수: "영역 기본점수(800×비율) + ..." → 800
 * - 비율 기본점수: "만점 × 비율 × (60% + 40% × 백분위/100)" → 만점 × 60%
 * 원문에서 읽지 못하면 null (BASE_CONSTANT_PATTERN 에 걸리면 제외한다).
 */
const resolveBaseScore = (text: string, totalScore: number): number | null => {
  const leading = text.match(
    /^\s*(?:[^\d=]{0,12}=\s*)?(?:기본\s*점수\s*)?[{[(]?\s*(\d{2,4})\s*\+/
  );
  const areaBase = text.match(/기본\s*점수\s*\(\s*([\d,]+)\s*×\s*비율\s*\)/);
  const shareBase = text.match(/\(\s*(\d+)%\s*\+\s*(\d+)%\s*×/);
  const afterMultiplier = text.match(
    /[×x]\s*\d+(?:\.\d+)?\s*\+\s*(\d{2,4})(?![\d.]|\s*[×x%])/
  );
  let base: number | null = null;
  if (leading) {
    base = Number(leading[1]);
  } else if (areaBase) {
    base = Number(areaBase[1].replace(",", ""));
  } else if (shareBase && Number(shareBase[1]) + Number(shareBase[2]) === 100) {
    base = (totalScore * Number(shareBase[1])) / 100;
  } else if (afterMultiplier) {
    const share = text.match(/반영비율\s*\(\s*(\d+)%\s*\)/);
    base = (Number(afterMultiplier[1]) * Number(share?.[1] ?? 100)) / 100;
  }
  return base !== null && base > 0 && base < totalScore ? base : null;
};
const RANK_TEXT_PATTERN = /정렬|순위별|가중치/;
const COMMON_DENOMINATOR_PATTERN = /Σ\s*\(?\s*영역\s*최고/;
const FIXED_200_PATTERN = /[÷/]\s*200(?![\d,])|200점\s*기준/;
/** "(최고 800점 기준)" 같은 만점 표기와 구분한다 */
const HIGHEST_PATTERN = /최고\s*(표준|표점|변표|변환|점)/;

/** "표준점수×비율×5" — 만점 1000 이면 ÷200 과 같다 (중앙대) */
const RATIO_MULTIPLIER_PATTERN = /×\s*비율\s*×\s*(\d+(?:\.\d+)?)/;

const detectFamily = (
  formula: SourceFormula,
  metrics: { korean: ScoreMetric; math: ScoreMetric; inquiry: ScoreMetric },
  totalScore: number
): DenominatorFamily | null => {
  const allPercentile = Object.values(metrics).every(
    (metric) => metric === "percentile"
  );
  if (allPercentile) {
    return "percentile";
  }
  const text = formula.formulaText ?? "";
  if (FIXED_200_PATTERN.test(text)) {
    return "fixed200";
  }
  const multiplier = Number(text.match(RATIO_MULTIPLIER_PATTERN)?.[1]);
  if (multiplier > 0 && nearlyEqual(multiplier * 200, totalScore)) {
    return "fixed200";
  }
  if (HIGHEST_PATTERN.test(text)) {
    return "highest";
  }
  return null;
};

/** 엔진 환산식 + 해석 메타 */
interface ConvertedFormula {
  formula: ConversionFormula;
  restrictions?: SubjectRestriction;
  family: DenominatorFamily;
  /**
   * exact: 정규화 분모가 확정값(백분위 100, ÷200)이라 환산점수 절대값을
   *        대학 산출식과 같게 재현한다.
   * estimated: 전국 최고점 추정치를 썼다. 환산점수 입결 비교에 쓰지 않는다.
   */
  confidence: "exact" | "estimated";
  /** 가중합 산출식 대학의 공시 가중치 표기 (plan.statedRatios) */
  statedRatios?: string;
  /** formula.ratios 를 원문에 없는 최고점 추정치로 역산했다 (plan.areaSharesEstimated) */
  sharesEstimated?: boolean;
}

/** 영역 지표 1점이 환산 총점에 기여하는 점수 */
const pointValue = (
  ratio: number,
  totalScore: number,
  baseMax: number
): number => ((ratio / 100) * totalScore) / baseMax;

const resolveBaseMax = (
  metric: ScoreMetric,
  family: DenominatorFamily,
  area: "korean" | "math" | "inquiry",
  tableMax: number | null
): number => {
  const kind = area === "inquiry" ? "inquiry" : "main";
  if (metric === "percentile") {
    return 100;
  }
  if (family === "fixed200") {
    // 탐구는 "2과목 합 ÷ 200" 또는 "평균 ÷ 100" 이고 둘은 같은 값이다.
    // 과목당 만점이 70 안팎이라 평균 ÷ 200 으로는 배점의 35% 밖에 못
    // 채운다. 원본에 '평균'으로 적힌 건국대도 입결 역산(백분위 85 →
    // 666.5 vs 공시 666.51)으로 합 ÷ 200 임을 확인했다.
    return kind === "inquiry" ? 100 : 200;
  }
  if (metric === "convertedStandard" && tableMax !== null) {
    return tableMax;
  }
  return standardMaxOf(area);
};

/**
 * 변표의 열. 사탐·과탐 열이 같으면 하나(common)만, 다르면 두 열을 모두 싣는다.
 * 학생이 실제 응시한 과목의 열을 엔진이 고른다. 모집단위 계열(인문·자연)로
 * 한 열을 고르면 사탐 응시자에게 과탐 열 점수를 줄 수 있다(실측: 전북대).
 * 한 열이 원문에 "해당없음"이면 그 열은 null 이다 — 그 과목 응시자는 이 표로
 * 계산할 수 없다(값을 만들지 않는다).
 */
interface ConvertedColumns {
  source: ConvertedTableSource;
  common?: Record<number, number>;
  science?: Record<number, number> | null;
  social?: Record<number, number> | null;
}

const toColumn = (
  values: Map<number, number | null>
): Record<number, number> | null => {
  const result: Record<number, number> = {};
  for (let percentile = 0; percentile <= 100; percentile += 1) {
    const value = values.get(percentile);
    if (value === undefined || value === null) {
      return null;
    }
    result[percentile] = value;
  }
  return result;
};

const resolveConvertedTable = (
  formula: SourceFormula
): Outcome<ConvertedColumns> => {
  const table = convertedTableById.get(formula.inquiry.convertedTableId ?? "");
  if (!table) {
    return fail(REASON.convertedTable);
  }
  const social = new Map<number, number | null>();
  const science = new Map<number, number | null>();
  for (const row of table.rows) {
    social.set(row.percentile, toNumber(row.social));
    science.set(row.percentile, toNumber(row.science));
  }

  const reference = sourceById.get(table.sourceId ?? "");
  const source: ConvertedTableSource = {
    // '전년도 대체' 표는 전년도 표를 그해 ID 로 옮긴 것이라 실제 학년도로 밝힌다
    year: table.status === "전년도 대체" ? table.year - 1 : table.year,
    ...(table.scope ? { scope: table.scope } : {}),
    ...(reference?.doc ? { doc: reference.doc } : {}),
    ...(reference?.url ? { url: reference.url } : {}),
  };
  const sameColumns = table.rows.every(
    (row) => toNumber(row.social) === toNumber(row.science)
  );
  if (sameColumns) {
    const common = toColumn(science);
    return common ? ok({ source, common }) : fail(REASON.convertedTable);
  }
  const scienceColumn = toColumn(science);
  const socialColumn = toColumn(social);
  if (!scienceColumn && !socialColumn) {
    return fail(REASON.convertedTable);
  }
  return ok({ source, science: scienceColumn, social: socialColumn });
};

/**
 * 탐구 분모가 과목 계열(사탐·과탐) 표마다 다르다고 밝힌 산출식 원문.
 * 예) 서울시립대 "그 과목 계열(사회·과학·직업탐구)의 변환표준점수 최고점",
 *     이화여대 "탐구1 계열 변표 최고점 … 과목이 속한 표(사회탐구 표·과학탐구 표)"
 */
const PER_TRACK_MAX_PATTERN = /계열[^,.]{0,30}변(?:환표준점수|표)\s*최고점/;

/** 열마다 최고점. 열이 없으면 넣지 않는다 */
const columnMaxima = (columns: ConvertedColumns): number[] =>
  [columns.common, columns.science, columns.social].flatMap((column) =>
    column ? [Math.max(...Object.values(column))] : []
  );

const MATH_ELECTIVE_PATTERNS: [MathElective, RegExp][] = [
  ["확률과통계", /확률과\s*통계|확통/],
  ["미적분", /미적분/],
  ["기하", /기하/],
];

const parseMathElectives = (text: string): MathElective[] =>
  /^수학\s*\(전체\)$/.test(text.trim())
    ? MATH_ELECTIVE_PATTERNS.map(([elective]) => elective)
    : MATH_ELECTIVE_PATTERNS.filter(([, pattern]) => pattern.test(text)).map(
        ([elective]) => elective
      );

const resolveRestrictions = (
  formula: SourceFormula,
  inquiryCount: 1 | 2
): Outcome<SubjectRestriction | undefined> => {
  const restrictions: SubjectRestriction = {};

  const mathText = formula.math.restriction ?? "없음";
  if (!/^없음|제한 없음|지정 없음/.test(mathText)) {
    const electives = parseMathElectives(mathText);
    if (electives.length === 0) {
      return fail(REASON.mathRestriction);
    }
    if (electives.length < MATH_ELECTIVE_PATTERNS.length) {
      restrictions.math = electives;
    }
  }

  const requirement = formula.inquiry.requirement ?? "무관";
  const note = formula.inquiry.restrictionNote ?? "";
  if (requirement === "과탐 필수") {
    restrictions.inquiry = inquiryCount === 2 ? "과탐필수" : "과탐1과목이상";
  } else if (requirement === "기타(제한 칸 참조)") {
    // "사탐·과탐 중 2과목" 처럼 계열 제한이 없는 원문만 받는다.
    if (!FREE_INQUIRY_NOTE_PATTERN.test(note) || /필수/.test(note)) {
      return fail(REASON.inquiryRestriction);
    }
  } else if (requirement !== "무관") {
    return fail(REASON.inquiryRestriction);
  }

  return ok(Object.keys(restrictions).length > 0 ? restrictions : undefined);
};

const FREE_INQUIRY_NOTE_PATTERN = /사탐·과탐 중|사회\/과학|사회·과학/;

/** 과탐 전체에 주는 가산 */
const SCIENCE_BONUS_TARGETS = new Set(["과학탐구(전체)", "과학탐구"]);
/** "과탐Ⅰ·Ⅱ 또는 과탐Ⅱ·Ⅱ 2과목": 과탐 2과목 중 Ⅱ 과목이 하나 이상 (경상국립대) */
const SCIENCE_WITH_ADVANCED_TARGET = /^과탐Ⅰ·Ⅱ\s*또는\s*과탐Ⅱ·Ⅱ\s*2과목$/;
/** "수학이 상위 3개 반영영역에 포함될 때만": 선택 반영으로 뽑힌 영역에만 가산 */
const SELECTED_AREA_CONDITION = /상위\s*\d개\s*반영\s*영역에\s*포함될\s*때만/;
/** "자연계열 지원자 과탐 응시": 엑셀이 자연계열 반영방법(…-자연)에 붙인 조건 */
const NATURAL_TRACK_CONDITION =
  /^자연계열\s*(?:모집단위\s*)?지원자\s*과탐\s*응시$/;
/** 과탐 2과목을 모두 응시해야 주는 가산 */
const SCIENCE_PAIR_BONUS_TARGET =
  /^과학탐구\s*\(?2(과목|개 과목)\)?(\s*응시)?$/;
/** 사탐 전체에 주는 가산 */
const SOCIAL_BONUS_TARGETS = new Set(["사회탐구(전체)", "사회탐구"]);
/** 사탐 2과목을 모두 응시해야 주는 가산 */
const SOCIAL_PAIR_BONUS_TARGET = /^사회탐구\s*\(?2(과목|개 과목)\)?(\s*응시)?$/;
/**
 * 취득 점수 × % 를 영역 점수에 곱하지 않고 총점에 점수로 더하는 가산 (숭실대).
 * 예) "총점에 (수학 표준점수×%)점을 합산", "총점에 (과학탐구 과목 백분위×%)점을 합산(최대 2과목)"
 */
const TOTAL_ADD_CONDITION =
  /^총점에 \((?:수학 표준점수|(?:사회|과학)탐구 과목 (백분위|표준점수))×%\)점을 합산/;
/** "사회탐구 2과목 모두 선택 시(특성화고 … 직업탐구 2과목도 인정)" (서울시립대) */
const TRACK_PAIR_CONDITION = /^(?:사회|과학)탐구 2과목 모두 선택 시/;
/** 과학Ⅰ·과학Ⅱ 를 따로 적은 행. 두 행의 규칙이 같으면 과탐 전체 가산이다 */
const SCIENCE_LEVEL_BONUS_TARGET = /^과학(Ⅰ|Ⅱ)\(물·화·생·지\)$/;
/** "과학탐구Ⅰ+Ⅱ 조합" 3점, "과학탐구Ⅱ+Ⅱ 조합" 5점 (서울대 과탐 조정점수) */
const SCIENCE_ADVANCED_TARGET = /^과학탐구(Ⅰ|Ⅱ)\+Ⅱ 조합$/;
const SCIENCE_ADVANCED_CONDITION = /^과학탐구 (?:Ⅰ|Ⅱ)\+Ⅱ 조합 응시$/;

const isSupportedBonusCondition = (condition: string): boolean => {
  if (condition.startsWith("없음")) {
    return true;
  }
  return (
    /응시|선택|반영 시/.test(condition) &&
    !/특성화|상위|자연계|합산|1과목/.test(condition)
  );
};

/** 일반전형과 무관한 제외 조건. 특성화고 특별전형만 빼는 문구다 */
const VOCATIONAL_ONLY_EXCLUSION =
  /특성화고(?:교졸업자)?(?:\s*특별)?(?:\s*전형)?\s*제외/;
/** "자연계열 지원자 과탐 응시"처럼 자연계 모집단위 응시자에게만 붙는 조건 */
const SCIENCE_TRACK_APPLICANT =
  /^자연계열?\s*지원자(?:가|의|중)?\s*(?:과탐|과학탐구|미적분 또는 기하)\s*응시(?:자|\s*시)?$/;
/** "미래산업약학전공 제외"처럼 특정 모집단위만 빼는 조건 */
const UNIT_EXCLUSION = /^(\S+?(?:전공|학과|학부))\s*제외$/;
/**
 * "대상 과목 응시 시 적용 — 2027 요강 … 주3: 공학계열·컴퓨터공학과만(경영학과는 대상 아님)"
 * 처럼 가산을 받는 모집단위를 이름으로 나열한 조건 (성균관대)
 */
const UNIT_INCLUSION =
  /^대상 과목 응시 시 적용 — .*?주\d+:\s*([^()]+?)(?:만)?(?:\(.*\))?$/;

/** 나열된 이름 중 하나가 모집단위명에 들어 있는가. "바이오신약·규제과학과"처럼 이름에 ·가 있어도 조각 하나로 맞는다 */
const isListedUnit = (list: string, department: string): boolean =>
  list
    .split("·")
    .map((name) => name.trim())
    .some((name) => name.length > 1 && department.includes(name));

type BonusConditionResult = "apply" | "skip" | "unsupported";

/**
 * 가산 조건이 이 모집단위에 붙는지. 원천 데이터는 그대로 두고 조건 문구를
 * 읽기만 한다. 뜻이 분명한 조건만 받아들이고, 나머지는 지원하지 않는다
 * (틀린 환산식보다 빠진 모집단위가 낫다).
 *
 * 이 조건들을 받지 않으면 같은 학과의 (자연) 모집단위만 빠지고 (인문)만
 * 남아, 자연계 학생에게 (인문) 모집단위가 추천됐다(경희대 한의예과 등).
 */
const resolveBonusCondition = (
  condition: string,
  unit: { track?: string; department?: string }
): BonusConditionResult => {
  const included = condition.match(UNIT_INCLUSION)?.[1];
  if (included) {
    if (!unit.department) return "unsupported";
    return isListedUnit(included, unit.department) ? "apply" : "skip";
  }
  if (
    SCIENCE_ADVANCED_CONDITION.test(condition) ||
    isSupportedBonusCondition(condition) ||
    TOTAL_ADD_CONDITION.test(condition) ||
    TRACK_PAIR_CONDITION.test(condition)
  ) {
    return "apply";
  }
  if (/상위|합산|1과목|2과목/.test(condition)) {
    return "unsupported";
  }
  if (VOCATIONAL_ONLY_EXCLUSION.test(condition)) {
    return "apply";
  }
  if (SCIENCE_TRACK_APPLICANT.test(condition)) {
    if (!unit.track) return "unsupported";
    return unit.track === "자연" || unit.track === "의약" ? "apply" : "skip";
  }
  const excluded = condition.match(UNIT_EXCLUSION)?.[1];
  if (excluded) {
    if (!unit.department) return "unsupported";
    return unit.department.includes(excluded) ? "skip" : "apply";
  }
  return "unsupported";
};

/** 원천 데이터에 같은 가산 행이 두 번 들어 있으면 한 번만 읽는다 */
const bonusRowKey = (row: SourceBonus): string =>
  JSON.stringify([
    row.area,
    row.targetSubjects,
    row.value,
    row.unit,
    row.scope,
    row.appliesTo,
    row.condition,
  ]);

/** 그 계열 2과목을 모두 응시해야 주는 가산인지. "최대 2과목"은 상한이라 조건이 아니다 */
const requiresTwoOfTrack = (row: SourceBonus): boolean =>
  SCIENCE_PAIR_BONUS_TARGET.test(row.targetSubjects ?? "") ||
  SOCIAL_PAIR_BONUS_TARGET.test(row.targetSubjects ?? "") ||
  /(?<!최대 )2과목|2개 과목/.test(row.condition ?? "");

/**
 * 가산점 변환. 엔진은 percent 를 영역 환산점수에 곱하고 point 를 총점에
 * 더한다. 대학이 "취득 점수에 +n점" 으로 정했으면 총점 기여분으로 바꾼다.
 */
const resolveBonus = (
  formula: SourceFormula,
  base: Pick<
    ConversionFormula,
    "ratios" | "totalScore" | "baseMax" | "inquiryCount"
  >,
  /** 상위 영역 선택 대상. 비율이 학생마다 달라 지표당 점수가 고정되지 않는다 */
  selectedAreas: ScoreArea[] = [],
  /** 가산 조건이 모집단위에 붙는지 판단할 때 쓴다 */
  unit: { track?: string; department?: string } = {}
): Outcome<BonusPolicy | undefined> => {
  const seen = new Set<string>();
  const candidates = (bonusesByFormula.get(formula.id) ?? []).filter((row) => {
    // 직업탐구는 엔진 입력에 없는 과목이라 가산이 적용될 학생이 없다.
    if ((row.targetSubjects ?? "").includes("직업")) return false;
    const key = bonusRowKey(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const rows: SourceBonus[] = [];
  for (const row of candidates) {
    const condition = row.condition ?? "없음";
    const rowArea = row.area === "수학" ? "math" : "inquiry";
    if (SELECTED_AREA_CONDITION.test(condition)) {
      // 영역 환산점수 비율 가산은 뽑히지 않은 영역(비율 0)에서 0 이라 조건과 같다.
      if (!selectedAreas.includes(rowArea) || row.unit !== "%") {
        return fail(REASON.bonus);
      }
      rows.push(row);
      continue;
    }
    if (NATURAL_TRACK_CONDITION.test(condition)) {
      if (!/자연/.test(formula.id)) {
        return fail(REASON.bonus);
      }
      rows.push(row);
      continue;
    }
    const applies = resolveBonusCondition(condition, unit);
    if (applies === "unsupported") {
      return fail(REASON.bonus);
    }
    if (applies === "apply") {
      rows.push(row);
    }
  }
  if (rows.length === 0) {
    return ok(undefined);
  }

  const bonus: BonusPolicy = {};
  const levelRules = new Set<string>();
  const advanced: { oneTwo?: number; twoTwo?: number } = {};
  for (const row of rows) {
    const value = toNumber(row.value);
    const { unit } = row;
    if (value === null || (unit !== "%" && unit !== "점")) {
      return fail(REASON.bonus);
    }
    const advancedLevel = (row.targetSubjects ?? "").match(
      SCIENCE_ADVANCED_TARGET
    )?.[1];
    if (advancedLevel) {
      const key = advancedLevel === "Ⅰ" ? "oneTwo" : "twoTwo";
      if (unit !== "점" || advanced[key] !== undefined) {
        return fail(REASON.bonus);
      }
      advanced[key] = value;
      continue;
    }
    const onRawScore = (row.appliesTo ?? "").startsWith("취득");
    const totalAdd = TOTAL_ADD_CONDITION.test(row.condition ?? "");
    if (totalAdd && unit !== "%") {
      return fail(REASON.bonus);
    }
    const rawBasis =
      row.appliesTo === "취득 백분위"
        ? ("percentile" as const)
        : row.appliesTo === "취득 표준점수"
          ? ("standard" as const)
          : null;
    if (totalAdd && rawBasis === null) {
      return fail(REASON.bonus);
    }
    const area = row.area === "수학" ? "math" : "inquiry";
    // 취득 점수 X% 가산은 영역 점수 X% 가산과 같다(영역 점수가 지표에 비례).
    // 점수(점) 가산은 뽑힌 순위의 비율에 따라 1점의 값이 달라 옮길 수 없다.
    if (onRawScore && unit !== "%" && selectedAreas.includes(area)) {
      return fail(REASON.bonus);
    }

    if (row.area === "수학") {
      const electives = parseMathElectives(row.targetSubjects ?? "");
      if (electives.length === 0) {
        return fail(REASON.bonus);
      }
      const points = onRawScore
        ? value *
          pointValue(base.ratios.math, base.totalScore, base.baseMax.math)
        : value;
      const rule: BonusRule = totalAdd
        ? { type: "rawPercent", value, basis: rawBasis ?? "standard" }
        : unit === "%"
          ? { type: "percent", value }
          : { type: "point", value: round3(points) };
      bonus.mathElective = bonus.mathElective ?? {};
      for (const elective of electives) {
        if (bonus.mathElective[elective]) {
          return fail(REASON.bonus);
        }
        bonus.mathElective[elective] = rule;
      }
      continue;
    }

    const target = row.targetSubjects ?? "";
    const isLevelRow = SCIENCE_LEVEL_BONUS_TARGET.test(target);
    const withAdvanced = SCIENCE_WITH_ADVANCED_TARGET.test(target);
    const isScienceRow =
      SCIENCE_BONUS_TARGETS.has(target) ||
      SCIENCE_PAIR_BONUS_TARGET.test(target) ||
      withAdvanced ||
      isLevelRow;
    const isSocialRow =
      SOCIAL_BONUS_TARGETS.has(target) || SOCIAL_PAIR_BONUS_TARGET.test(target);
    if (row.area !== "탐구" || (!isScienceRow && !isSocialRow)) {
      return fail(REASON.bonus);
    }

    const appliesTo = row.scope === "응시 과목마다" ? "each" : "total";
    // 과목 하나의 지표 +1 은 영역 평균을 1/반영과목수 만큼 올린다.
    const perSubject =
      pointValue(base.ratios.inquiry, base.totalScore, base.baseMax.inquiry) /
      base.inquiryCount;
    const points = onRawScore ? value * perSubject : value;
    const rule: InquiryBonusRule = totalAdd
      ? {
          type: "rawPercent",
          value,
          basis: rawBasis ?? "standard",
          appliesTo: "each",
        }
      : unit === "%"
        ? { type: "percent", value, appliesTo }
        : { type: "point", value: round3(points), appliesTo };
    const scienceRule: InquiryBonusRule = {
      ...rule,
      ...(requiresTwoOfTrack(row) || withAdvanced
        ? { minCount: 2 as const }
        : {}),
      ...(withAdvanced ? { minAdvanced: 1 as const } : {}),
    };

    if (isSocialRow) {
      if (bonus.socialInquiry) {
        return fail(REASON.bonus);
      }
      bonus.socialInquiry = scienceRule;
      continue;
    }

    if (isLevelRow) {
      if (bonus.scienceInquiry && levelRules.size === 0) {
        return fail(REASON.bonus);
      }
      const level = target.match(SCIENCE_LEVEL_BONUS_TARGET)?.[1];
      levelRules.add(JSON.stringify({ ...scienceRule, value: 0 }));
      if (levelRules.size > 1) {
        return fail(REASON.bonus);
      }
      // 과학Ⅰ·과학Ⅱ 비율이 다르면(과목마다 비율 가산일 때만) Ⅱ 과목 비율을 따로 둔다.
      const previous = bonus.scienceInquiry;
      if (previous) {
        const [one, two] =
          level === "Ⅰ"
            ? [scienceRule.value, previous.value]
            : [previous.value, scienceRule.value];
        if (one !== two) {
          if (
            scienceRule.type !== "percent" ||
            scienceRule.appliesTo !== "each"
          ) {
            return fail(REASON.bonus);
          }
          bonus.scienceInquiry = {
            ...scienceRule,
            value: one,
            advancedValue: two,
          };
        }
        continue;
      }
    } else if (bonus.scienceInquiry) {
      return fail(REASON.bonus);
    }
    bonus.scienceInquiry = scienceRule;
  }

  // 과학Ⅰ·Ⅱ 를 나눠 적었으면 두 행이 모두 있어야 과탐 전체 가산이다.
  const levelTargets = rows.filter((row) =>
    SCIENCE_LEVEL_BONUS_TARGET.test(row.targetSubjects ?? "")
  );
  if (levelTargets.length === 1) {
    return fail(REASON.bonus);
  }
  // Ⅰ+Ⅱ·Ⅱ+Ⅱ 두 행이 모두 있어야 조정점수 규칙이다.
  if (advanced.oneTwo !== undefined || advanced.twoTwo !== undefined) {
    if (advanced.oneTwo === undefined || advanced.twoTwo === undefined) {
      return fail(REASON.bonus);
    }
    bonus.scienceAdvanced = {
      oneTwo: advanced.oneTwo,
      twoTwo: advanced.twoTwo,
    };
  }

  return ok(Object.keys(bonus).length > 0 ? bonus : undefined);
};

/**
 * 배율 적용 전 가감은 백분위 체계(Σ비율×백분위 → ×영역 배점/100)에서만
 * 환산 가능하다. areaBase 는 국·수·탐(·영) 배점의 합계 기준점이다.
 */
const preMultiplierScale = (
  formula: SourceFormula,
  family: DenominatorFamily,
  areaBase: number
): number | null =>
  FORMULA_OVERRIDES[formula.universityCode]?.preScale ??
  (family === "percentile" ? areaBase / 100 : null);

/** 영어 등급표 최댓값 (배율 적용 후 점수) */
const englishTableMax = (formula: SourceFormula, scale = 1): number | null => {
  const table = toGradeTable(
    englishTableById.get(formula.english.tableId ?? "")
  );
  if (!table) {
    return null;
  }
  return (
    Math.max(...Object.values(table).map((value) => Math.abs(value))) * scale
  );
};

const resolveEnglish = (
  formula: SourceFormula,
  family: DenominatorFamily,
  totalScore: number,
  englishRatio: number,
  areaBase: number
): Outcome<EnglishPolicy> => {
  const source = englishTableById.get(formula.english.tableId ?? "");
  const { mode } = formula.english;

  if (mode === "비율포함") {
    const table = toGradeTable(source);
    if (!table) {
      return fail(REASON.englishTable);
    }
    // 엔진은 표 최댓값으로 자기정규화한다. 대학 분모가 그 최댓값과
    // 같아야(100·200·배점 그대로) 같은 점수가 나온다.
    const max = Math.max(...Object.values(table));
    // 영어도 "영어 변환표준점수×비율"로 국·수와 같은 ÷200 척도면 표 값 ÷ 200 × 비율 × 만점을
    // 그대로 더한다. 엔진의 표 최댓값 정규화로는 이 분모를 낼 수 없다 (성균관대 최대 135.5).
    if (
      family === "fixed200" &&
      /영어 변환표준점수\s*×/.test(formula.formulaText ?? "")
    ) {
      const points = (englishRatio / 100) * totalScore;
      const added = toGradeTable(source, (value) => (value / 200) * points);
      return added
        ? ok({ type: "add", scoreByGrade: added })
        : fail(REASON.englishTable);
    }
    const allowed =
      family === "percentile"
        ? [100, (englishRatio / 100) * totalScore]
        : [100, 200, (englishRatio / 100) * totalScore];
    // 원문이 영어 분모를 표 최댓값으로 밝히면 그대로 맞는다 (서울과기대 "가상표준점수/135")
    const statedDenominator = new RegExp(`영어[^,]*\\/\\s*${max}(?!\\d)`).test(
      formula.formulaText ?? ""
    );
    // 백분위형은 국·수·탐이 100점 만점이라 1등급이 100 미만인 표(가천대 98점)도 100점 만점이다.
    if (family === "percentile" && max < 100 && max >= 90) {
      return ok({ type: "ratioIncluded", scoreByGrade: table, maxScore: 100 });
    }
    if (
      !statedDenominator &&
      !allowed.some((value) => nearlyEqual(max, value))
    ) {
      return fail(REASON.englishScale);
    }
    return ok({ type: "ratioIncluded", scoreByGrade: table });
  }

  // 영어를 반영하지 않는 환산식(세명대)은 0점 가산과 같다.
  if (mode === "미반영") {
    return ok({ type: "add", scoreByGrade: ZERO_TABLE });
  }
  if (mode !== "가산" && mode !== "감산") {
    return fail(REASON.englishMode);
  }

  let scale = 1;
  if (formula.english.applyPosition === "배율 적용 전 가감") {
    const preScale = preMultiplierScale(formula, family, areaBase);
    if (preScale === null) {
      return fail(REASON.englishMode);
    }
    scale = preScale;
  }

  if (mode === "가산") {
    const table = toGradeTable(source, (value) => value * scale);
    return table
      ? ok({ type: "add", scoreByGrade: table })
      : fail(REASON.englishTable);
  }
  // 감산표는 음수로 기재되어 있다.
  const table = toGradeTable(source, (value) => Math.abs(value) * scale);
  return table
    ? ok({ type: "subtract", penaltyByGrade: table })
    : fail(REASON.englishTable);
};

const resolveHistory = (
  formula: SourceFormula,
  family: DenominatorFamily,
  areaBase: number
): Outcome<HistoryPolicy> => {
  const { mode, applyPosition } = formula.history;
  if (mode === "응시만 필수" || mode === "미반영") {
    return ok({ type: "add", scoreByGrade: ZERO_TABLE });
  }
  // 한국사를 반영비율에 넣는 환산식(울산대 "한국사×0.01"): 100점 만점 등급 점수 ×
  // 반영비율 × 만점 이라 등급별 고정 가산과 같다.
  const historyRatio = toNumber(formula.history.ratio);
  if (mode === "비율포함" && historyRatio !== null) {
    const included = historyTableById.get(formula.history.tableId ?? "");
    const total = toNumber(formula.totalScore);
    const max = Math.max(
      ...Object.values(included?.scoreByGrade ?? {}).map(Number)
    );
    if (total === null || max !== 100) {
      return fail(REASON.historyMode);
    }
    const table = toGradeTable(
      included,
      (value) => (value / 100) * (historyRatio / 100) * total
    );
    return table
      ? ok({ type: "add", scoreByGrade: table })
      : fail(REASON.historyMode);
  }
  if (mode !== "가산" && mode !== "감산") {
    return fail(REASON.historyMode);
  }

  let scale = 1;
  if (applyPosition === "배율 적용 전 가감") {
    const preScale = preMultiplierScale(formula, family, areaBase);
    if (preScale === null) {
      return fail(REASON.historyMode);
    }
    scale = preScale;
  } else if (applyPosition !== "배율 적용 후 가감") {
    return fail(REASON.historyMode);
  }

  const source = historyTableById.get(formula.history.tableId ?? "");
  if (mode === "가산") {
    const table = toGradeTable(source, (value) => value * scale);
    return table
      ? ok({ type: "add", scoreByGrade: table })
      : fail(REASON.historyMode);
  }
  const table = toGradeTable(source, (value) => Math.abs(value) * scale);
  return table
    ? ok({ type: "subtract", penaltyByGrade: table })
    : fail(REASON.historyMode);
};

// ─── 배점 체계 ───
//
// 엔진 환산식은 영역마다 (지표 / baseMax) × (ratio / 100) × totalScore 다.
// 대학 산출식이 영역 지표 1점당 c 점을 주는 선형식이면, ratio·baseMax 를
// 골라 c 를 정확히 재현할 수 있다. 배점 체계는 두 가지다.
//
// - 비율형: 반영비율(%) 합이 100(영어 가산형이면 100 − 영어 배점)이고
//   정규화 분모(백분위 100·÷200·전국 최고점)가 정해진 대학
// - 가중치형: "국 표준×1.5 + 수 표준 + …" 처럼 원점수 가중합에 배율을
//   곱하는 대학. 배율은 산출식 원문에서 읽는다(explicitScaleOf).

type AreaWeights = Record<"korean" | "math" | "english" | "inquiry", number>;

interface FormulaOverride {
  /** 원본에 수능 환산 만점이 비어 있을 때의 값 */
  totalScore?: number;
  /** 산출식 원문으로 판정이 안 되는 정규화 분모 체계 */
  family?: DenominatorFamily;
  /** 가중치형 배율 (원점수 가중합 × scale) */
  scale?: number;
  /** 배율 적용 전 가감의 배율. 배율 전 합계가 100점 기준이 아닌 대학 */
  preScale?: number;
}

/**
 * 산출식 원문만으로는 해석되지 않아 대학 공식 계산예시로 확정한 값.
 * 대학코드 단위로 적용한다. 항목을 늘릴 때는 근거를 함께 적는다.
 */
// 엑셀 산출식 원문을 그대로 옮기는 보정만 둔다(사용자 결정 2026-12-13: 엑셀에 없는
// 계산 방법 금지). 성균관대 ÷200 은 엑셀 산출식·계산예시 어디에도 없어 넣지 않는다.
const FORMULA_OVERRIDES: Record<string, FormulaOverride> = {
  // 경희대: 엑셀 산출식 [Y÷2×(수능반영총점÷100)], Y = Σ 표준점수×비율.
  // 엑셀 "대학 공식 계산예시" 칸 "국128·수136·탐 변표 65.45+63.03 → 390.504"(인문)가
  // 수능반영총점 = 600 으로 정해 준다. 즉 표준점수 ÷ 200 × 비율 × 600 이다.
  KHU: { totalScore: 600, family: "fixed200" },
  // 서울대: 국어 + 수학×1.2 + 탐구 과목별 합×0.8 − 감점. 배율 없음.
  // 수능 환산 만점이 공시되지 않아 추정 최고점으로 만점을 산출한다.
  SNU: { scale: 1 },
  // 서강대: 국·수 표준점수 중 높은 영역×1.3 + 낮은 영역×1.1 + 탐구 변표
  // 2과목 합×0.6 + 영어·한국사 가산. 배율 없음, 만점 미공시.
  // 공식 예시 "국128·수135·탐 64.3+67.4·영2(99.5)·한3(10) → 504.82" 재현.
  SGU: { scale: 1 },
  // 홍익대: Σ(영역별 반영비율 × 표준점수) + 한국사 가산, 만점 150. 배율 없음.
  // 2026 입결 환산점수(자율전공 자연 70% 133.1)가 이 척도와 같다.
  HIU: { scale: 1 },
  HIUS: { scale: 1 },
  // 경일대: 영역점수 = 백분위 × 비율 × 4 (400점 기준) 합 + 한국사 → × 0.9.
  // 배율 전 합계가 400점 기준이라 한국사 가산 배율은 3.6 이 아니라 0.9.
  // 공식 예시 "간호 297.00 × 0.9 = 267.30", "인문 309.97 × 0.9 = 278.97".
  KIU: { preScale: 0.9 },
};

/**
 * 표준점수를 그대로 더하는 산출식의 배율 ("국어 + 수학 + 영어 환산표준점수 + 탐구 2과목 합",
 * "[국어 + 수학 + 탐구 × 2 + 영어] × 1.25", "[…] × 10/8").
 * 가장 작은 반영비율 영역의 계수가 1 이고, 원문 맨 뒤 배율을 곱한다.
 * 정규화(÷·최고점·백분위) 서술이 있으면 이 형태가 아니라 null.
 */
const plainSumScaleOf = (
  text: string,
  weights: AreaWeights,
  metrics: Metrics
): number | null => {
  // 맨 뒤 배율과 그 설명, 만점 표기("(최고 800점 기준)"), 제2외국어/한문 대체 안내는 정규화 서술이 아니다.
  const body = text
    .replace(
      /\]\s*×\s*[\d.]+(?:\s*\/\s*\d+)?(?:\s*×\s*100%)?(?:\s*\([^)]*\))?/,
      "]"
    )
    .replace(/\(최고\s*[\d,]+점\s*기준\)/, "")
    .replace(/\(제2외국어\/한문[^)]*\)/, "");
  if (
    (body.match(/\+/g) ?? []).length < 3 ||
    /÷|\/|최고|백분위|비율|평균|Σ|소계|상위\s*\d개\s*영역/.test(body) ||
    (["korean", "math", "inquiry"] as const).some(
      (area) => weights[area] > 0 && metrics[area] === "percentile"
    )
  ) {
    return null;
  }
  const positive = Object.values(weights).filter((value) => value > 0);
  if (positive.length < 3) {
    return null;
  }
  const minWeight = Math.min(...positive);
  // 비율이 다른 영역은 원문에 그 배수("× 2")가 적혀 있어야 한다.
  const multiples = [...new Set(positive.map((value) => value / minWeight))];
  if (
    multiples.some(
      (multiple) =>
        multiple !== 1 && !new RegExp(`×\\s*${multiple}(?![\\d.])`).test(body)
    )
  ) {
    return null;
  }
  const outer = text.match(/\]\s*×\s*([\d.]+)(?:\s*\/\s*(\d+))?/);
  const outerScale = outer
    ? Number(outer[1]) / (outer[2] ? Number(outer[2]) : 1)
    : 1;
  return (100 / minWeight) * outerScale;
};

/** 가중치형 배율: "× 1,000/800", "총점(800) × 반영점수/800", "합계 560점 … ×1,000" */
const explicitScaleOf = (text: string): number | null => {
  const ratio = text.match(/×\s*([\d,]+)\s*\/\s*([\d,]+)/);
  if (ratio && /표준\s*×\s*1\.\d|국 표준 \+|국 표준×/.test(text)) {
    return (
      Number(ratio[1].replace(",", "")) / Number(ratio[2].replace(",", ""))
    );
  }
  const yonsei = text.match(/총점\((\d+)\)\s*×\s*반영점수\/(\d+)/);
  if (yonsei && yonsei[1] === yonsei[2]) {
    return Number.NaN; // 반영점수(= 만점) ÷ 총점. 만점을 알아야 하므로 호출부에서 계산
  }
  const korea = text.match(/합계\s*(\d+)점/);
  if (korea && /×\s*1,?000/.test(text)) {
    return 1000 / Number(korea[1]);
  }
  return null;
};

interface Scaling {
  totalScore: number;
  ratios: AreaWeights;
  baseMax: ConversionFormula["baseMax"];
  family: DenominatorFamily;
  confidence: ConvertedFormula["confidence"];
  /** 배율 적용 전 가감의 기준 배점 (비율형 = 영역 배점 합) */
  areaBase: number;
  /** 가중치형은 영어를 원점수 가산으로 바꿔 넣는다 */
  englishPolicy?: EnglishPolicy;
  /** 영역 비중(ratios)을 원문에 없는 최고점 추정치로 역산했다 */
  sharesEstimated?: boolean;
}

type Metrics = ConversionFormula["metric"];

/** 영역 지표의 자연 최댓값. 가중치형 배점 비중 계산에 쓴다 */
const naturalMax = (
  metric: ScoreMetric,
  area: "korean" | "math" | "inquiry",
  tableMax: number | null
): number => {
  if (metric === "percentile") {
    return 100;
  }
  if (metric === "convertedStandard" && tableMax !== null) {
    return tableMax;
  }
  return standardMaxOf(area);
};

const resolvePercentScaling = (
  formula: SourceFormula,
  metrics: Metrics,
  weights: AreaWeights,
  tableMax: number | null,
  override: FormulaOverride | undefined,
  /** 탐구 표준점수를 과목별 확정 최고점으로 나누면 그 최댓값 (baseMax.inquiry) */
  inquirySubjectMax: number | null = null
): Outcome<Scaling> => {
  const totalScore =
    toNumber(formula.totalScore) ?? override?.totalScore ?? null;
  if (totalScore === null || totalScore <= 0) {
    return fail(REASON.totalScore);
  }
  const family = override?.family ?? detectFamily(formula, metrics, totalScore);
  if (!family) {
    return fail(REASON.denominator);
  }

  const areaSum =
    weights.korean + weights.math + weights.english + weights.inquiry;
  let ratios = weights;
  let areaBase = totalScore;
  // 한국사가 반영비율에 들어가면 네 영역 합은 그만큼 100 에서 모자란다(resolveHistory)
  const historyShare =
    formula.history.mode === "비율포함"
      ? (toNumber(formula.history.ratio) ?? 0)
      : 0;
  if (!nearlyEqual(areaSum + historyShare, 100)) {
    // 영어 가산형: 국·수·탐 배점 = (만점 − 영어 최대) 이고 비율은 그 안의
    // 비중이다. 예) 한양대 910 − 100 = 810 = 900 × 90%.
    const englishMax =
      formula.english.mode === "가산" &&
      formula.english.applyPosition === "배율 적용 후 가감"
        ? englishTableMax(formula)
        : null;
    if (englishMax === null || englishMax >= totalScore) {
      return fail(REASON.ratioSum);
    }
    areaBase = ((totalScore - englishMax) * 100) / areaSum;
    const factor = areaBase / totalScore;
    ratios = {
      korean: round3(weights.korean * factor),
      math: round3(weights.math * factor),
      english: round3((englishMax / totalScore) * 100),
      inquiry: round3(weights.inquiry * factor),
    };
  }

  const baseMax = {
    korean: resolveBaseMax(metrics.korean, family, "korean", null),
    math: resolveBaseMax(metrics.math, family, "math", null),
    inquiry:
      inquirySubjectMax ??
      resolveBaseMax(metrics.inquiry, family, "inquiry", tableMax),
  };
  const usesEstimate =
    family === "highest" &&
    (["korean", "math", "inquiry"] as const).some(
      (area) =>
        !(area === "inquiry" && inquirySubjectMax !== null) &&
        usesEstimatedStandardMax(metrics[area], area)
    );

  return ok({
    totalScore,
    ratios,
    baseMax,
    family,
    confidence: usesEstimate ? "estimated" : "exact",
    areaBase,
  });
};

const resolveWeightedScaling = (
  formula: SourceFormula,
  metrics: Metrics,
  weights: AreaWeights,
  combine: SourceFormula["inquiry"]["combine"],
  tableMax: number | null,
  override: FormulaOverride | undefined
): Outcome<Scaling> => {
  const nominalTotal =
    toNumber(formula.totalScore) ?? override?.totalScore ?? null;
  let scale = override?.scale ?? explicitScaleOf(formula.formulaText ?? "");
  if (scale !== null && Number.isNaN(scale)) {
    const areaTotal = Number(
      (formula.formulaText ?? "").match(/총점\((\d+)\)/)?.[1] ?? Number.NaN
    );
    scale = nominalTotal !== null ? nominalTotal / areaTotal : null;
  }
  if (scale === null || !Number.isFinite(scale) || scale <= 0) {
    return fail(REASON.denominator);
  }
  if (formula.english.applyPosition === "배율 적용 전 가감") {
    return fail(REASON.englishMode);
  }

  // 영역 지표 1점당 환산점수. 탐구 "2과목 합" 은 엔진의 평균 기준으로 2배.
  const inquiryFactor = combine === "합" ? 2 : 1;
  const coefficient = {
    korean: (weights.korean / 100) * scale,
    math: (weights.math / 100) * scale,
    inquiry: (weights.inquiry / 100) * scale * inquiryFactor,
  };
  const maxima = {
    korean: naturalMax(metrics.korean, "korean", null),
    math: naturalMax(metrics.math, "math", null),
    inquiry: naturalMax(metrics.inquiry, "inquiry", tableMax),
  };
  // 원문(35 시트)에 확정 최고점이 없는 표준점수(또는 표가 없는 변환표준점수)는
  // 추정치를 쓴다. 환산점수는 지표 × 계수라 이 값과 무관하게 정확하지만,
  // 영역 비중(%)·만점은 추정치에 따라 달라지므로 그렇게 표시한다.
  const usesEstimatedMax = (
    metric: ScoreMetric,
    area: "korean" | "math" | "inquiry",
    table: number | null
  ) =>
    usesEstimatedStandardMax(metric, area) ||
    (metric === "convertedStandard" && table === null);
  const sharesEstimated =
    (weights.korean > 0 && usesEstimatedMax(metrics.korean, "korean", null)) ||
    (weights.math > 0 && usesEstimatedMax(metrics.math, "math", null)) ||
    (weights.inquiry > 0 &&
      usesEstimatedMax(metrics.inquiry, "inquiry", tableMax));

  // 영어는 원점수 표에 같은 가중치·배율을 곱해 가산으로 넣는다.
  let englishPolicy: EnglishPolicy | undefined;
  let englishMax = 0;
  if (formula.english.mode === "비율포함") {
    const englishScale = (weights.english / 100) * scale;
    const table = toGradeTable(
      englishTableById.get(formula.english.tableId ?? ""),
      (value) => value * englishScale
    );
    if (!table) {
      return fail(REASON.englishTable);
    }
    englishPolicy = { type: "add", scoreByGrade: table };
    englishMax = Math.max(...Object.values(table));
  } else if (formula.english.mode === "가산") {
    // 배율 적용 후 가산(위에서 확인)은 등급표 점수를 그대로 더한다 (서강대).
    const table = toGradeTable(
      englishTableById.get(formula.english.tableId ?? "")
    );
    if (!table) {
      return fail(REASON.englishTable);
    }
    englishPolicy = { type: "add", scoreByGrade: table };
    englishMax = Math.max(...Object.values(table));
  } else if (formula.english.mode !== "감산") {
    return fail(REASON.englishMode);
  }

  const areaPoints = {
    korean: coefficient.korean * maxima.korean,
    math: coefficient.math * maxima.math,
    inquiry: coefficient.inquiry * maxima.inquiry,
  };
  const pointSum =
    areaPoints.korean + areaPoints.math + areaPoints.inquiry + englishMax;
  if (pointSum <= 0) {
    return fail(REASON.denominator);
  }
  const totalScore = nominalTotal ?? Math.round(pointSum);

  const ratios: AreaWeights = {
    korean: round3((areaPoints.korean / pointSum) * 100),
    math: round3((areaPoints.math / pointSum) * 100),
    english: round3((englishMax / pointSum) * 100),
    inquiry: round3((areaPoints.inquiry / pointSum) * 100),
  };
  // (지표 / baseMax) × ratio% × 만점 = 지표 × coefficient 가 되도록 맞춘다.
  const baseMaxOf = (area: "korean" | "math" | "inquiry"): number =>
    coefficient[area] > 0
      ? ((ratios[area] / 100) * totalScore) / coefficient[area]
      : maxima[area];

  return ok({
    totalScore,
    ratios,
    baseMax: {
      korean: baseMaxOf("korean"),
      math: baseMaxOf("math"),
      inquiry: baseMaxOf("inquiry"),
    },
    family: "weighted",
    // 만점이 원문에 없어도 모든 영역 최댓값이 원문 값이면 만점을 그대로 셀 수 있다
    confidence:
      nominalTotal === null && sharesEstimated ? "estimated" : "exact",
    areaBase: totalScore,
    englishPolicy,
    ...(sharesEstimated ? { sharesEstimated: true } : {}),
  });
};

// ─── 상위 영역 선택 ───
//
// "국·수·영·탐 중 상위 N개 영역에 순위별 비율" 을 AreaSelectionRule 로
// 옮긴다. 원본 selection 칸(targets·count·rankRatios·rankBasis)을 쓰고,
// 엔진이 정확히 재현하지 못하는 변형은 규칙 원문으로 걸러 제외한다.

const SELECTION_AREA_RULES = new Set([
  "상위 영역 선택",
  "국·수 순위별 가중",
  "혼합",
]);

/** 두 묶음을 따로 줄 세우는 원문 (가천대 "국어·수학 중 … 40%·30% + 영어·탐구 중 … 20%·10%") */
const TWO_GROUP_PATTERN = /\s*\(두 묶음 각각 순위\)$/;

/** 앞 묶음에서 뽑히지 않은 대상을 다시 후보로 삼는 원문 ("나머지", "1순위 제외", "미반영 영역") */
const REMAINDER_PATTERN = /나머지|미반영|1순위\s*제외/;

/** 가산점을 더한 값으로 순위를 매기는 원문 */
const RANK_WITH_BONUS_PATTERN = /가산점\s*(?:포함|부여\s*후|반영)/;

type SelectionGroup = { areas: SelectionItem[]; rankRatios: number[] };

const SELECTION_ITEM_NAME: Record<SelectionItem, string> = {
  korean: "국어",
  math: "수학",
  english: "영어",
  inquiry: "탐구",
  inquiry2nd: "탐구2",
  history: "한국사",
};

const isScoreArea = (item: SelectionItem): item is ScoreArea =>
  item !== "history" && item !== "inquiry2nd";

/**
 * 선택 대상 원문 → 대상 목록.
 * 탐구1·탐구2 를 따로 적으면 과목 단위 경쟁(inquiry, inquiry2nd)이다.
 * 제2외국어/한문은 엔진 입력에 없는 과목이라 후보가 될 학생이 없다.
 */
const parseSelectionTargets = (text: string): SelectionItem[] => {
  const items: SelectionItem[] = [];
  if (text.includes("국어")) items.push("korean");
  if (text.includes("수학")) items.push("math");
  if (text.includes("영어")) items.push("english");
  if (/탐구/.test(text)) items.push("inquiry");
  if (/탐구\s*2(?!\s*과목)/.test(text)) items.push("inquiry2nd");
  if (text.includes("한국사")) items.push("history");
  return items;
};

/** "1순위 70%:", "필수영역:" 같은 머리말. 비율이 있으면 그 묶음의 비율이다 */
const GROUP_LABEL_PATTERN =
  /^\s*(?:\d순위\s*(\d+(?:\.\d+)?)%|[^:·]{1,8}영역)\s*:\s*/;

/** 묶음 원문의 순위별 비율. 선택 수(count)를 알면 "각 X%"·"평균 X%" 를 펼친다 */
const parseGroupRatios = (text: string, count: number | null): number[] => {
  const list = text.match(
    /(\d+(?:\.\d+)?(?:\s*[/·,]\s*\d+(?:\.\d+)?)+)\s*%?\)?/
  );
  if (list && /%|\(/.test(text)) {
    const values = list[1].split(/[/·,]/).map((value) => Number(value.trim()));
    if (
      values.length >= 2 &&
      values.every((value) => value > 0 && value <= 100)
    ) {
      return values;
    }
  }
  const each = text.match(/각\s*(?:\d+점\s*=\s*)?(\d+(?:\.\d+)?)%/);
  if (each && count) return Array(count).fill(Number(each[1]));
  const average = text.match(/평균\s*(\d+(?:\.\d+)?)%/);
  if (average && count) return Array(count).fill(Number(average[1]) / count);
  return [...text.matchAll(/(?:=\s*)?(\d+(?:\.\d+)?)%/g)].map((match) =>
    Number(match[1])
  );
};

/**
 * 선택 반영 원문 → 묶음 목록. 대상 앞에 " 중 " 이 있는 조각이 묶음이다.
 * "+"·"/" 로 나뉜 조각 중 " 중 " 이 없는 것은 고정 영역("영어 20%")이거나
 * 바로 앞 묶음의 다음 순위 비율("차상위 40%")이다.
 * 원문으로 비율을 다 읽지 못하면 null.
 */
const parseSelectionText = (
  rule: string,
  columnRatios: number[] | null
): SelectionGroup[] | null => {
  const groups: (SelectionGroup & { count: number | null })[] = [];
  const parts = rule
    .replace(TWO_GROUP_PATTERN, "")
    .split(/\s\+\s|\s\/\s|(?<=%)\s*\+\s*/);
  for (const raw of parts) {
    const label = raw.match(GROUP_LABEL_PATTERN);
    const part = raw.replace(GROUP_LABEL_PATTERN, "");
    const [targetText, rest] = part.split(/\s중\s/);
    if (rest === undefined) {
      // 영역 이름이 없는 조각만 앞 묶음의 다음 순위다("차상위 영역 40%").
      const previous = groups.at(-1);
      if (
        previous &&
        /상위|순위/.test(part) &&
        parseSelectionTargets(part).length === 0
      ) {
        previous.rankRatios.push(...parseGroupRatios(part, null));
        previous.count = null;
      }
      continue;
    }
    const targets = parseSelectionTargets(targetText);
    const remainder = REMAINDER_PATTERN.test(targetText)
      ? groups.flatMap((group) => group.areas)
      : [];
    const areas = [...new Set([...remainder, ...targets])];
    const countText = rest.match(/(\d)\s*(?:개|과목)/);
    const count = countText ? Number(countText[1]) : null;
    const rankRatios = label?.[1]
      ? [Number(label[1])]
      : parseGroupRatios(rest, count);
    groups.push({ areas, rankRatios, count });
  }
  if (groups.length === 0) {
    return null;
  }
  // 한 묶음 규칙이 원문에 비율을 적지 않았으면("높은 3과목 각 100점") 칸의 순위별 비율을 쓴다.
  if (
    groups.length === 1 &&
    groups[0].rankRatios.length === 0 &&
    columnRatios
  ) {
    groups[0].rankRatios = columnRatios;
  }
  const valid = groups.every(
    ({ areas, rankRatios, count }) =>
      areas.length >= 1 &&
      rankRatios.length >= 1 &&
      rankRatios.length <= areas.length &&
      (count === null || count === rankRatios.length)
  );
  return valid
    ? groups.map(({ areas, rankRatios }) => ({ areas, rankRatios }))
    : null;
};

/**
 * "A: 국30·수35·영15·탐20 / B: 국20·수35·영15·탐30 중 상위 점수" (두 방식 중 높은 점수).
 * 두 영역의 비율만 서로 바뀌면 "두 영역 중 영역 환산점수가 높은 쪽에 큰 비율"과
 * 같은 값이라 한 묶음 선택으로 옮긴다. 그 밖의 형태는 null.
 */
const parseAlternativeRatios = (rule: string): SelectionGroup | null => {
  const match = rule.match(/^A:\s*(.+?)\s*\/\s*B:\s*(.+?)\s*중\s*상위\s*점수$/);
  if (!match) return null;
  const parse = (text: string): Partial<Record<ScoreArea, number>> =>
    Object.fromEntries(
      [...text.matchAll(/(국|수|영|탐)\s*(\d+(?:\.\d+)?)/g)].map((entry) => [
        { 국: "korean", 수: "math", 영: "english", 탐: "inquiry" }[entry[1]],
        Number(entry[2]),
      ])
    );
  const a = parse(match[1]);
  const b = parse(match[2]);
  const differing = (Object.keys(a) as ScoreArea[]).filter(
    (area) => a[area] !== b[area]
  );
  if (differing.length !== 2) return null;
  const [first, second] = differing;
  if (a[first] !== b[second] || a[second] !== b[first]) return null;
  const high = Math.max(a[first] ?? 0, a[second] ?? 0);
  const low = Math.min(a[first] ?? 0, a[second] ?? 0);
  return { areas: [first, second], rankRatios: [high, low] };
};

// 원문 파서 자기 점검: 엑셀 원문 형태별 기대 결과. 어긋나면 데이터 생성을 멈춘다.
(() => {
  const cases: [string, SelectionGroup[] | null][] = [
    [
      "국어·수학·영어·탐구1·탐구2·한국사 중 최우수 2개 영역(과목): 최상위 60% + 차상위 40%",
      [
        {
          areas: [
            "korean",
            "math",
            "english",
            "inquiry",
            "inquiry2nd",
            "history",
          ],
          rankRatios: [60, 40],
        },
      ],
    ],
    [
      "국어·영어·수학 중 백분위 상위 2개 영역 각 35% + 탐구(1과목)·한국사 중 상위 1개 30%",
      [
        { areas: ["korean", "math", "english"], rankRatios: [35, 35] },
        { areas: ["inquiry", "history"], rankRatios: [30] },
      ],
    ],
    [
      "국어·수학·한국사 중 우수 2개 영역 평균 50% + 미반영 영역(영어·탐구 등) 중 우수 1개 영역 50%",
      [
        { areas: ["korean", "math", "history"], rankRatios: [25, 25] },
        {
          areas: ["korean", "math", "history", "english", "inquiry"],
          rankRatios: [50],
        },
      ],
    ],
    [
      "1순위 70%: 국어·영어·수학 중 최상위 1개 / 2순위 30%: 1순위 제외 국어·영어·수학·탐구(2과목 평균) 중 최상위 1개",
      [
        { areas: ["korean", "math", "english"], rankRatios: [70] },
        { areas: ["korean", "math", "english", "inquiry"], rankRatios: [30] },
      ],
    ],
    ["국어·수학·탐구(사회·과학·직업)·한국사 중 2과목(합 240점)", null],
  ];
  for (const [rule, expected] of cases) {
    const actual = parseSelectionText(rule, null);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(
        `선택 반영 원문 해석이 기대와 다릅니다: ${rule} → ${JSON.stringify(actual)}`
      );
    }
  }
})();

/** 선택 반영의 모든 묶음 대상 */
const selectionAreas = (rule: AreaSelectionRule): SelectionItem[] => [
  ...rule.areas,
  ...(rule.extraGroups ?? []).flatMap((group) => group.areas),
];

const RANK_BASIS_BY_LABEL: Record<string, SelectionRankBasis> = {
  표준점수: "standard",
  백분위: "percentile",
  "영역 환산점수": "areaScore",
};

const SELECTION_AREAS: ScoreArea[] = ["korean", "math", "english", "inquiry"];

/**
 * 33.33 처럼 3등분을 반올림해 적은 비율을 100/3 로 되돌린다.
 * 정수·0.5 단위 비율은 그대로 남는다.
 * 산출식이 0.3333 을 그대로 곱하는 대학(금오공대·경일대 공식 예시)은
 * 되돌리지 않는다 — LITERAL_THIRD_PATTERN.
 */
const LITERAL_THIRD_PATTERN = /0\.333|33\.33/;

const snapThirds = (value: number): number => {
  const thirds = Math.round(value * 3);
  return Math.abs(value * 3 - thirds) <= 0.03 ? thirds / 3 : value;
};

/** 순위별 비율. 원본 칸은 3순위까지라 4순위는 원문 "35/30/20/15%" 에서 읽는다 */
const parseRankRatios = (
  selection: NonNullable<SourceFormula["selection"]>,
  count: number
): number[] | null => {
  const listed = [
    selection.rankRatios?.first,
    selection.rankRatios?.second,
    selection.rankRatios?.third,
  ]
    .map(toNumber)
    .filter((value): value is number => value !== null);
  if (listed.length >= count) {
    return listed.slice(0, count);
  }
  const spelled = (selection.rule ?? "").match(
    /(\d+(?:\.\d+)?)(?:\s*[/·,]\s*(\d+(?:\.\d+)?))+/
  );
  if (!spelled) {
    return null;
  }
  const values = spelled[0].split(/[/·,]/).map((value) => Number(value.trim()));
  return values.length === count ? values : null;
};

const resolveSelection = (
  formula: SourceFormula,
  metrics: { korean: ScoreMetric; math: ScoreMetric; inquiry: ScoreMetric }
): Outcome<AreaSelectionRule | undefined> => {
  if (formula.areaRule === "전영역 필수") {
    return ok(undefined);
  }
  const { selection } = formula;
  if (!SELECTION_AREA_RULES.has(String(formula.areaRule)) || !selection) {
    return fail(REASON.areaRule);
  }
  const rule = selection.rule ?? "";

  const alternative = parseAlternativeRatios(rule);
  const columnCount = toNumber(selection.count);
  const columnRatios =
    columnCount !== null && Number.isInteger(columnCount) && columnCount >= 1
      ? parseRankRatios(selection, columnCount)
      : null;
  // 한 묶음 규칙은 엑셀 선택 칸(대상·영역 수·순위별 비율)을 쓴다. 원문은 칸에 없는
  // 대상(탐구1·탐구2, 한국사)과 여러 묶음 구조를 읽을 때만 쓴다.
  const columnAreas = SELECTION_AREAS.filter(
    (area) => selection.targets?.[area] === true
  );
  const columnGroup =
    columnRatios && columnAreas.length >= 2
      ? { areas: columnAreas as SelectionItem[], rankRatios: columnRatios }
      : null;
  const textGroups = parseSelectionText(rule, columnRatios);
  const extendsColumns =
    textGroups?.length === 1 &&
    textGroups[0].areas.some((item) => !isScoreArea(item));
  let groups: SelectionGroup[] | null;
  if (alternative) {
    groups = [alternative];
  } else if (textGroups && textGroups.length >= 2) {
    groups = textGroups;
  } else if (textGroups && extendsColumns) {
    groups = [
      {
        areas: textGroups[0].areas,
        rankRatios: columnRatios ?? textGroups[0].rankRatios,
      },
    ];
  } else {
    groups = columnGroup ? [columnGroup] : textGroups;
  }
  const rankBasis = alternative
    ? "areaScore"
    : RANK_BASIS_BY_LABEL[String(selection.rankBasis)];
  if (!groups || !rankBasis) {
    return fail(REASON.areaRule);
  }
  const literalThird = LITERAL_THIRD_PATTERN.test(formula.formulaText ?? "");
  const [first, ...extraGroups] = groups.map((group) => ({
    ...group,
    rankRatios: literalThird
      ? group.rankRatios
      : group.rankRatios.map(snapThirds),
  }));
  const items = [...new Set(groups.flatMap((group) => group.areas))];
  if (items.length < 2) {
    return fail(REASON.areaRule);
  }

  // 순위 비교값이 대상끼리 같은 척도여야 한다.
  if (rankBasis === "standard") {
    const allStandard = items.every(
      (item) =>
        (item === "korean" ||
          item === "math" ||
          item === "inquiry" ||
          item === "inquiry2nd") &&
        metrics[item === "inquiry2nd" ? "inquiry" : item] === "standard"
    );
    if (!allStandard) {
      return fail(REASON.areaRule);
    }
  }
  if (items.includes("english") && formula.english.mode !== "비율포함") {
    return fail(REASON.areaRule);
  }

  // "수학 필수 + …" 처럼 선택 대상 중 늘 반영하는 영역
  const requiredItems = items.filter((item) =>
    new RegExp(`${SELECTION_ITEM_NAME[item]}\\s*필수`).test(rule)
  );

  // 한국사 후보: 엑셀 한국사 등급점수표(100점 기준)를 백분위 자리에 쓴다.
  let historyScoreByGrade: GradeScoreTable | undefined;
  if (items.includes("history")) {
    const allPercentile = items.every(
      (item) =>
        item === "english" ||
        item === "history" ||
        metrics[item === "inquiry2nd" ? "inquiry" : item] === "percentile"
    );
    const table = toGradeTable(
      historyTableById.get(formula.history.tableId ?? ""),
      (value) => value
    );
    if (
      !allPercentile ||
      !table ||
      Object.values(table).some((value) => value < 0 || value > 100)
    ) {
      return fail(REASON.areaRule);
    }
    historyScoreByGrade = table;
  }

  return ok({
    ...first,
    rankBasis,
    ...(extraGroups.length > 0 ? { extraGroups } : {}),
    ...(RANK_WITH_BONUS_PATTERN.test(rule) ? { rankIncludesBonus: true } : {}),
    ...(requiredItems.length > 0 ? { requiredItems } : {}),
    ...(historyScoreByGrade ? { historyScoreByGrade } : {}),
  });
};

/**
 * 원본 순위별 비율 → 엔진 비율 단위.
 * 배점 체계가 원본 비율을 엔진 비율로 바꾼 배수(영어 가산형 축소,
 * 가중치형 배점 비중)를 대상 영역에서 읽어 순위별 비율에 똑같이
 * 곱한다. 대상 영역마다 배수가 다르면(지표 만점이 다른 가중치형)
 * 순위에 따라 1점당 점수가 달라져 엔진 식으로 표현되지 않는다.
 */
const scaleSelection = (
  rule: AreaSelectionRule,
  weights: AreaWeights,
  ratios: AreaWeights,
  family: DenominatorFamily
): Outcome<AreaSelectionRule> => {
  const allAreas = selectionAreas(rule).filter(isScoreArea);
  const placed = allAreas.filter((area) => weights[area] > 0);
  if (family === "weighted" && placed.length !== allAreas.length) {
    return fail(REASON.areaRule);
  }
  const factors = placed.map((area) => ratios[area] / weights[area]);
  const [factor] = factors;
  if (
    factor === undefined ||
    factors.some((value) => !nearlyEqual(value, factor))
  ) {
    return fail(REASON.areaRule);
  }
  return ok({
    ...rule,
    rankRatios: rule.rankRatios.map((value) => value * factor),
    ...(rule.extraGroups
      ? {
          extraGroups: rule.extraGroups.map((group) => ({
            ...group,
            rankRatios: group.rankRatios.map((value) => value * factor),
          })),
        }
      : {}),
  });
};

const convertFormula = (
  formula: SourceFormula,
  track: string | undefined,
  department?: string
): Outcome<ConvertedFormula> => {
  // 국어·수학 "미반영"은 비율 0 인 영역이다. 지표는 반영하는 쪽과 같게 둬
  // 분모 판정에 영향을 주지 않는다.
  const unreflected = {
    korean: formula.korean.metric === "미반영",
    math: formula.math.metric === "미반영",
  };
  if (unreflected.korean && unreflected.math) {
    return fail(REASON.metric);
  }
  const korean =
    METRIC_BY_LABEL[
      String(unreflected.korean ? formula.math.metric : formula.korean.metric)
    ];
  const math =
    METRIC_BY_LABEL[
      String(unreflected.math ? formula.korean.metric : formula.math.metric)
    ];
  const inquiry = METRIC_BY_LABEL[String(formula.inquiry.metric)];
  if (
    !korean ||
    !math ||
    !inquiry ||
    korean === "convertedStandard" ||
    math === "convertedStandard"
  ) {
    return fail(REASON.metric);
  }

  const override = FORMULA_OVERRIDES[formula.universityCode];
  const text = formula.formulaText ?? "";
  // 기본점수는 빼고 남은 범위로 영역 배점을 풀고, 엔진 환산식에 baseScore 로 다시 더한다.
  const sourceTotal = toNumber(formula.totalScore);
  const baseScore =
    BASE_CONSTANT_PATTERN.test(text) && sourceTotal !== null
      ? resolveBaseScore(text, sourceTotal)
      : null;
  if (BASE_CONSTANT_PATTERN.test(text) && baseScore === null) {
    return fail(REASON.baseConstant);
  }
  const scoringFormula =
    baseScore !== null && sourceTotal !== null
      ? { ...formula, totalScore: sourceTotal - baseScore }
      : formula;
  const selection = resolveSelection(formula, { korean, math, inquiry });
  if (!selection.ok) {
    return fail(selection.reason);
  }
  // 선택 반영 대학의 순위·가중치 서술은 selection 이 옮긴다.
  if (!selection.value && RANK_TEXT_PATTERN.test(text)) {
    return fail(REASON.rankText);
  }
  if (COMMON_DENOMINATOR_PATTERN.test(text)) {
    return fail(REASON.commonDenominator);
  }

  const { combine } = formula.inquiry;
  const competesBySubject =
    selection.value !== undefined &&
    selectionAreas(selection.value).includes("inquiry2nd");
  let inquiryCount: 1 | 2;
  if (competesBySubject || combine === "상위 1과목") {
    inquiryCount = 1;
  } else if (
    (combine === "합" || combine === "평균") &&
    formula.inquiry.count === 2
  ) {
    inquiryCount = 2;
  } else {
    return fail(REASON.inquiryCombine);
  }

  let convertedColumns: ConvertedColumns | undefined;
  if (inquiry === "convertedStandard") {
    const table = resolveConvertedTable(formula);
    if (!table.ok) {
      return fail(table.reason);
    }
    convertedColumns = table.value;
  }
  const maxima = convertedColumns ? columnMaxima(convertedColumns) : [];
  // 열마다 최고점이 다르면 "변표 최고점으로 나누는" 환산식의 분모가 응시 과목에
  // 따라 달라진다. 원문은 그중 무엇인지 말하지 않으므로 그런 환산식은 뺀다(아래).
  const splitMax = new Set(maxima).size > 1;
  const tableMax = maxima.length > 0 ? Math.max(...maxima) : null;

  const inquiryMaxBySubject =
    inquiry === "standard" && PER_SUBJECT_MAX_PATTERN.test(text)
      ? INQUIRY_MAX_BY_SUBJECT
      : null;

  const ratios: Record<ScoreArea, number | null> = {
    korean: unreflected.korean ? 0 : toNumber(formula.korean.ratio),
    math: unreflected.math ? 0 : toNumber(formula.math.ratio),
    english:
      formula.english.mode === "비율포함" ? toNumber(formula.english.ratio) : 0,
    inquiry: toNumber(formula.inquiry.ratio),
  };
  // 선택 대상 영역은 원본 비율이 비어 있다. 순위별 비율을 대상 영역
  // 순서대로 채운 자리값을 넣는다(엔진이 학생 순위로 다시 배정한다).
  const placedGroups = selection.value
    ? [selection.value, ...(selection.value.extraGroups ?? [])]
    : [];
  // 순위별 비율을 아직 자리값이 없는 영역에 차례로 놓고(합이 100 이 되도록),
  // 남은 대상 영역은 0 이다. 한국사·탐구 둘째 과목은 엔진 영역이 아니라 건너뛴다.
  const placedAreas = new Set<ScoreArea>();
  for (const group of placedGroups) {
    const open = group.areas
      .filter(isScoreArea)
      .filter((area) => !placedAreas.has(area));
    group.rankRatios.forEach((value, index) => {
      const area = open[index];
      if (area) {
        ratios[area] = value;
        placedAreas.add(area);
      }
    });
  }
  placedGroups
    .flatMap((group) => group.areas.filter(isScoreArea))
    .filter((area) => !placedAreas.has(area))
    .forEach((area) => {
      ratios[area] = 0;
    });
  const placedSum = placedGroups
    .flatMap((group) => group.rankRatios)
    .reduce((sum, value) => sum + value, 0);
  const areaPlacedSum = [...placedAreas].reduce(
    (sum, area) => sum + (ratios[area] ?? 0),
    0
  );
  if (!nearlyEqual(placedSum, areaPlacedSum)) {
    return fail(REASON.areaRule);
  }
  if (Object.values(ratios).some((value) => value === null)) {
    return fail(REASON.ratioSum);
  }
  const snapsThirds =
    selection.value !== undefined && !LITERAL_THIRD_PATTERN.test(text);
  const weights = Object.fromEntries(
    Object.entries(ratios).map(([area, value]) => [
      area,
      snapsThirds ? snapThirds(value ?? 0) : value,
    ])
  ) as AreaWeights;
  const metrics = { korean, math, inquiry };

  const weightSum = Object.values(weights).reduce(
    (sum, value) => sum + value,
    0
  );
  const isWeighted =
    override?.scale !== undefined ||
    (!nearlyEqual(weightSum, 100) && explicitScaleOf(text) !== null);
  const percentScaling = isWeighted
    ? null
    : resolvePercentScaling(
        scoringFormula,
        metrics,
        weights,
        tableMax,
        override,
        inquiryMaxBySubject
          ? Math.max(...Object.values(inquiryMaxBySubject))
          : null
      );
  // 정규화 분모가 없는 산출식이면 표준점수를 그대로 더하는 원문인지 본다.
  const plainScale =
    percentScaling &&
    !percentScaling.ok &&
    percentScaling.reason === REASON.denominator &&
    !selection.value
      ? plainSumScaleOf(text, weights, metrics)
      : null;
  const scaling =
    percentScaling && plainScale === null
      ? percentScaling
      : resolveWeightedScaling(
          scoringFormula,
          metrics,
          weights,
          combine,
          tableMax,
          plainScale !== null ? { ...override, scale: plainScale } : override
        );
  if (!scaling.ok) {
    return fail(scaling.reason);
  }
  const { totalScore, baseMax, family, confidence, englishPolicy } =
    scaling.value;
  // 원문이 "과목이 속한 계열 표의 최고점으로 나눈다"고 밝히면 열마다 분모를 쓴다.
  const inquiryBaseMaxByTrack =
    splitMax &&
    PER_TRACK_MAX_PATTERN.test(text) &&
    convertedColumns?.science &&
    convertedColumns.social
      ? {
          science: Math.max(...Object.values(convertedColumns.science)),
          social: Math.max(...Object.values(convertedColumns.social)),
        }
      : undefined;
  // 가중치형(지표 × 계수)과 ÷200 고정형은 변표 최고점을 분모로 쓰지 않는다.
  if (
    splitMax &&
    !inquiryBaseMaxByTrack &&
    family !== "weighted" &&
    family !== "fixed200"
  ) {
    return fail(REASON.convertedTableSplitMax);
  }
  const ratioValues = scaling.value.ratios;

  const engineSelection = selection.value
    ? scaleSelection(selection.value, weights, ratioValues, family)
    : ok(undefined);
  if (!engineSelection.ok) {
    return fail(engineSelection.reason);
  }
  // 가중치형은 영역별 비율을 반올림한 뒤 baseMax 를 역산해 대상 영역끼리
  // 미세하게 어긋난다. 순위가 바뀌어도 1점당 점수가 같도록 맞춘다.
  if (
    engineSelection.value &&
    family === "weighted" &&
    !engineSelection.value.extraGroups
  ) {
    const [first] = engineSelection.value.areas;
    if (first !== "english" && isScoreArea(first)) {
      for (const area of engineSelection.value.areas) {
        if (area !== "english" && isScoreArea(area)) {
          baseMax[area] = baseMax[first];
        }
      }
    }
  }

  const english = englishPolicy
    ? ok(englishPolicy)
    : resolveEnglish(
        formula,
        family,
        totalScore,
        ratioValues.english,
        scaling.value.areaBase
      );
  if (!english.ok) {
    return fail(english.reason);
  }
  // 한국사가 선택 후보면 한국사 점수는 선택 반영이 넣는다.
  const history = selection.value?.historyScoreByGrade
    ? ok<HistoryPolicy>({ type: "add", scoreByGrade: ZERO_TABLE })
    : resolveHistory(formula, family, scaling.value.areaBase);
  if (!history.ok) {
    return fail(history.reason);
  }

  const base = { ratios: ratioValues, totalScore, baseMax, inquiryCount };
  const bonus = resolveBonus(
    formula,
    base,
    selection.value && selectionAreas(selection.value).filter(isScoreArea),
    {
      track,
      department,
    }
  );
  if (!bonus.ok) {
    return fail(bonus.reason);
  }
  // 탐구 두 번째 과목에 붙는 계열 가산은 엔진이 계산하지 않는다.
  if (
    competesBySubject &&
    (bonus.value?.scienceInquiry || bonus.value?.socialInquiry)
  ) {
    return fail(REASON.bonus);
  }
  const restrictions = resolveRestrictions(formula, inquiryCount);
  if (!restrictions.ok) {
    return fail(restrictions.reason);
  }

  const result: ConversionFormula = {
    formulaVersion: 1,
    totalScore: totalScore + (baseScore ?? 0),
    ...(baseScore !== null ? { baseScore } : {}),
    ratios: ratioValues,
    metric: metrics,
    inquiryCount,
    ...(convertedColumns?.common
      ? { convertedStandardTable: convertedColumns.common }
      : {}),
    ...(convertedColumns && !convertedColumns.common
      ? {
          convertedStandardTableByTrack: {
            science: convertedColumns.science ?? null,
            social: convertedColumns.social ?? null,
          },
        }
      : {}),
    ...(convertedColumns
      ? { convertedStandardTableSource: convertedColumns.source }
      : {}),
    ...(inquiryBaseMaxByTrack && family === "highest"
      ? { inquiryBaseMaxByTrack }
      : {}),
    ...(inquiryMaxBySubject && family === "highest"
      ? { inquiryBaseMaxBySubject: inquiryMaxBySubject }
      : {}),
    english: english.value,
    history: history.value,
    ...(bonus.value ? { bonus: bonus.value } : {}),
    baseMax,
    ...(engineSelection.value ? { selection: engineSelection.value } : {}),
  };

  // 가중합 대학의 formula.ratios 는 역산한 배점 비중이다. 해설·화면이
  // 대학 공시값처럼 인용하지 않도록 공시 가중치를 따로 남긴다.
  const statedRatios =
    family === "weighted" && !engineSelection.value
      ? formatStatedWeights(weights, combine)
      : undefined;

  return ok({
    formula: result,
    restrictions: restrictions.value,
    family,
    confidence,
    ...(statedRatios ? { statedRatios } : {}),
    // 가중치형은 열 최고점이 다르면 영역 비중(%)이 응시 과목에 따라 달라진다
    ...(scaling.value.sharesEstimated || (splitMax && family === "weighted")
      ? { sharesEstimated: true }
      : {}),
  });
};

/** 공시 가중치 표기. 예) "국100·수120·탐80(탐구 과목별 합)" */
const formatStatedWeights = (
  weights: AreaWeights,
  combine: SourceFormula["inquiry"]["combine"]
): string => {
  const parts = [
    `국${weights.korean}`,
    `수${weights.math}`,
    ...(weights.english > 0 ? [`영${weights.english}`] : []),
    `탐${weights.inquiry}`,
  ];
  const inquiryNote = combine === "합" ? "(탐구 과목별 합)" : "";
  return `${parts.join("·")}${inquiryNote}`;
};

// ─── 카테고리 ───

const DEPARTMENT_SUFFIX_VARIANTS = ["학과", "학부", "과", "전공", "계열", ""];

const stripDecorations = (department: string): string =>
  department
    .replace(/\s+/g, "")
    .replace(/[([［][^)\]］]*[)\]］]$/g, "")
    .replace(/[([［][^)\]］]*[)\]］]$/g, "");

const withSuffixVariants = (name: string): string[] => {
  const stem = name.replace(/(학과|학부|전공|계열|과)$/, "");
  return [
    name,
    ...DEPARTMENT_SUFFIX_VARIANTS.map((suffix) => `${stem}${suffix}`),
  ];
};

/**
 * 학과명 → 표준 카테고리. 맵에 없으면 표기 변형을 차례로 시도하고,
 * 그래도 없으면 학과명의 전공 키워드로 분류한다(department-keywords.ts).
 * "정치행정학부 정치외교학" 처럼 학부 뒤에 전공이 붙으면 전공 쪽이
 * 더 구체적이므로 뒤 토큰부터 본다.
 */
const resolveCategory = (department: string): string | null => {
  const stripped = stripDecorations(
    department.replace(/[–-](인문|자연)계?$/, "")
  );
  const tokens = department
    .split(/\s+/)
    .map((token) => stripDecorations(token))
    .filter((token) => token.length >= 2)
    .reverse();
  const candidates = new Set<string>([
    department,
    department.replace(/\s+/g, ""),
    ...withSuffixVariants(stripped),
    ...tokens.flatMap(withSuffixVariants),
  ]);
  for (const candidate of candidates) {
    const category = DEPARTMENT_CATEGORY_MAP[candidate];
    if (category) {
      return category;
    }
  }
  return classifyDepartmentByKeyword(department);
};

// ─── 입결 ───

/** 같은 모집단위·학년도에 행이 여럿이면 계열 표기·전형명으로 하나를 고른다 */
const pickRow = <T extends { department?: string; admissionType?: string }>(
  rows: T[],
  unit: SourceUnit
): T | null => {
  if (rows.length === 1) {
    return rows[0];
  }
  const byTrack = rows.filter((row) =>
    (row.department ?? "").includes(unit.track ?? "-")
  );
  if (byTrack.length === 1) {
    return byTrack[0];
  }
  const byType = rows.filter((row) => row.admissionType === unit.admissionType);
  return byType.length === 1 ? byType[0] : null;
};

const isPercentileRow = (row: SourceResultScore): boolean => {
  if (row.scoreType !== "백분위 평균" || row.basisGroup !== "최종등록자") {
    return false;
  }
  const areas = row.areas ?? {};
  if (
    !(areas.korean === true && areas.math === true && areas.inquiry === true)
  ) {
    return false;
  }
  if (areas.english !== false) {
    return false;
  }
  // 엔진의 simpleAverage 는 탐구 2과목 평균이다. 상위 1과목 기준 입결과
  // 비교하면 1~3 백분위점(1σ 이상) 어긋난다.
  // 원문에 "2과목 평균"으로 적힌 입결만 쓴다. 탐구 처리가 "미공개"인 입결을
  // 2과목 평균으로 간주하지 않는다(원문에 없는 값 — 사용자 결정 2026-11-08).
  return row.inquiryHandling === "2과목 평균";
};

const cutOf = (
  value: unknown,
  metric: ResultCut["metric"],
  bonusIncluded?: boolean
): ResultCut | undefined => {
  const number = toNumber(value);
  if (number === null) {
    return undefined;
  }
  return bonusIncluded === undefined
    ? { metric, value: number }
    : { metric, value: number, bonusIncluded };
};

/** cut70 ≤ cut50 ≤ average 를 어기는 보조 컷은 버린다 */
const orderedCuts = (
  cuts: Pick<JeongsiResultEntry, "cut70" | "cut50" | "average">
) => {
  const result = { ...cuts };
  if (result.cut50 && result.cut70 && result.cut50.value < result.cut70.value) {
    delete result.cut50;
  }
  const floor = result.cut50 ?? result.cut70;
  if (result.average && floor && result.average.value < floor.value) {
    delete result.average;
  }
  return result;
};

/** 학년도별 반영방법이 2027 과 같은 환산식으로 변환되는지 */
const formulaForYear = (
  formulaId: string,
  year: number,
  track: string | undefined,
  department?: string
): ConversionFormula | null => {
  const yearId = formulaId.replace(`-${ADMISSION_YEAR}-`, `-${year}-`);
  const formula = formulaById.get(yearId);
  if (!formula) {
    return null;
  }
  const converted = convertFormula(formula, track, department);
  return converted.ok ? converted.value.formula : null;
};

const sameFormula = (
  a: ConversionFormula,
  b: ConversionFormula | null
): boolean => b !== null && JSON.stringify(a) === JSON.stringify(b);

/**
 * 가중치형은 환산점수 = 지표 × 계수라 만점(totalScore)·비중이 달라도 계수가 같으면
 * 같은 점수가 나온다. 그해 만점이 원문에 없어도(홍익대 2026) 같은 척도로 본다.
 */
const weightedKey = (formula: ConversionFormula): string => {
  const { totalScore, ratios, baseMax, ...rest } = formula;
  const coefficient = (area: "korean" | "math" | "inquiry") =>
    Number((((ratios[area] / 100) * totalScore) / baseMax[area]).toFixed(6));
  return JSON.stringify({
    ...rest,
    coefficient: [
      coefficient("korean"),
      coefficient("math"),
      coefficient("inquiry"),
    ],
  });
};

interface ResultRow {
  year: ResultYear;
  row: SourceResultScore;
}

const collectResultRows = (
  unit: SourceUnit,
  converted: ConvertedFormula
): {
  metric: ResultCut["metric"] | null;
  rows: ResultRow[];
  formulaChangedYears: ResultYear[];
} => {
  const percentileRows: ResultRow[] = [];
  const convertedRows: ResultRow[] = [];
  // 환산점수 입결은 있지만 그해 환산식이 2027 과 달라 쓰지 않은 학년도(엔진 판정 학년도만)
  const formulaChangedYears: ResultYear[] = [];
  // 가산점 있는 환산식도 환산점수 입결을 쓴다(사용자 결정 2026-12-13). 공개 입결은
  // 대학이 낸 최종 환산점수라 가산점 포함으로 보고, 엔진은 그런 곳을 안정으로
  // 매기지 않는다(classify.ts "가산점 환산식").
  const allowConverted = converted.confidence === "exact";
  const weighted = converted.family === "weighted";

  percentileRows.push(...collectPercentileRows(unit));
  for (const year of RESULT_YEARS) {
    const rows = resultScoresByUnit.get(`${unit.unitId}|${year}`) ?? [];
    if (!allowConverted) {
      continue;
    }
    const score = pickRow(
      rows.filter(
        (row) =>
          row.scoreType === "환산점수" &&
          row.basisGroup === "최종등록자" &&
          (toNumber(row.scaleMax) === converted.formula.totalScore ||
            (weighted && toNumber(row.scaleMax) === null))
      ),
      unit
    );
    if (!score || toNumber(score.cut70) === null) {
      continue;
    }
    const yearFormula = formulaForYear(
      unit.formulaId ?? "",
      year,
      unit.track,
      unit.department
    );
    if (
      weighted
        ? yearFormula !== null &&
          weightedKey(converted.formula) === weightedKey(yearFormula)
        : sameFormula(converted.formula, yearFormula)
    ) {
      convertedRows.push({ year, row: score });
      continue;
    }
    // 그해 환산식이 원문에 있고 2027 과 다를 때만 "바뀐 해"로 적는다(원문에 없으면 모름).
    if (yearFormula !== null && ENGINE_RESULT_YEARS.includes(year)) {
      formulaChangedYears.push(year);
    }
  }

  // 판정은 대학 환산점수 입결을 먼저 쓴다(사용자 결정 2026-11-14, specs/014 B1).
  // 대학마다 반영비율·영어 감점이 달라 평균 백분위 입결로는 이 학생의 실제
  // 위치를 알 수 없다. 2027과 같은 환산식인 해의 환산점수 컷만 모았으므로
  // 학생 환산점수와 같은 척도다. 환산점수 입결이 없을 때만 백분위 입결을 쓴다.
  const changed = [...formulaChangedYears].sort((a, b) => a - b);
  if (convertedRows.length > 0) {
    return {
      metric: "convertedScore",
      rows: convertedRows,
      formulaChangedYears: changed,
    };
  }
  if (percentileRows.length > 0) {
    return {
      metric: "percentile",
      rows: percentileRows,
      formulaChangedYears: changed,
    };
  }
  return { metric: null, rows: [], formulaChangedYears: changed };
};

/** 국·수·탐(2과목 평균) 백분위 최종등록자 70% 컷 행. 환산식 없이도 쓸 수 있다 */
const collectPercentileRows = (unit: SourceUnit): ResultRow[] =>
  RESULT_YEARS.flatMap((year) => {
    const percentile = pickRow(
      (resultScoresByUnit.get(`${unit.unitId}|${year}`) ?? []).filter((row) =>
        isPercentileRow(row)
      ),
      unit
    );
    return percentile && toNumber(percentile.cut70) !== null
      ? [{ year, row: percentile }]
      : [];
  });

const quotaForYear = (unit: SourceUnit, year: number): number | null => {
  const competition = pickRow(
    competitionsByUnit.get(`${unit.unitId}|${year}`) ?? [],
    unit
  );
  const fromCompetition = toNumber(competition?.quota);
  if (fromCompetition !== null) {
    return fromCompetition;
  }
  const quota = unit.quotas.find((entry) => entry.year === year);
  return toNumber(quota?.finalQuota) ?? toNumber(quota?.initialQuota);
};

/** 그 학년도의 최초·최종 모집인원(원문 21 시트). 숫자가 아닌 값은 싣지 않는다 */
const yearQuotasOf = (
  unit: SourceUnit,
  year: number
): { initialQuota?: number; finalQuota?: number } => {
  const quota = unit.quotas.find((entry) => entry.year === year);
  const initialQuota = toNumber(quota?.initialQuota);
  const finalQuota = toNumber(quota?.finalQuota);
  return {
    ...(initialQuota !== null ? { initialQuota } : {}),
    ...(finalQuota !== null ? { finalQuota } : {}),
  };
};

const isAdmissionGroup = (value: unknown): value is AdmissionGroup =>
  value === "가" || value === "나" || value === "다";

const buildResults = (
  unit: SourceUnit,
  plan: JeongsiAdmissionPlan,
  converted: ConvertedFormula
): { entries: JeongsiResultEntry[]; formulaChangedYears: ResultYear[] } => {
  const { metric, rows, formulaChangedYears } = collectResultRows(
    unit,
    converted
  );
  if (!metric) {
    return { entries: [], formulaChangedYears };
  }
  return {
    entries: toResultEntries(unit, plan, metric, rows),
    formulaChangedYears,
  };
};

const toResultEntries = (
  unit: SourceUnit,
  plan: Pick<JeongsiAdmissionPlan, "id" | "university" | "department">,
  metric: ResultCut["metric"],
  rows: ResultRow[]
): JeongsiResultEntry[] => {
  const entries: JeongsiResultEntry[] = [];
  for (const { year, row } of rows) {
    const quota = quotaForYear(unit, year);
    if (quota === null) {
      continue;
    }
    // 공개 환산점수 입결은 가산점이 포함된 최종 점수로 본다(collectResultRows 주석)
    const bonusIncluded = metric === "convertedScore" ? true : undefined;
    const cut70 = cutOf(row.cut70, metric, bonusIncluded);
    if (!cut70) {
      continue;
    }
    // 원문 모집군이 없으면 그 해 입결을 쓰지 않는다(추정하지 않음).
    const sourceGroup = row.group;
    if (!isAdmissionGroup(sourceGroup)) {
      continue;
    }
    const competition = pickRow(
      competitionsByUnit.get(`${unit.unitId}|${year}`) ?? [],
      unit
    );
    const competitionRate = toNumber(competition?.competitionRate);
    const additionalPassCount = toNumber(competition?.additionalPassCount);

    entries.push({
      planKey: plan.id,
      admissionYear: year,
      university: plan.university,
      department: plan.department,
      // 그 학년도 원문 모집군. 2027 과 다르면 판정에서 안정을 쓰지 않는다
      // (specs/014 A3).
      group: sourceGroup,
      quota,
      ...yearQuotasOf(unit, year),
      ...(competitionRate !== null ? { competitionRate } : {}),
      ...(additionalPassCount !== null && Number.isInteger(additionalPassCount)
        ? { additionalPassCount }
        : {}),
      ...orderedCuts({
        cut70,
        cut50: cutOf(row.cut50, metric, bonusIncluded),
        average: cutOf(row.average, metric, bonusIncluded),
      }),
    });
  }
  return entries;
};

/**
 * 수능 외 전형 요소 원문 표기 (specs/014 E1). 학생부·서류·면접 비율과 원문 비고
 * (예: "학교폭력 조치사항 감점", "학생부 출결 10%")를 그대로 옮긴다. 없으면 undefined.
 */
const selectionNoteOf = (unit: SourceUnit): string | undefined => {
  const weights = unit.selectionWeights;
  if (!weights) return undefined;
  const parts: string[] = [];
  const schoolRecord = toNumber(weights.schoolRecord);
  const other = toNumber(weights.other);
  if (schoolRecord !== null && schoolRecord > 0)
    parts.push(`학생부 ${schoolRecord}%`);
  if (other !== null && other > 0) parts.push(`기타 ${other}%`);
  const note =
    typeof weights.otherNote === "string" ? weights.otherNote.trim() : "";
  if (note && note !== "해당없음" && note !== "없음" && note !== "면접 없음") {
    parts.push(note);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
};

// ─── 모집단위 ───

/**
 * 대학별 본교 캠퍼스 코드.
 * 캠퍼스명에 "본교" → "서울" 이 들어간 쪽을 우선하고, 없으면 모집단위가
 * 가장 많은 캠퍼스로 본다. 모집단위 수만 보면 상명대처럼 분교(천안)가
 * 더 큰 대학에서 서울캠퍼스가 분교로 잡힌다. 규칙으로 안 되는 대학은
 * MAIN_CAMPUS_OVERRIDES 에 둔다.
 */
const MAIN_CAMPUS_OVERRIDES: Record<string, string> = {
  단국대학교: "DKU", // 죽전캠퍼스가 본교
  경기대학교: "KGU", // 수원캠퍼스가 본교
};

const mainCampusCode = (() => {
  const campuses = new Map<
    string,
    Map<string, { campus: string; count: number }>
  >();
  for (const unit of units) {
    const byCode = campuses.get(unit.university) ?? new Map();
    const entry = byCode.get(unit.universityCode) ?? {
      campus: unit.campus ?? "",
      count: 0,
    };
    entry.count += 1;
    byCode.set(unit.universityCode, entry);
    campuses.set(unit.university, byCode);
  }
  const priority = (campus: string): number => {
    if (campus.includes("본교")) {
      return 2;
    }
    return campus.includes("서울") ? 1 : 0;
  };
  const result = new Map<string, string>(Object.entries(MAIN_CAMPUS_OVERRIDES));
  for (const [university, byCode] of campuses) {
    if (result.has(university)) {
      continue;
    }
    const [main] = [...byCode.entries()].sort(
      (a, b) =>
        priority(b[1].campus) - priority(a[1].campus) || b[1].count - a[1].count
    );
    result.set(university, main[0]);
  }
  return result;
})();

const isGeneralTrack = (admissionType: string | undefined): boolean =>
  GENERAL_TRACK_PATTERN.test(admissionType ?? "") &&
  !SPECIAL_TRACK_PATTERN.test(admissionType ?? "");

interface Candidate {
  unit: SourceUnit;
  plan: JeongsiAdmissionPlan;
  converted: ConvertedFormula;
}

const toCandidate = (unit: SourceUnit): Outcome<Candidate> => {
  if (unit.unitStatus === "2027 미모집") {
    return fail(REASON.notRecruiting);
  }
  const { group } = unit;
  if (group !== "가" && group !== "나" && group !== "다") {
    return fail(REASON.groupUnknown);
  }
  if (!isGeneralTrack(unit.admissionType)) {
    return fail(REASON.specialTrack);
  }
  const suneungWeight = toNumber(unit.selectionWeights?.suneung);
  if (suneungWeight === null || suneungWeight < MIN_SUNEUNG_WEIGHT) {
    return fail(REASON.suneungWeight);
  }
  const formula = formulaById.get(unit.formulaId ?? "");
  if (!formula) {
    return fail(REASON.formulaMissing);
  }
  const converted = convertFormula(formula, unit.track, unit.department);
  if (!converted.ok) {
    return fail(converted.reason);
  }
  // 원문 데이터만 쓴다. 전국 최고점·환산 만점이 원문에 없으면 그 값을
  // 추정해 환산점수를 만들지 않고 모집단위를 뺀다(사용자 결정 2026-11-04:
  // "원문 데이터는 없으면 진짜 없는 것").
  if (converted.value.confidence === "estimated") {
    return fail(REASON.estimatedMax);
  }
  const quota = toNumber(
    unit.quotas.find((entry) => entry.year === ADMISSION_YEAR)?.initialQuota
  );
  if (quota === null || quota <= 0 || !Number.isInteger(quota)) {
    return fail(REASON.quota);
  }
  // 수시 이월을 반영한 최종 모집인원. 원문이 "발표전"이면 없다(스나이핑 신호, specs/014).
  const finalQuota = toNumber(
    unit.quotas.find((entry) => entry.year === ADMISSION_YEAR)?.finalQuota
  );
  const category = resolveCategory(unit.department);
  if (!category) {
    return fail(REASON.category);
  }
  // 사용자 결정(2026-12-13): 신학·기독교·불교 같은 종교 계열 학과는 추천하지 않는다.
  if (RELIGION_CATEGORIES.has(category)) {
    return fail(REASON.religion);
  }
  // 최근 두 입결 학년도의 경쟁률·충원율(원문). 스나이핑 우선순위 신호에만 쓴다.
  const recentCompetitions = ([2025, 2026] as const).flatMap((year) => {
    const row = pickRow(
      competitionsByUnit.get(`${unit.unitId}|${year}`) ?? [],
      unit
    );
    const competitionRate = toNumber(row?.competitionRate);
    const additionalPassRate = toNumber(row?.additionalPassRate);
    if (competitionRate === null && additionalPassRate === null) {
      return [];
    }
    return [
      {
        year,
        ...(competitionRate !== null ? { competitionRate } : {}),
        ...(additionalPassRate !== null ? { additionalPassRate } : {}),
      },
    ];
  });

  const isMain = mainCampusCode.get(unit.university) === unit.universityCode;
  const campus = isMain ? undefined : unit.campus;
  const universityKey = campus
    ? `${unit.university}(${campus})`
    : unit.university;

  const plan: JeongsiAdmissionPlan = {
    id: `${universityKey}-${unit.department}-${group}`,
    admissionYear: ADMISSION_YEAR,
    university: unit.university,
    ...(campus ? { campus } : {}),
    department: unit.department,
    category,
    region: unit.region,
    group,
    quota,
    ...(finalQuota !== null && finalQuota > 0 && Number.isInteger(finalQuota)
      ? { finalQuota }
      : {}),
    ...(recentCompetitions.length > 0 ? { recentCompetitions } : {}),
    ...(unit.admissionType ? { admissionType: unit.admissionType } : {}),
    ...(suneungWeight < 100 ? { suneungWeight } : {}),
    ...(selectionNoteOf(unit) ? { selectionNote: selectionNoteOf(unit) } : {}),
    ...(admissionsUrlByCode.get(unit.universityCode)
      ? { admissionsUrl: admissionsUrlByCode.get(unit.universityCode) }
      : {}),
    ...(guidePagesOf(unit) ? { guidePages: guidePagesOf(unit) } : {}),
    ...(converted.value.statedRatios
      ? { statedRatios: converted.value.statedRatios }
      : {}),
    ...(converted.value.sharesEstimated
      ? { areaSharesEstimated: true as const }
      : {}),
    formula: converted.value.formula,
    ...(converted.value.restrictions
      ? { restrictions: converted.value.restrictions }
      : {}),
  };
  return ok({ unit, plan, converted: converted.value });
};

/** 같은 대학·학과·군에 일반전형이 둘 이상이면 전형명을 붙여 구분한다 */
const disambiguate = (candidates: Candidate[]): Candidate[] => {
  const byId = groupBy(candidates, (candidate) => candidate.plan.id);
  return candidates.map((candidate) => {
    if ((byId.get(candidate.plan.id) ?? []).length === 1) {
      return candidate;
    }
    const department = `${candidate.unit.department} (${candidate.unit.admissionType})`;
    const universityKey = candidate.plan.campus
      ? `${candidate.plan.university}(${candidate.plan.campus})`
      : candidate.plan.university;
    return {
      ...candidate,
      plan: {
        ...candidate.plan,
        department,
        id: `${universityKey}-${department}-${candidate.plan.group}`,
      },
    };
  });
};

// ─── 일관성 검증 ───
//
// 같은 학년도에 백분위 컷과 환산점수 컷이 모두 공시된 모집단위에서,
// 백분위 컷 수준의 가상 학생을 변환한 환산식에 넣어 환산점수 컷과
// 비교한다. 컷 학생의 영역별 편차가 있어 정확히 같지는 않지만,
// 정규화 분모·배율을 잘못 읽으면 수십 % 단위로 벌어지므로 해석 오류를
// 잡아낼 수 있다.

const standardAt = (percentile: number, kind: "main" | "inquiry"): number => {
  const top =
    kind === "main"
      ? ESTIMATED_STANDARD_MAX.main
      : ESTIMATED_STANDARD_MAX.inquiry;
  let score = top;
  for (let p = 100; p > percentile; p -= 1) {
    const slope = slopeAt(p - 1);
    score -= kind === "main" ? slope.main : slope.inquiry;
  }
  return score;
};

/**
 * 일관성 검증용 가상 학생의 영어 등급을 고르는 표(등급 구간 중앙 백분위).
 * 원문 값이 아니므로 서비스 데이터·엔진에는 쓰지 않고, 이 검증 보고에만 쓴다.
 */
/**
 * 일관성 검증용 가상 학생의 백분위 → 표준점수 기울기(구간 하한 이상).
 * 원문 값이 아니므로 서비스 데이터·엔진에는 쓰지 않고, 이 검증 보고에만 쓴다.
 */
const VALIDATION_SLOPES: {
  minPercentile: number;
  main: number;
  inquiry: number;
}[] = [
  { minPercentile: 99, main: 5.0, inquiry: 2.0 },
  { minPercentile: 98, main: 3.0, inquiry: 2.0 },
  { minPercentile: 95, main: 2.0, inquiry: 1.0 },
  { minPercentile: 94, main: 1.0, inquiry: 1.0 },
  { minPercentile: 92, main: 1.5, inquiry: 1.0 },
  { minPercentile: 90, main: 1.0, inquiry: 0.5 },
  { minPercentile: 85, main: 1.0, inquiry: 0.67 },
  { minPercentile: 80, main: 0.8, inquiry: 0.4 },
  { minPercentile: 60, main: 0.6, inquiry: 0.4 },
  { minPercentile: 0, main: 0.6, inquiry: 0.3 },
];

const slopeAt = (percentile: number) =>
  VALIDATION_SLOPES.find((band) => percentile >= band.minPercentile) ??
  VALIDATION_SLOPES[VALIDATION_SLOPES.length - 1];

const VALIDATION_GRADE_PERCENTILE: Record<SuneungGrade, number> = {
  1: 98,
  2: 92.5,
  3: 83,
  4: 68.5,
  5: 50,
  6: 31.5,
  7: 17,
  8: 7,
  9: 2,
};

const gradeAt = (percentile: number): SuneungGrade =>
  GRADES.reduce((best, grade) =>
    Math.abs(VALIDATION_GRADE_PERCENTILE[grade] - percentile) <
    Math.abs(VALIDATION_GRADE_PERCENTILE[best] - percentile)
      ? grade
      : best
  );

const syntheticScore = (percentile: number): SuneungScore => {
  const p = Math.round(percentile);
  const main = { standardScore: standardAt(p, "main"), percentile: p };
  const inquiry = { standardScore: standardAt(p, "inquiry"), percentile: p };
  return {
    examYear: 2026,
    korean: { ...main, elective: "언어와매체" },
    math: { ...main, elective: "확률과통계" },
    english: { grade: gradeAt(p) },
    inquiry1: { ...inquiry, subject: "생활과윤리" },
    inquiry2: { ...inquiry, subject: "사회문화" },
    history: { grade: 1 },
  };
};

interface ConsistencySample {
  planId: string;
  year: number;
  family: DenominatorFamily;
  percentileCut: number;
  convertedCut: number;
  simulated: number;
  deviationPercent: number;
}

const checkConsistency = (candidate: Candidate): ConsistencySample[] => {
  const samples: ConsistencySample[] = [];
  for (const year of RESULT_YEARS) {
    const rows =
      resultScoresByUnit.get(`${candidate.unit.unitId}|${year}`) ?? [];
    const percentile = pickRow(
      rows.filter((row) => isPercentileRow(row)),
      candidate.unit
    );
    const score = pickRow(
      rows.filter(
        (row) =>
          row.scoreType === "환산점수" &&
          toNumber(row.scaleMax) === candidate.plan.formula.totalScore
      ),
      candidate.unit
    );
    const percentileCut = toNumber(percentile?.cut70);
    const convertedCut = toNumber(score?.cut70);
    if (percentileCut === null || convertedCut === null || convertedCut <= 0) {
      continue;
    }
    const simulated = convertScore(
      syntheticScore(percentileCut),
      candidate.plan.formula
    ).convertedScore;
    samples.push({
      planId: candidate.plan.id,
      year,
      family: candidate.converted.family,
      percentileCut,
      convertedCut,
      simulated: round3(simulated),
      deviationPercent: round3(
        ((simulated - convertedCut) / convertedCut) * 100
      ),
    });
  }
  return samples;
};

const median = (values: number[]): number => {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

// ─── 실행 ───

const countBy = <T>(
  entries: T[],
  keyOf: (entry: T) => string
): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    const key = keyOf(entry);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
};

// ─── 비교하지 못한 일반전형 모집단위 (서비스용) ───

/**
 * 제외 사유 → 리포트 사유. 일반전형으로 2027 에 모집하는 가·나·다군 모집단위만 남긴다.
 * 특별전형·2027 미모집·군 외·학과 분류 매칭 실패는 학생이 지원을 견줄 대상이 아니거나
 * 희망 학과와 이을 수 없어 싣지 않는다.
 */
const SERVICE_EXCLUDED_REASON: Partial<Record<ReasonText, NotComparedReason>> =
  {
    [REASON.suneungWeight]: "suneungWeightLow",
    [REASON.formulaMissing]: "formulaUnsupported",
    [REASON.areaRule]: "formulaUnsupported",
    [REASON.metric]: "formulaUnsupported",
    [REASON.totalScore]: "formulaUnsupported",
    [REASON.baseConstant]: "formulaUnsupported",
    [REASON.rankText]: "formulaUnsupported",
    [REASON.commonDenominator]: "formulaUnsupported",
    [REASON.denominator]: "formulaUnsupported",
    [REASON.ratioSum]: "formulaUnsupported",
    [REASON.englishTable]: "formulaUnsupported",
    [REASON.englishScale]: "formulaUnsupported",
    [REASON.englishMode]: "formulaUnsupported",
    [REASON.historyMode]: "formulaUnsupported",
    [REASON.inquiryCombine]: "formulaUnsupported",
    [REASON.convertedTable]: "formulaUnsupported",
    [REASON.convertedTableSplitMax]: "formulaUnsupported",
    [REASON.bonus]: "formulaUnsupported",
    [REASON.mathRestriction]: "formulaUnsupported",
    [REASON.inquiryRestriction]: "formulaUnsupported",
    [REASON.estimatedMax]: "maxScoreUnpublished",
    [REASON.quota]: "quotaUnpublished",
    [REASON.noResults]: "noPublicResults",
  };

const buildServiceExcludedUnits = (
  excluded: { unitId: string; reason: string }[]
): ExcludedUnit[] => {
  const unitById = new Map(units.map((unit) => [unit.unitId, unit]));
  const seen = new Set<string>();
  const entries: ExcludedUnit[] = [];
  for (const { unitId, reason } of excluded) {
    const mapped = SERVICE_EXCLUDED_REASON[reason as ReasonText];
    const unit = unitById.get(unitId);
    if (!mapped || !unit) continue;
    const { group } = unit;
    if (group !== "가" && group !== "나" && group !== "다") continue;
    if (!isGeneralTrack(unit.admissionType)) continue;
    const category = resolveCategory(unit.department);
    if (!category) continue;
    // 공개 입결이 없는 곳 중 원문 상태가 "신설"이면 신설로 밝힌다
    const finalReason: NotComparedReason =
      mapped === "noPublicResults" && unit.unitStatus === "신설"
        ? "newUnit"
        : mapped;
    const isMain = mainCampusCode.get(unit.university) === unit.universityCode;
    const campus = isMain ? undefined : unit.campus;
    const key = `${unit.university}|${campus ?? ""}|${unit.department}|${group}|${finalReason}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // 환산식을 못 옮겨도 백분위 입결은 대학 환산식 없이 비교할 수 있다(컨설턴트 피드백 2026-12-09)
    // 2027 모집인원이 없거나 0명인 곳은 모집 여부를 알 수 없어 비교하지 않는다
    const percentileCuts = (
      finalReason === "quotaUnpublished" ? [] : collectPercentileRows(unit)
    ).flatMap(({ year, row }) => {
      const cut70 = toNumber(row.cut70);
      return ENGINE_RESULT_YEARS.includes(year) &&
        row.group === group &&
        cut70 !== null
        ? [{ year, cut70 }]
        : [];
    });
    entries.push({
      university: unit.university,
      ...(campus ? { campus } : {}),
      department: unit.department,
      category,
      group,
      reason: finalReason,
      ...(percentileCuts.length > 0 ? { percentileCuts } : {}),
    });
  }
  return entries.sort(
    (a, b) =>
      a.university.localeCompare(b.university) ||
      a.department.localeCompare(b.department) ||
      a.group.localeCompare(b.group)
  );
};

const main = (): void => {
  const excluded: {
    unitId: string;
    university: string;
    department: string;
    reason: string;
  }[] = [];
  const acceptedCandidates: Candidate[] = [];

  for (const unit of units) {
    const candidate = toCandidate(unit);
    if (candidate.ok) {
      acceptedCandidates.push(candidate.value);
      continue;
    }
    excluded.push({
      unitId: unit.unitId,
      university: unit.university,
      department: unit.department,
      reason: candidate.reason,
    });
  }

  // 🔴 쓸 수 있는 입결이 없는 모집단위는 시행계획에서 뺀다. 추천 근거가 되는
  // 컷이 없는 대학을 학생에게 보여주지 않는다(specs/013 §6.1).
  const candidates: Candidate[] = [];
  const results: JeongsiResultEntry[] = [];
  const plansWithoutResults: JeongsiAdmissionPlan[] = [];
  for (const accepted of disambiguate(acceptedCandidates)) {
    const { entries, formulaChangedYears } = buildResults(
      accepted.unit,
      accepted.plan,
      accepted.converted
    );
    const candidate: Candidate =
      formulaChangedYears.length > 0
        ? { ...accepted, plan: { ...accepted.plan, formulaChangedYears } }
        : accepted;
    if (entries.length === 0) {
      excluded.push({
        unitId: candidate.unit.unitId,
        university: candidate.unit.university,
        department: candidate.unit.department,
        reason: REASON.noResults,
      });
      plansWithoutResults.push(candidate.plan);
      continue;
    }
    candidates.push(candidate);
    results.push(...entries);
  }
  const plans = candidates.map((candidate) => candidate.plan);

  const planIds = new Set(plans.map((plan) => plan.id));
  if (planIds.size !== plans.length) {
    throw new Error("시행계획 id 가 중복되었습니다.");
  }

  const planErrors = validateAdmissionPlans(plans).errors;
  const resultErrors = validateAdmissionResults(results).errors;
  if (planErrors.length > 0 || resultErrors.length > 0) {
    console.error([...planErrors, ...resultErrors].join("\n"));
    throw new Error("엔진 스키마 검증에 실패했습니다.");
  }

  const samples = candidates.flatMap(checkConsistency);
  const deviationByFamily = Object.fromEntries(
    (["percentile", "fixed200", "highest", "weighted"] as const).map(
      (family) => {
        const values = samples
          .filter((sample) => sample.family === family)
          .map((sample) => Math.abs(sample.deviationPercent));
        return [
          family,
          {
            samples: values.length,
            medianAbsDeviationPercent: round3(median(values)),
          },
        ];
      }
    )
  );
  const deviationByUniversity = Object.fromEntries(
    [...groupBy(samples, (sample) => sample.planId.split("-")[0]).entries()]
      .map(([university, entries]) => {
        const deviations = entries.map((entry) => entry.deviationPercent);
        return [
          university,
          {
            family: entries[0].family,
            samples: entries.length,
            medianDeviationPercent: round3(median(deviations)),
          },
        ] as const;
      })
      .sort(
        (a, b) =>
          Math.abs(b[1].medianDeviationPercent) -
          Math.abs(a[1].medianDeviationPercent)
      )
  );
  const warnings = samples
    .filter(
      (sample) => Math.abs(sample.deviationPercent) >= CONSISTENCY_WARN_RATIO
    )
    .sort(
      (a, b) => Math.abs(b.deviationPercent) - Math.abs(a.deviationPercent)
    );

  const plansWithResults = new Set(results.map((entry) => entry.planKey));
  const unresolvedDepartments = countBy(
    excluded.filter((entry) => entry.reason === REASON.category),
    (entry) => entry.department
  );

  const report = {
    generatedAt: new Date().toISOString().slice(0, 10),
    summary: {
      sourceUnits: units.length,
      plans: plans.length,
      plansWithResults: plansWithResults.size,
      plansWithoutResults: plans.length - plansWithResults.size,
      results: results.length,
      excluded: excluded.length,
    },
    plansByGroup: countBy(plans, (plan) => plan.group),
    plansByRegion: countBy(plans, (plan) => plan.region),
    plansByMetric: countBy(plans, (plan) =>
      Object.values(plan.formula.metric).join("/")
    ),
    plansByFamily: countBy(
      candidates,
      (candidate) => candidate.converted.family
    ),
    plansByConfidence: countBy(
      candidates,
      (candidate) => candidate.converted.confidence
    ),
    resultsByMetric: countBy(results, (entry) => entry.cut70?.metric ?? "none"),
    universities: new Set(plans.map((plan) => plan.university)).size,
    excludedByReason: countBy(excluded, (entry) => entry.reason),
    consistency: {
      description:
        "백분위 70%컷 수준 가상 학생의 환산점수 vs 공시 환산점수 70%컷. 컷 학생의 영역 편차가 있어 0 이 되지는 않는다.",
      byFamily: deviationByFamily,
      byUniversity: deviationByUniversity,
      warnThresholdPercent: CONSISTENCY_WARN_RATIO,
      warnings: warnings.slice(0, 50),
    },
    unresolvedDepartments,
    excludedUnits: excluded,
  };

  const writeJson = (filePath: string, value: unknown): void =>
    writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf-8");

  const excludedUnits = buildServiceExcludedUnits(excluded);

  writeJson(path.join(DATA_DIR, "admission-plans-2027.json"), plans);
  writeJson(path.join(DATA_DIR, "admission-results.json"), results);
  writeJson(path.join(SOURCE_DIR, "engine-conversion-report.json"), report);
  // 서비스가 읽는다. 희망 학과와 같은 분류인데 비교하지 못한 곳을 리포트가 사유와 함께 밝힌다.
  writeJson(path.join(DATA_DIR, "excluded-units-2027.json"), excludedUnits);
  // 서비스에는 쓰지 않는다. 환산식 해석 회귀 테스트(공식 계산예시)만 읽는다.
  writeJson(
    path.join(SOURCE_DIR, "plans-without-results.json"),
    plansWithoutResults
  );

  console.log(
    JSON.stringify(
      {
        ...report.summary,
        plansByFamily: report.plansByFamily,
        excludedByReason: report.excludedByReason,
        consistency: deviationByFamily,
      },
      null,
      2
    )
  );
};

main();
