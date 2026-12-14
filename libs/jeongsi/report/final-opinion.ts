/**
 * 마지막 PART — 담당 컨설턴트 종합 의견과 최종 지원 우선순위 (컨설턴트 요청 2026-12-13).
 *
 * 모든 문장은 엔진 판정 값으로 코드가 쓴다. 앞 PART 의 추천 목록, 대표 조합,
 * 추가 검토 대상과 같은 값을 쓰므로 페이지 사이에 판정이 어긋나지 않는다.
 */
import { fitKindOf } from "../engine/analyze.ts";
import { isSmallQuota } from "../engine/classify.ts";
import type { DepartmentFitKind } from "../engine/analyze.ts";
import type {
  FinalPriorityChoice,
  FinalPriorityRow,
  JeongsiFinalOpinionSection,
} from "../report-types.ts";
import type {
  AdmissionGroup,
  AdmissionTier,
  JeongsiAnalysis,
  PlanEvaluation,
} from "../types.ts";

import { formatSignedGap, isSameAsCut, gapValueOf } from "./cut-format.ts";

const GROUPS: AdmissionGroup[] = ["가", "나", "다"];

type ListedTier = Exclude<AdmissionTier, "지원불가">;

const SAFETY_ORDER: ListedTier[] = ["상향", "소신", "적정", "안정"];

const FIT_KIND_TEXT: Record<DepartmentFitKind, string> = {
  exact: "희망 전공과 직접 일치하는 학과",
  similar: "희망 전공과 가까운 유사 전공",
  sameField: "계열만 같은 다른 전공",
  open: "입학 뒤 전공을 고르는 자유전공",
  other: "관심 분야 밖의 전공",
};

/** 0곳인 항목은 빼고 "A가 3곳, B이 1곳"처럼 잇는다. 학과로 끝나면 "가", 전공으로 끝나면 "이" */
const countList = (entries: [string, number][], subject = true): string =>
  entries
    .filter(([, count]) => count > 0)
    .map(
      ([label, count]) =>
        `${label}${subject ? (label.endsWith("학과") ? "가" : "이") : ""} ${count}곳`
    )
    .join(", ");

const nameOf = (evaluation: PlanEvaluation): string =>
  `${evaluation.plan.university} ${evaluation.plan.department}`;

/** 격차 표기는 목록, 상세와 같은 함수로 쓴다(환산점수 점, 백분위 점). 입결이 없으면 null */
const gapTextOf = (evaluation: PlanEvaluation): string | null => {
  const gap = gapValueOf(evaluation);
  if (!gap) return null;
  return isSameAsCut(gap)
    ? "기준컷과 같은 점수"
    : `기준컷 대비 ${formatSignedGap(gap)}`;
};

/** "(기준컷 대비 …)" 꼬리. 격차가 없으면 붙이지 않는다 */
const gapNoteOf = (evaluation: PlanEvaluation): string => {
  const text = gapTextOf(evaluation);
  return text ? `(${text})` : "";
};

const toChoice = (evaluation: PlanEvaluation): FinalPriorityChoice => ({
  university: evaluation.plan.university,
  department: evaluation.plan.department,
  tier: evaluation.tier as ListedTier,
});

const tierCountText = (evaluations: PlanEvaluation[]): string =>
  (["소신", "적정", "안정"] as const)
    .map((tier) => ({
      tier,
      count: evaluations.filter((evaluation) => evaluation.tier === tier)
        .length,
    }))
    .filter(({ count }) => count > 0)
    .map(({ tier, count }) => `${tier} ${count}장`)
    .join(", ");

/**
 * 군의 2순위. 목록의 같은 군 후보 중 1순위들이 쓴 대학을 뺀 곳에서, 1순위와 같은
 * 구분을 먼저, 없으면 더 안전한 구분, 그래도 없으면 남은 곳을 목록 순서대로 고른다.
 */
const pickSecond = (
  group: AdmissionGroup,
  first: PlanEvaluation | null,
  listed: PlanEvaluation[],
  firstUniversities: Set<string>
): PlanEvaluation | null => {
  const others = listed.filter(
    (evaluation) =>
      evaluation.plan.group === group &&
      evaluation.plan.id !== first?.plan.id &&
      !firstUniversities.has(evaluation.plan.university)
  );
  if (!first) return others[0] ?? null;
  const rank = (evaluation: PlanEvaluation): number =>
    SAFETY_ORDER.indexOf(evaluation.tier as ListedTier);
  // 같은 구분 → 더 안전한 구분 → 남은 곳 중 가장 덜 위험한 구분 순
  return (
    others.find((evaluation) => evaluation.tier === first.tier) ??
    others.find((evaluation) => rank(evaluation) > rank(first)) ??
    [...others].sort((a, b) => rank(b) - rank(a))[0] ??
    null
  );
};

