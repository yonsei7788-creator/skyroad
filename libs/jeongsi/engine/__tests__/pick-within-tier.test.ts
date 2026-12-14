import { isInPreferredRegion, pickWithinTier } from "../analyze";
import { makeEvaluation, makePlan } from "./fixtures";

import type { CombinationCandidate } from "../combination";
import type { AdmissionGroup, JeongsiAdmissionPlan } from "../../types";

const candidateOf = (
  university: string,
  department: string,
  group: AdmissionGroup,
  fit: number,
  region: JeongsiAdmissionPlan["region"] = "서울"
): CombinationCandidate => ({
  evaluation: makeEvaluation({
    plan: makePlan({
      id: `${university}-${department}-${group}`,
      university,
      department,
      group,
      region,
    }),
  }),
  fit,
  gapRatio: 2,
  prestige: 0,
});

const namesOf = (picked: CombinationCandidate[]): string[] =>
  picked.map((candidate) => candidate.evaluation.plan.id);

describe("pickWithinTier", () => {
  it("희망 학과와 같은 분류는 같은 대학이어도 대학당 한 곳 규칙보다 먼저 담는다", () => {
    // Arrange
    const sorted = [
      candidateOf("가대학교", "의예과", "가", 3),
      candidateOf("가대학교", "의학과", "나", 2),
      candidateOf("나대학교", "치의예과", "다", 0.5),
    ];

    // Act
    const picked = pickWithinTier(sorted, new Set());

    // Assert
    expect(namesOf(picked)).toEqual([
      "가대학교-의예과-가",
      "가대학교-의학과-나",
      "나대학교-치의예과-다",
    ]);
  });

  it("선호 지역 안의 후보로 먼저 채우고, 남는 자리만 지역 밖에서 고른다", () => {
    // Arrange
    const sorted = [
      candidateOf("지방대학교", "경영학과", "가", 3, "지방"),
      candidateOf("서울가대학교", "경영학과", "나", 3),
      candidateOf("서울나대학교", "경제학과", "다", 0.5),
      candidateOf("경기대학교", "경영학과", "가", 3, "수도권"),
      candidateOf("지방나대학교", "경영학과", "다", 3, "지방"),
    ];
    const inSeoul = (candidate: CombinationCandidate) =>
      isInPreferredRegion("서울")(candidate.evaluation.plan);

    // Act
    const picked = pickWithinTier(sorted, new Set(), inSeoul);

    // Assert: 서울 두 곳 뒤에 지역 밖 정확 일치 두 곳
    expect(picked).toHaveLength(4);
    expect(namesOf(picked.filter(inSeoul))).toEqual([
      "서울가대학교-경영학과-나",
      "서울나대학교-경제학과-다",
    ]);
  });

  it("수도권 선호는 서울과 수도권을 지역 안으로 본다", () => {
    // Arrange & Act & Assert
    const inCapital = isInPreferredRegion("수도권");
    expect(inCapital({ region: "서울" })).toBe(true);
    expect(inCapital({ region: "수도권" })).toBe(true);
    expect(inCapital({ region: "지방" })).toBe(false);
    expect(isInPreferredRegion("전국")({ region: "지방" })).toBe(true);
  });
});
