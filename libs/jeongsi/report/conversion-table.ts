// ============================================================
// 대학별 환산점수에 쓴 탐구 변환표 표기
//
// 변환표준점수를 쓰는 대학은 학생의 탐구 백분위를 대학이 공개한 변환표로
// 바꿔 환산한다. 그해 표는 수능 성적 발표 뒤에 나오므로, 앞선 학년도 표로
// 계산한 값은 추정치라고 밝힌다. 표의 학년도나 출처를 모르면 확인이 필요하다고 적는다.
// ============================================================

import {
  convertedTableFor,
  toConvertedStandard,
} from "../engine/convert-score.ts";

import type { ConversionTableInfo } from "../report-types.ts";
import type { JeongsiAdmissionPlan, SuneungScore } from "../types.ts";

/** 변환표 상태 문구 */
export const CONVERSION_TABLE_LABEL = {
  unknown: "환산점수 확인 필요",
  previousYear: "전년도 변환표 적용 추정치",
} as const;

const labelOf = (
  tableYear: number | undefined,
  admissionYear: number
): string => {
  if (tableYear === undefined) return CONVERSION_TABLE_LABEL.unknown;
  if (tableYear === admissionYear - 1)
    return CONVERSION_TABLE_LABEL.previousYear;
  if (tableYear < admissionYear) return `${tableYear}학년도 변환표 적용 추정치`;
  return `${tableYear}학년도 변환표 적용`;
};

/**
 * 이 대학 환산에 쓴 변환표의 학년도, 출처, 학생 과목별 백분위와 변환점수.
 * 탐구를 변환표준점수로 반영하지 않는 대학이면 null.
 */
export const describeConversionTable = (
  plan: Pick<JeongsiAdmissionPlan, "formula" | "admissionYear">,
  score: SuneungScore
): ConversionTableInfo | null => {
  const { formula } = plan;
  if (formula.metric.inquiry !== "convertedStandard") return null;
  const source = formula.convertedStandardTableSource;
  const label = labelOf(source?.year, plan.admissionYear);

  return {
    label,
    estimated: source === undefined || source.year < plan.admissionYear,
    ...(source ? { year: source.year } : {}),
    ...(source?.scope ? { scope: source.scope } : {}),
    ...(source?.doc ? { doc: source.doc } : {}),
    ...(source?.url ? { url: source.url } : {}),
    rows: [score.inquiry1, score.inquiry2].map((inquiry) => {
      const table = convertedTableFor(formula, inquiry.subject);
      return {
        subject: inquiry.subject,
        percentile: inquiry.percentile,
        converted: table
          ? toConvertedStandard(table, inquiry.percentile)
          : null,
      };
    }),
  };
};