const composePriorityNote = (
  first: PlanEvaluation | null,
  second: PlanEvaluation | null,
  analysis: JeongsiAnalysis
): string => {
  if (!first) {
    return "이 군에는 추천 범위에 드는 곳이 없어 원서를 두지 않았습니다.";
  }
  const kind = fitKindOf(first.plan, analysis.input.preference);
  const firstGap = gapTextOf(first);
  const gapClause = firstGap
    ? `${firstGap}${firstGap.endsWith("점수") ? "로" : "으로"} `
    : "";
  const firstSentence = `1순위는 ${FIT_KIND_TEXT[kind]}이고, ${gapClause}${first.tier}입니다.`;
  if (!second) {
    return `${firstSentence} 이 군에는 목록에 바꿀 다른 후보가 없습니다.`;
  }
  const secondText = `${nameOf(second)}${gapNoteOf(second)}`;
  if (second.tier === first.tier) {
    return `${firstSentence} 같은 ${first.tier} 구분에서 바꾼다면 2순위는 ${secondText}입니다.`;
  }
  // 방향은 구분 순서로 정한다. "받친다"는 더 안전해질 때만 쓴다
  // (실측 2026-12-13: 소신으로 바꾸는 경우에도 "결과를 받치고"라고 썼다).
  const safer =
    SAFETY_ORDER.indexOf(second.tier as ListedTier) >
    SAFETY_ORDER.indexOf(first.tier as ListedTier);
  return safer
    ? `${firstSentence} 구분을 ${second.tier}으로 바꿔 더 안전하게 두고 싶다면 2순위는 ${secondText}입니다.`
    : `${firstSentence} 이 군의 다른 후보는 모두 더 위험한 구분이라, 2순위로 둔다면 ${second.tier} 구분인 ${secondText}이고 지금보다 위험한 원서가 됩니다.`;
};

const composeChecks = (
  firsts: PlanEvaluation[],
  hasSafetyReview: boolean
): string[] => {
  const checks: string[] = [];
  const small = firsts.filter(({ plan }) => isSmallQuota(plan.quota));
  if (small.length > 0) {
    checks.push(
      `모집인원이 적은 곳: ${small.map((evaluation) => `${nameOf(evaluation)}(${evaluation.plan.quota}명)`).join(", ")}. 합격선이 해마다 크게 움직일 수 있으니, 접수 마감 전 경쟁률을 꼭 함께 보시기 바랍니다.`
    );
  }
  const regrouped = firsts.filter(({ pastGroups }) => pastGroups.length > 0);
  if (regrouped.length > 0) {
    checks.push(
      `올해 모집군이 바뀐 곳: ${regrouped.map(nameOf).join(", ")}. 작년 합격선이 그대로 이어지지 않을 수 있다는 점을 감안해 주세요.`
    );
  }
  const nonSuneung = firsts.filter(
    ({ plan }) => plan.suneungWeight || plan.selectionNote
  );
  if (nonSuneung.length > 0) {
    checks.push(
      `수능 외 전형 요소가 있는 곳: ${nonSuneung.map(nameOf).join(", ")}. 이 우선순위는 수능 성적만으로 본 조건부 판단입니다.`
    );
  }
  if (hasSafetyReview) {
    checks.push(
      "안정 원서가 필요하다고 판단되면 PART 2 끝의 '추가 비교: 안정 검토 후보'에서 전공을 확인한 뒤 한 장을 바꿔 넣는 방법이 있습니다."
    );
  }
  checks.push(
    "최종 모집인원(수시 이월 반영)과 전형 방법은 원서 접수 전에 대학 모집요강으로 다시 확인해 주세요.",
    "이 우선순위는 수능 성적과 공개된 입결로 낸 판단입니다. 올해 지원자 흐름에 따라 결과는 달라질 수 있습니다."
  );
  return checks;
};

