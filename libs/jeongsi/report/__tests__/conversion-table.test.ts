import {
  baseScore,
  convertedStandardFormula,
  standardFormula,
} from "../../engine/__tests__/fixtures";
import { describeConversionTable } from "../conversion-table";

describe("describeConversionTable", () => {
  it("전년도 표로 환산하면 학년도, 출처, 과목별 변환점수와 함께 추정치로 표시한다", () => {
    // Arrange
    const plan = {
      admissionYear: 2027 as const,
      formula: {
        ...convertedStandardFormula,
        convertedStandardTableSource: {
          year: 2026,
          doc: "2026학년도 탐구 변환표준점수표",
          url: "https://example.ac.kr/table",
        },
      },
    };

    // Act
    const table = describeConversionTable(plan, baseScore);

    // Assert
    expect(table).toMatchObject({
      label: "전년도 변환표 적용 추정치",
      estimated: true,
      year: 2026,
      doc: "2026학년도 탐구 변환표준점수표",
      rows: [
        { subject: "물리학I", percentile: 95, converted: 68 },
        { subject: "화학I", percentile: 90, converted: 64 },
      ],
    });
  });

  it("사용한 표의 학년도와 출처를 모르면 환산점수 확인 필요로 표시한다", () => {
    // Arrange
    const plan = {
      admissionYear: 2027 as const,
      formula: convertedStandardFormula,
    };

    // Act
    const table = describeConversionTable(plan, baseScore);

    // Assert
    expect(table?.label).toBe("환산점수 확인 필요");
    expect(table?.estimated).toBe(true);
  });

  it("탐구를 변환표준점수로 반영하지 않는 대학은 표시하지 않는다", () => {
    // Arrange
    const plan = { admissionYear: 2027 as const, formula: standardFormula };

    // Act & Assert
    expect(describeConversionTable(plan, baseScore)).toBeNull();
  });
});
