import { classifyDepartmentByKeyword } from "../department-keywords";

describe("classifyDepartmentByKeyword", () => {
  it.each([
    ["AI융합전자공학과", "전자공학"],
    ["차세대반도체융합공학부", "반도체공학"],
    ["반도체전자공학부(전자공학전공)", "전자공학"],
    ["AI기계융합공학과", "기계공학"],
    ["산업공학부(ITM전공)_자연", "산업공학"],
    ["바이오로직스학과", "제약학"],
  ])("학과명의 전공 낱말로 분류한다: %s → %s", (department, expected) => {
    // Arrange & Act
    const category = classifyDepartmentByKeyword(department);

    // Assert
    expect(category).toBe(expected);
  });

  it.each([
    ["인문사회계열", "인문학"],
    ["한국어문화학과", "한국어학"],
    ["창의융합자유전공학부", "자유전공"],
    ["국제지역학부", "국제학"],
    ["창의공학부", "공학계열"],
  ])("다른 낱말 속 조각에 걸리지 않는다: %s → %s", (department, expected) => {
    // Arrange & Act
    const category = classifyDepartmentByKeyword(department);

    // Assert
    expect(category).toBe(expected);
  });

  it.each([
    ["글로벌자유전공학부", "자유전공"],
    ["글로벌바이오 & 비즈니스융합학부", "생명과학"],
    ["학부대학 광역", "자유전공"],
  ])(
    "전공 낱말이 통합 모집 표기보다 우선한다: %s → %s",
    (department, expected) => {
      // Arrange & Act
      const category = classifyDepartmentByKeyword(department);

      // Assert
      expect(category).toBe(expected);
    }
  );

  it("전공 낱말도 모집 표기도 없으면 null 이다", () => {
    // Arrange & Act
    const category = classifyDepartmentByKeyword("가나다");

    // Assert
    expect(category).toBeNull();
  });
});
