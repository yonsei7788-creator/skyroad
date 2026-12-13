import {
  fieldGroupDistance,
  FIELD_GROUPS,
  isSimilarMajor,
  SIMILAR_MAJOR_CLUSTERS,
  blocksBroadFieldExpansion,
  expandableCategories,
  findFieldGroup,
  isMedicalCategory,
  matchesNeutralPlanField,
  toBroadField,
} from "../field-groups";
import {
  loadAdmissionPlans,
  resetJeongsiDataSource,
} from "@/libs/jeongsi/data";

describe("findFieldGroup", () => {
  it("category 가 속한 계열그룹을 찾는다", () => {
    // Arrange & Act & Assert
    expect(findFieldGroup("경영학")).toBe("경상");
    expect(findFieldGroup("컴퓨터공학")).toBe("컴퓨터·IT");
    expect(findFieldGroup("의학")).toBe("의약");
    expect(findFieldGroup("간호학")).toBe("보건");
    expect(findFieldGroup("자유전공")).toBe("계열무관");
  });

  it("매핑에 없는 category 는 null 이다", () => {
    // Arrange & Act & Assert
    expect(findFieldGroup("존재하지않는학과")).toBeNull();
  });
});

describe("toBroadField", () => {
  it("공학·자연 계열그룹은 자연으로 판정한다", () => {
    // Arrange & Act & Assert
    expect(toBroadField("컴퓨터공학")).toBe("자연");
    expect(toBroadField("기계공학")).toBe("자연");
    expect(toBroadField("수학")).toBe("자연");
    expect(toBroadField("의학")).toBe("자연");
    expect(toBroadField("간호학")).toBe("자연");
  });

  it("경상·사회·인문 계열그룹은 인문으로 판정한다", () => {
    // Arrange & Act & Assert
    expect(toBroadField("경영학")).toBe("인문");
    expect(toBroadField("심리학")).toBe("인문");
    expect(toBroadField("철학")).toBe("인문");
  });

  it("자유전공·공학계열은 판정 불가다", () => {
    // Arrange & Act & Assert
    expect(toBroadField("자유전공")).toBeNull();
    expect(toBroadField("공학계열")).toBeNull();
  });

  it("교육·예체능·디자인은 판정 불가다", () => {
    // Arrange & Act & Assert
    // 국어교육(인문)과 과학교육(자연)이 한 그룹이라 대계열을 두지 않는다
    expect(toBroadField("국어교육")).toBeNull();
    expect(toBroadField("과학교육")).toBeNull();
    expect(toBroadField("디자인")).toBeNull();
  });
});

describe("expandableCategories", () => {
  it("같은 계열그룹과 계열무관을 함께 묶는다", () => {
    // Arrange & Act
    const expanded = expandableCategories("경영학");

    // Assert
    expect(expanded.has("경제학")).toBe(true);
    expect(expanded.has("행정학")).toBe(true);
    expect(expanded.has("자유전공")).toBe(true);
    expect(expanded.has("컴퓨터공학")).toBe(false);
  });

  it("의약은 학과(분류)마다 따로 보고 다른 의약 학과나 그룹을 섞지 않는다", () => {
    // Arrange & Act
    const expanded = expandableCategories("약학");

    // Assert
    // 면허가 달라 서로 대신할 수 없다(사용자 결정 2026-11-15)
    expect([...expanded]).toEqual(["약학"]);
    expect(expanded.has("수의학")).toBe(false);
    expect(expanded.has("의학")).toBe(false);
    expect(expanded.has("간호학")).toBe(false);
    expect(expanded.has("자유전공")).toBe(false);
  });

  it("보건(면허 트랙)과 화학·생명은 서로 넓혀 섞지 않는다", () => {
    // Arrange & Act
    const fromNursing = expandableCategories("간호학");
    const fromBio = expandableCategories("생명과학");

    // Assert
    // 간호 희망 학생에게 생명과학을 안정 원서로 추천하면 지원 판단에 쓸 수 없다(specs/014)
    expect(fromNursing.has("생명과학")).toBe(false);
    expect(fromBio.has("간호학")).toBe(false);
    // 보건은 의약과 섞이지 않는다
    expect(fromNursing.has("의학")).toBe(false);
    expect(fromBio.has("의학")).toBe(false);
  });

  it("보건 트랙이 이름에 드러난 계열무관 모집단위는 보건 희망 학생에게만 맞다", () => {
    // Arrange & Act & Assert
    expect(matchesNeutralPlanField("보건계열", "전자공학")).toBe(false);
    expect(matchesNeutralPlanField("보건계열", "간호학")).toBe(true);
  });

  it("교육 계열은 사범 안에서만 확대하고 어문 계열을 섞지 않는다", () => {
    // Arrange & Act
    const expanded = expandableCategories("국어교육");

    // Assert
    expect(expanded.has("교육학")).toBe(true);
    expect(expanded.has("초등교육")).toBe(true);
    // 교원자격 트랙이라 국어국문학으로 넓히지 않는다 (specs/013 §6.1-b)
    expect(expanded.has("국어국문학")).toBe(false);
  });

  it("매핑에 없는 category 는 자기 자신만 남긴다", () => {
    // Arrange & Act
    const expanded = expandableCategories("존재하지않는학과");

    // Assert
    expect([...expanded]).toEqual(["존재하지않는학과"]);
  });
});