/** 종합 의견과 최종 지원 우선순위. 추천 목록이나 조합이 비면 null */
export const composeFinalOpinion = (
  analysis: JeongsiAnalysis,
  title: string
): JeongsiFinalOpinionSection | null => {
  const listed = (["소신", "적정", "안정"] as const).flatMap(
    (tier) => analysis.recommendations[tier]
  );
  const combination =
    analysis.combinations.find((item) => item.recommended) ??
    analysis.combinations[0];
  if (listed.length === 0 || !combination) return null;

  const { preference } = analysis.input;
  const firstByGroup = GROUPS.map((group) => ({
    group,
    first: combination[group],
  }));
  const firsts = firstByGroup
    .map(({ first }) => first)
    .filter((first): first is PlanEvaluation => first !== null);
  const firstUniversities = new Set(
    firsts.map((first) => first.plan.university)
  );
  // 권하는 조합보다 구분 구성이 실제로 더 안전한 조합. 이름이 아니라 구분으로 고른다
  // (그런 조합이 없는데 "합격 우선형으로 바꾸라"고 쓰지 않는다).
  const safetyOf = (item: (typeof analysis.combinations)[number]): number =>
    GROUPS.reduce((total, group) => {
      const slot = item[group];
      return (
        total + (slot ? SAFETY_ORDER.indexOf(slot.tier as ListedTier) : -1)
      );
    }, 0);
  const [saferCombination] = analysis.combinations
    .filter((item) => safetyOf(item) > safetyOf(combination))
    .sort((a, b) => safetyOf(b) - safetyOf(a));

  const priorities: FinalPriorityRow[] = firstByGroup.map(
    ({ group, first }) => {
      const second = pickSecond(group, first, listed, firstUniversities);
      return {
        group,
        first: first ? toChoice(first) : null,
        second: second ? toChoice(second) : null,
        note: composePriorityNote(first, second, analysis),
      };
    }
  );

  const kinds = listed.map((evaluation) =>
    fitKindOf(evaluation.plan, preference)
  );
  const countOf = (kind: DepartmentFitKind): number =>
    kinds.filter((value) => value === kind).length;
  const universityCount = new Set(
    listed.map((evaluation) => evaluation.plan.university)
  ).size;
  const closest = listed.filter(
    (_evaluation, index) =>
      kinds[index] === "exact" || kinds[index] === "similar"
  );
  const targetText = [preference.target, ...(preference.interests ?? [])].join(
    ", "
  );

  const opinion: string[] = [
    `국어, 수학, 탐구 평균 백분위는 ${analysis.diagnosis.averagePercentile.toFixed(1)}입니다. 이 성적으로 기준컷과 비교해 지원을 검토할 수 있는 곳은 ${universityCount}개 대학 ${listed.length}개 모집단위이고, ${(
      ["소신", "적정", "안정"] as const
    )
      .map((tier) => `${tier} ${analysis.recommendations[tier].length}곳`)
      .join(", ")}입니다.${
      (analysis.sniping ?? []).length > 0
        ? ` PART 2의 상향 ${(analysis.sniping ?? []).length}곳은 결과를 노려 보는 시도라 이 수에 넣지 않았습니다.`
        : ""
    }`,
    preference.priority === "university"
      ? `지원 기준이 대학 우선이라 학과를 제한하지 않고 골랐습니다. 관심 분야(${targetText})와 ${countList(
          [
            ["직접 일치하는 학과", countOf("exact")],
            ["유사 전공", countOf("similar")],
            ["자유전공", countOf("open")],
            ["그 밖의 전공", countOf("sameField") + countOf("other")],
          ]
        )}입니다.`
      : countOf("exact") > 0
        ? `희망 전공(${targetText})과 ${countList([
            ["직접 일치하는 학과", countOf("exact")],
            ["유사 전공", countOf("similar")],
            ["계열만 같은 다른 전공", countOf("sameField")],
            ["입학 뒤 전공을 고르는 자유전공", countOf("open")],
          ])}입니다. 전공을 지키는 것이 우선이라면 직접 일치하는 학과부터 보시면 됩니다.`
        : `희망 전공(${targetText})과 직접 일치하는 학과는 이 성적으로 추천 범위에 드는 곳이 없었습니다. 그래서 가까운 전공부터 차례로 넓혀 ${countList(
            [
              ["유사 전공", countOf("similar")],
              ["계열만 같은 다른 전공", countOf("sameField")],
              ["입학 뒤 전공을 고르는 자유전공", countOf("open")],
            ],
            false
          )}을 골랐습니다.${
            closest.length > 0
              ? ` 전공을 최대한 지키고 싶으시다면 ${closest.map(nameOf).join(", ")} 쪽을 먼저 보시면 됩니다.`
              : ""
          }`,
    `원서는 ${combination.label} 조합을 1순위로 권해 드립니다. ${firstByGroup
      .filter(({ first }) => first !== null)
      .map(({ group, first }) => `${group}군 ${first ? nameOf(first) : ""}`)
      .join(", ")}로, ${tierCountText(firsts)} 구성입니다. ${
      combination.matchesRiskAllocation
        ? `선택하신 ${preference.risk} 성향의 기본 배분과 같은 구성입니다.`
        : `선택하신 ${preference.risk} 성향의 기본 배분을 그대로 채울 수는 없어, 가장 가까운 구성으로 잡았습니다.`
    }`,
    firsts.some((first) => first.tier === "안정")
      ? `안정 원서(${firsts
          .filter((first) => first.tier === "안정")
          .map(nameOf)
          .join(", ")})가 나머지 원서의 결과를 받쳐 주는 구성입니다.`
      : `${firsts.length === 3 ? "세 장" : `원서 ${firsts.length}장`} 가운데 안정 원서는 없습니다. ${firsts.length === 1 ? "이 원서의" : "모든 원서의"} 결과가 좋지 않을 수도 있다는 점은 미리 알고 계셔야 합니다.${
          analysis.safetyReview?.length
            ? ` 결과를 받쳐 줄 원서가 필요하시면 추가 검토 대상(${analysis.safetyReview
                .map((entry) => `${entry.university} ${entry.department}`)
                .join(
                  ", "
                )}) 가운데 한 곳을 넣는 방법을 함께 검토해 보시면 좋겠습니다.`
            : saferCombination
              ? ` 걱정이 크시다면 ${saferCombination.label} 조합으로 바꾸는 방법이 있습니다.`
              : ""
        }`,
  ];

  return {
    sectionId: "jeongsiFinalOpinion",
    title,
    opinion,
    priorities,
    checks: composeChecks(firsts, Boolean(analysis.safetyReview?.length)),
  };
};
