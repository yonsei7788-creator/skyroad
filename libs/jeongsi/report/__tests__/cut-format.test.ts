import { formatSignedGapRatio } from "../cut-format";

describe("formatSignedGapRatio", () => {
  it("구간 경계 바로 아래 값은 구간 차이가 드러나는 자릿수까지 적는다", () => {
    // Arrange
    const justBelowModerate = 1.696;

    // Act
    const text = formatSignedGapRatio(justBelowModerate);

    // Assert
    expect(text).toBe("+1.696");
  });

  it("경계 값과 경계에서 먼 값은 소수 첫째 자리로 적는다", () => {
    // Arrange & Act & Assert
    expect(formatSignedGapRatio(1.7)).toBe("+1.7");
    expect(formatSignedGapRatio(2.34)).toBe("+2.3");
    expect(formatSignedGapRatio(-1.484)).toBe("−1.5");
  });

  it("반올림하면 경계를 넘는 음수 값도 구간을 지킨다", () => {
    // Arrange & Act & Assert
    expect(formatSignedGapRatio(-0.425)).toBe("−0.42");
    expect(formatSignedGapRatio(6.34)).toBe("+6.34");
  });
});
