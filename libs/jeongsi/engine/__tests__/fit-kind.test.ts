import { fitKindOf } from "../analyze";

describe("fitKindOf", () => {
  it("자유전공 모집단위는 같은 계열이 아니라 자유전공으로 구분한다", () => {
    // Arrange
    const plan = { department: "글로벌리더학부", category: "자유전공" };

    // Act
    const kind = fitKindOf(plan, {
      target: "컴퓨터공학과",
      targetKind: "department",
    });

    // Assert
    expect(kind).toBe("open");
  });
});
