// ============================================================
// 정시 입력 폼 선택지 상수
//
// libs/jeongsi/types.ts 의 유니온 타입을 런타임 배열로 옮긴 것.
// `satisfies readonly T[]` 로 타입과 배열이 어긋나면 컴파일 에러가 난다.
// ============================================================

import type {
  ApplyPriority,
  ExamYear,
  InquirySubject,
  KoreanElective,
  MathElective,
  PreferredRegion,
  RiskAppetite,
  ScienceInquirySubject,
  SocialInquirySubject,
  StudentGender,
  SuneungGrade,
  TargetScope,
} from "@/libs/jeongsi/types";

/** 수능 응시연도. 현재는 2026년(2027학년도 정시) 단일 */
export const EXAM_YEAR_OPTIONS = [2026] as const satisfies readonly ExamYear[];

export const DEFAULT_EXAM_YEAR: ExamYear = 2026;

export const KOREAN_ELECTIVE_OPTIONS = [
  "화법과작문",
  "언어와매체",
] as const satisfies readonly KoreanElective[];

export const MATH_ELECTIVE_OPTIONS = [
  "확률과통계",
  "미적분",
  "기하",
] as const satisfies readonly MathElective[];

export const SOCIAL_INQUIRY_OPTIONS = [
  "생활과윤리",
  "윤리와사상",
  "한국지리",
  "세계지리",
  "동아시아사",
  "세계사",
  "경제",
  "정치와법",
  "사회문화",
] as const satisfies readonly SocialInquirySubject[];

export const SCIENCE_INQUIRY_OPTIONS = [
  "물리학I",
  "화학I",
  "생명과학I",
  "지구과학I",
  "물리학II",
  "화학II",
  "생명과학II",
  "지구과학II",
] as const satisfies readonly ScienceInquirySubject[];

export const INQUIRY_SUBJECT_OPTIONS = [
  ...SOCIAL_INQUIRY_OPTIONS,
  ...SCIENCE_INQUIRY_OPTIONS,
] as const satisfies readonly InquirySubject[];

/** 학생 성별 선택지 (값 → 화면 라벨) */
export const STUDENT_GENDER_OPTIONS = [
  "male",
  "female",
] as const satisfies readonly StudentGender[];

export const STUDENT_GENDER_LABEL: Record<StudentGender, string> = {
  male: "남학생",
  female: "여학생",
};

export const RISK_APPETITE_OPTIONS = [
  "안정",
  "균형",
  "공격",
] as const satisfies readonly RiskAppetite[];

/** 지원 기준 — 대학을 먼저 볼지 학과를 먼저 볼지 */
export const APPLY_PRIORITY_OPTIONS = [
  "university",
  "major",
] as const satisfies readonly ApplyPriority[];

export const APPLY_PRIORITY_LABEL: Record<ApplyPriority, string> = {
  university: "대학 우선",
  major: "학과 우선",
};

/** 선호 지역 */
export const PREFERRED_REGION_OPTIONS = [
  "전국",
  "수도권",
  "서울",
] as const satisfies readonly PreferredRegion[];

/** 희망 범위 — 후보가 모자랄 때 어디까지 넓혀도 되는지 */
export const TARGET_SCOPE_OPTIONS = [
  "exact",
  "related",
  "broad",
] as const satisfies readonly TargetScope[];

/** 지원 성향별 설명. 선택 버튼 아래 보조 문구로 사용 */
export const RISK_APPETITE_DESCRIPTION: Record<RiskAppetite, string> = {
  안정: "합격 확률을 최우선으로 조합합니다.",
  균형: "안정과 소신을 고르게 섞습니다.",
  공격: "소신 지원 비중을 높게 잡습니다.",
};

/**
 * 다군 특성 안내. 값은 admission-plans-2027.json 의 2026 경쟁률·충원율 중앙값
 * (2026-12-09 집계). shortcut: 하드코딩, 데이터 갱신 시 다시 집계해 고칠 것.
 */
export const GROUP_DA_NOTE =
  "다군은 모집단위가 가·나군의 절반 수준이고 경쟁률이 높습니다(2026 경쟁률 중앙값 다군 8.2 대 1, 가·나군 약 6 대 1). 가·나군 합격자가 빠져나가 추가합격도 많습니다(충원율 중앙값 다군 117%, 가·나군 약 63%).";

// ─── 점수 입력 범위 ───

/** 국어·수학 표준점수 상한 */
export const MAX_MAIN_STANDARD_SCORE = 150;

/** 탐구 표준점수 상한 */
export const MAX_INQUIRY_STANDARD_SCORE = 100;

export const MAX_PERCENTILE = 100;

/** 원점수 만점 (선택 입력). 국어·수학은 공통 + 선택과목 */
export const MAX_RAW_SCORE = {
  koreanCommon: 76,
  koreanElective: 24,
  mathCommon: 74,
  mathElective: 26,
  english: 100,
  inquiry: 50,
} as const;

/** 수능 등급 1~9. 영어·한국사 선택지와 검증이 공유하는 단일 출처 */
export const SUNEUNG_GRADE_OPTIONS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9,
] as const satisfies readonly SuneungGrade[];

export const [MIN_GRADE] = SUNEUNG_GRADE_OPTIONS;

export const MAX_GRADE =
  SUNEUNG_GRADE_OPTIONS[SUNEUNG_GRADE_OPTIONS.length - 1];

/**
 * 표준점수와 백분위의 정합성 경고 기준 (백분위 포인트).
 *
 * 표준점수 분포를 정규분포로 보고 기대 백분위를 추정한 뒤,
 * 실제 입력 백분위와 이 값 이상 벌어지면 입력 실수일 가능성이 높다고
 * 보고 경고만 띄운다. (제출을 차단하지는 않는다)
 */
export const SCORE_MISMATCH_WARNING_THRESHOLD = 20;

/** 국어·수학 표준점수 분포 (평균 100, 표준편차 20) */
export const MAIN_SCORE_DISTRIBUTION = { mean: 100, deviation: 20 } as const;

/** 탐구 표준점수 분포 (평균 50, 표준편차 10) */
export const INQUIRY_SCORE_DISTRIBUTION = { mean: 50, deviation: 10 } as const;