describe("isMedicalCategory", () => {
  it("의약 계열만 판별하고 보건은 제외한다", () => {
    // Arrange & Act & Assert
    expect(isMedicalCategory("의학")).toBe(true);
    expect(isMedicalCategory("약학")).toBe(true);
    // 간호학은 의약이 아니다 — 컷 분포가 겹치지 않는다
    expect(isMedicalCategory("간호학")).toBe(false);
    expect(isMedicalCategory("생명과학")).toBe(false);
  });
});

describe("blocksBroadFieldExpansion", () => {
  it("면허·자격 연계 트랙은 대계열 확대를 금지한다", () => {
    // Arrange & Act & Assert
    expect(blocksBroadFieldExpansion("의학")).toBe(true);
    expect(blocksBroadFieldExpansion("약학")).toBe(true);
    expect(blocksBroadFieldExpansion("간호학")).toBe(true);
    expect(blocksBroadFieldExpansion("교육학")).toBe(true);
    expect(blocksBroadFieldExpansion("국어교육")).toBe(true);
    expect(blocksBroadFieldExpansion("초등교육")).toBe(true);
    expect(blocksBroadFieldExpansion("한약학")).toBe(true);
  });

  it("일반 계열은 대계열 확대를 허용한다", () => {
    // Arrange & Act & Assert
    expect(blocksBroadFieldExpansion("컴퓨터공학")).toBe(false);
    expect(blocksBroadFieldExpansion("경영학")).toBe(false);
    expect(blocksBroadFieldExpansion("생명과학")).toBe(false);
    expect(blocksBroadFieldExpansion("철학")).toBe(false);
  });
});

describe("FIELD_GROUPS — 실데이터 커버리지", () => {
  it("한 category 는 한 그룹에만 속한다", () => {
    // Arrange
    const categories = Object.values(FIELD_GROUPS).flat();

    // Act
    const unique = new Set(categories);

    // Assert
    expect(unique.size).toBe(categories.length);
  });

  it("시행계획의 모든 category 가 계열그룹에 속한다", async () => {
    // Arrange
    resetJeongsiDataSource();
    const plans = await loadAdmissionPlans();

    // Act
    const missing = [
      ...new Set(
        plans
          .map((plan) => plan.category)
          .filter((category) => findFieldGroup(category) === null)
      ),
    ];

    // Assert — 실패하면 specs/013 §6.1-b 그룹 표에 먼저 넣고 코드를 맞춘다
    expect(plans.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });
});

describe("matchesNeutralPlanField", () => {
  it("이름에 계열이 드러난 계열무관 모집단위는 같은 대계열에만 맞다", () => {
    // Arrange & Act & Assert
    expect(matchesNeutralPlanField("인문계열", "컴퓨터공학")).toBe(false);
    expect(matchesNeutralPlanField("인문계열", "철학")).toBe(true);
    expect(matchesNeutralPlanField("자유전공학부(자연)", "경영학")).toBe(false);
    expect(matchesNeutralPlanField("AI기반자유전공학부", "컴퓨터공학")).toBe(
      true
    );
  });

  it("계열이 드러나지 않으면 양쪽 모두 허용한다", () => {
    // Arrange & Act & Assert
    expect(matchesNeutralPlanField("자유전공학부", "컴퓨터공학")).toBe(true);
    expect(matchesNeutralPlanField("자유전공학부", "철학")).toBe(true);
  });
});

describe("fieldGroupDistance", () => {
  it("유사 전공 0, 같은 그룹이거나 가까운 그룹 1, 그 밖 2를 준다", () => {
    // Arrange & Act & Assert
    expect(fieldGroupDistance("전기전자공학", "반도체공학")).toBe(0);
    expect(fieldGroupDistance("전기전자공학", "정보통신공학")).toBe(0);
    expect(fieldGroupDistance("전기전자공학", "컴퓨터공학")).toBe(1);
    expect(fieldGroupDistance("기계공학", "조경학")).toBe(1);
    expect(fieldGroupDistance("전기전자공학", "토목공학")).toBe(2);
  });
});

describe("isSimilarMajor", () => {
  it("계열그룹만 같은 전공은 유사 전공이 아니다", () => {
    // Arrange & Act & Assert (실측 2026-12-13: 기계공학에 조경학, 간호학에 동물보건학)
    expect(isSimilarMajor("기계공학", "조경학")).toBe(false);
    expect(isSimilarMajor("간호학", "동물보건학")).toBe(false);
    expect(isSimilarMajor("전기전자공학", "소방학")).toBe(false);
    expect(isSimilarMajor("기계공학", "자동차공학")).toBe(true);
    expect(isSimilarMajor("경영학", "경제학")).toBe(true);
  });

  it("같은 분류는 직접 일치라 유사 전공으로 보지 않는다", () => {
    // Arrange & Act & Assert
    expect(isSimilarMajor("기계공학", "기계공학")).toBe(false);
  });

  it("묶음의 분류 이름은 모두 계열그룹에 있는 이름이다", () => {
    // Arrange
    const known = new Set(Object.values(FIELD_GROUPS).flat());

    // Act
    const unknown = SIMILAR_MAJOR_CLUSTERS.flat().filter(
      (category) => !known.has(category)
    );

    // Assert
    expect(unknown).toEqual([]);
  });
});
