import { collectCandidatePlans, calcDepartmentFit, FIT_NONE } from "../analyze";
import {
  findMajorField,
  majorFieldCategories,
  parseMajorFieldTarget,
  toMajorFieldTarget,
} from "../field-groups";
import { makePlan } from "./fixtures";

import type { JeongsiPreference } from "../../types";

const plans = [
  makePlan({ id: "가-기계", department: "기계공학과", category: "기계공학" }),
  makePlan({
    id: "나-자동차",
    department: "자동차공학과",
    category: "자동차공학",
  }),
  makePlan({
    id: "다-컴퓨터",
    department: "컴퓨터공학과",
    category: "컴퓨터공학",
  }),
  makePlan({ id: "라-경영", department: "경영학과", category: "경영학" }),
];

const idsOf = (
  preference: Pick<JeongsiPreference, "target" | "targetKind" | "scope">
): string[] =>
  collectCandidatePlans(plans, preference, () => false).plans.map(
    ({ plan }) => plan.id
  );

describe("희망 범위 (scope)", () => {
  it("희망 학과만이면 같은 분류에서 넓히지 않는다", () => {
    // Act
    const ids = idsOf({
      target: "기계공학",
      targetKind: "field",
      scope: "exact",
    });

    // Assert
    expect(ids).toEqual(["가-기계"]);
  });

  it("관련 전공까지면 같은 계열그룹까지, 지정이 없으면 같은 동작이다", () => {
    // Act
    const related = idsOf({
      target: "기계공학",
      targetKind: "field",
      scope: "related",
    });
    const legacy = idsOf({ target: "기계공학", targetKind: "field" });

    // Assert
    expect(related).toEqual(["가-기계", "나-자동차"]);
    expect(legacy).toEqual(related);
  });

  it("다른 전공도면 같은 대분류(공학)까지 넓히고 다른 대분류는 넣지 않는다", () => {
    // Act
    const ids = idsOf({
      target: "기계공학",
      targetKind: "field",
      scope: "broad",
    });

    // Assert
    expect(ids).toEqual(["가-기계", "나-자동차", "다-컴퓨터"]);
  });

  it("대분류 전체를 고르면 그 대분류의 모든 분류가 같은 분류다", () => {
    // Arrange
    const preference = {
      target: toMajorFieldTarget("공학"),
      targetKind: "field" as const,
    };

    // Act
    const ids = idsOf(preference);

    // Assert
    expect(ids).toEqual(["가-기계", "나-자동차", "다-컴퓨터"]);
    expect(calcDepartmentFit(plans[3], preference)).toBe(FIT_NONE);
  });

  it("대분류 표기를 분류명과 구분하고, 면허 트랙은 대분류로 넓히지 않는다", () => {
    // Assert
    expect(parseMajorFieldTarget("상경")).toBeNull();
    expect(parseMajorFieldTarget("상경 계열 전체")).toBe("상경");
    expect(findMajorField("기계공학")).toBe("공학");
    expect(majorFieldCategories("간호학").has("생명과학")).toBe(false);
  });
});
