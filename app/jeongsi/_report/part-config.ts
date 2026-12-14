import type { JeongsiSectionId } from "@/libs/jeongsi/report-types";

/**
 * 정시 리포트의 PART 구성.
 *
 * 템플릿(JeongsiReport)·목차·PART 표지·섹션 제목이 공유하는 단일 출처다.
 * color 는 기존 리포트 팔레트(인디고 ~ 블루) 안에서만 고른다.
 * points 는 PART 표지의 "이 파트에서 보는 것" 3칸이다.
 *
 * 성적 분석은 별도 PART 가 아니라 표지 성적표 아래 한 단락이다(컨설턴트 피드백 2026-12-09).
 * onCover 항목은 본문·목차에 그리지 않고 관리자 편집 목록에만 남긴다.
 * 그 뒤 PART 번호를 한 칸씩 당겼다 — 코드 주석의 "PART 2~5"는 옛 번호(지금 1~4)다.
 */
export interface JeongsiPartPoint {
  head: string;
  body: string;
}

export interface JeongsiPartConfig {
  partNumber: string;
  title: string;
  description: string;
  /** 목차에 쓰는 설명. 명사로 끝낸다(컨설턴트 요청 2026-12-13). 없으면 description */
  tocDescription?: string;
  color: string;
  sectionIds: JeongsiSectionId[];
  points: JeongsiPartPoint[];
  /** 표지에 싣는 항목 — PART 표지·목차·본문에 그리지 않는다 */
  onCover?: true;
}

export const JEONGSI_PART_CONFIG: JeongsiPartConfig[] = [
  {
    partNumber: "표지",
    title: "성적 해설",
    onCover: true,
    description: "영역별 위치와 강점, 약점 구조를 진단합니다.",
    color: "#4f46e5",
    sectionIds: ["jeongsiScoreAnalysis"],
    points: [
      {
        head: "영역별 성적",
        body: "국어, 수학, 탐구의 표준점수와 백분위, 순위",
      },
      { head: "강점과 약점", body: "국어, 수학, 탐구 평균 백분위 대비 편차" },
      { head: "해석", body: "성적 구조가 지원 판단에 주는 의미" },
    ],
  },
  {
    partNumber: "PART 1",
    title: "나에게 유리한 대학",
    description:
      "추천 대학마다 대학 환산식을 그대로 적용한 실제 점수를 비교합니다.",
    tocDescription: "추천 대학마다 대학 환산식을 그대로 적용한 실제 점수 비교",
    color: "#4338ca",
    sectionIds: ["jeongsiUniversityMatch"],
    points: [
      {
        head: "영역별 점수",
        body: "대학 반영비율로 국어, 수학, 탐구에서 받는 점수와 만점",
      },
      {
        head: "영어와 가산점",
        body: "영어 1등급 대비 깎이는 점수와 한국사, 가산점",
      },
      { head: "기준컷 대비", body: "내 환산점수와 기준컷의 차이" },
    ],
  },
  {
    partNumber: "PART 2",
    title: "지원 가능 대학과 학과",
    description:
      "기준컷과의 격차에 모든 대학 같은 구간을 적용해 상향, 소신, 적정, 안정을 나눕니다.",
    tocDescription:
      "기준컷과의 격차에 모든 대학 같은 구간을 적용해 상향, 소신, 적정, 안정으로 나눔",
    color: "#2563eb",
    sectionIds: ["jeongsiRecommendation"],
    points: [
      {
        head: "기준컷",
        body: "공개된 2025년, 2026년 70% 컷으로 만든 비교 기준",
      },
      {
        head: "격차",
        body: "대학이 공개한 입결 지표로 계산한 내 값과 기준컷의 차이",
      },
      {
        head: "과거 비슷한 격차의 다음 해 70% 컷 통과 비율",
        body: "기준컷 대비 같은 격차였던 모집단위가 다음 해 70% 컷을 넘은 비율. 과거 통계이며 학생 개인의 합격 확률이 아닙니다",
      },
    ],
  },
  {
    partNumber: "PART 3",
    title: "군별 지원 조합",
    description: "세 장의 원서를 군마다 어떻게 놓을지 조합으로 비교합니다.",
    tocDescription: "세 장의 원서를 군마다 어떻게 놓을지 조합으로 비교",
    color: "#1d4ed8",
    sectionIds: ["jeongsiCombination"],
    points: [
      { head: "추천 조합", body: "성향 배분과 희망 학과 일치로 고른 한 조합" },
      { head: "선택 이유", body: "군마다 그 원서를 고른 점수 근거" },
      { head: "다른 조합", body: "조합마다 달라지는 칸과 고를 때의 기준" },
    ],
  },
  {
    partNumber: "PART 4",
    title: "대학별 상세 분석",
    description:
      "추천 대학의 환산점수, 학년도별 컷, 전형 반영방식을 한 장씩 정리합니다.",
    tocDescription:
      "추천 대학의 환산점수, 학년도별 컷, 전형 반영방식을 한 장씩 정리",
    color: "#3730a3",
    sectionIds: ["jeongsiUniversityDetail"],
    points: [
      {
        head: "내 위치",
        body: "기준컷과 연도별 컷 사이에서 내 값이 놓이는 곳",
      },
      {
        head: "학년도별 컷",
        body: "공개된 학년도의 컷을 그대로 표시",
      },
      { head: "반영방식", body: "반영비율, 활용지표, 영어, 한국사, 가산점" },
    ],
  },
  {
    partNumber: "PART 5",
    title: "종합 의견과 최종 지원 우선순위",
    description:
      "앞의 분석을 모아 담당 컨설턴트의 의견과 군별 지원 우선순위를 정리합니다.",
    tocDescription:
      "앞의 분석을 모아 담당 컨설턴트의 의견과 군별 지원 우선순위 정리",
    color: "#312e81",
    sectionIds: ["jeongsiFinalOpinion"],
    points: [
      { head: "종합 의견", body: "성적, 희망 전공, 원서 구성에 대한 판단" },
      { head: "지원 우선순위", body: "군마다 1순위와 바꿀 수 있는 2순위" },
      { head: "접수 전 확인", body: "모집인원, 모집군 변경, 전형 요소" },
    ],
  },
];

/** 리포트 본문·목차에 그리는 PART (표지 항목 제외) */
export const JEONGSI_BODY_PARTS = JEONGSI_PART_CONFIG.filter(
  (part) => !part.onCover
);
