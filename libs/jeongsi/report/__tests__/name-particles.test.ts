import {
  fixNameParticles,
  fixNameParticlesInContent,
  tidyDepartmentName,
} from "../name-particles";

import type { JeongsiReportContent } from "../../report-types";

describe("fixNameParticles", () => {
  const names = [
    "동서대학교",
    "컴퓨터공학부",
    "건축학부 건축공학전공",
    "기계공학과",
    "통합모집(자유전공)",
    "약학",
    "약학과",
  ];

  it("받침 없는 이름 뒤 조사를 고친다", () => {
    // Arrange & Act & Assert (실측 2026-12-13: "컴퓨터공학부을 두어")
    expect(
      fixNameParticles("가군 적정 원서에 컴퓨터공학부을 두어,", names)
    ).toBe("가군 적정 원서에 컴퓨터공학부를 두어,");
    expect(fixNameParticles("동서대학교은 다군입니다.", names)).toBe(
      "동서대학교는 다군입니다."
    );
  });

  it("받침 있는 이름 뒤 조사를 고친다", () => {
    // Arrange & Act & Assert (실측: "…건축공학전공로")
    expect(
      fixNameParticles("가군 건축학부 건축공학전공로, 소신입니다.", names)
    ).toBe("가군 건축학부 건축공학전공으로, 소신입니다.");
    expect(fixNameParticles("통합모집(자유전공)를 둡니다.", names)).toBe(
      "통합모집(자유전공)을 둡니다."
    );
  });

  it("맞는 조사와 조사가 아닌 글자는 그대로 둔다", () => {
    // Arrange
    const text =
      "기계공학과를 두고, 기계공학과이며 동서대학교가 받칩니다. 약학과 다릅니다.";

    // Act & Assert: "약학과"는 그 자체가 이름이라 "약학와"로 바꾸지 않는다
    expect(fixNameParticles(text, names)).toBe(text);
  });
});

describe("tidyDepartmentName", () => {
  it("학과명 안의 수능 전형 표기와 모집 방식 표기를 읽기 쉽게 바꾼다", () => {
    // Arrange
    const names = [
      "인공지능학과 (수능(일반학생2))",
      "화학공학·신소재공학부 (수능일반전형2)",
      "[전공개방모집]창의ICT공과대학",
      "경영학과(인문)",
      "상경대학[통합모집]",
    ];

    // Act
    const tidied = names.map(tidyDepartmentName);

    // Assert
    expect(tidied).toEqual([
      "인공지능학과 (일반학생2)",
      "화학공학·신소재공학부 (일반전형2)",
      "창의ICT공과대학(전공개방모집)",
      "경영학과(인문)",
      "상경대학(통합모집)",
    ]);
  });
});

describe("fixNameParticlesInContent", () => {
  const contentOf = (universities: string[]): JeongsiReportContent =>
    ({
      sections: universities.map((university) => ({
        university,
        comment: `${university}는 적정입니다.`,
      })),
    }) as unknown as JeongsiReportContent;

  it("다른 캠퍼스가 없으면 본캠퍼스 표기를 뺀다", () => {
    // Arrange
    const content = contentOf(["가대학교 본캠퍼스"]);

    // Act
    const result = fixNameParticlesInContent(content);

    // Assert
    expect(result.sections).toEqual([
      { university: "가대학교", comment: "가대학교는 적정입니다." },
    ]);
  });

  it("같은 리포트에 다른 캠퍼스가 있으면 본캠퍼스 표기를 남긴다", () => {
    // Arrange
    const content = contentOf(["가대학교 본캠퍼스", "가대학교 천안캠퍼스"]);

    // Act
    const result = fixNameParticlesInContent(content);

    // Assert
    expect(result.sections[0]).toEqual({
      university: "가대학교 본캠퍼스",
      comment: "가대학교 본캠퍼스는 적정입니다.",
    });
  });

  it("쉬운 말로 바꾼 용어 뒤 조사를 받침에 맞춘다", () => {
    // Arrange
    const content = {
      sections: [
        { comment: "공개 입결은 2026학년도 자료이고, 공개 입결이 없다." },
      ],
    } as unknown as JeongsiReportContent;

    // Act
    const result = fixNameParticlesInContent(content);

    // Assert
    expect(result.sections[0]).toEqual({
      comment:
        "공개된 합격 점수는 2026학년도 자료이고, 공개된 합격 점수가 없다.",
    });
  });
});
