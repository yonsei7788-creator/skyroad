import type {
  JeongsiReportContent,
  JeongsiSection,
} from "@/libs/jeongsi/report-types";

import { JeongsiCombinationRenderer } from "./JeongsiCombinationRenderer";
import { JeongsiFinalOpinionRenderer } from "./JeongsiFinalOpinionRenderer";
import { JeongsiRecommendationRenderer } from "./JeongsiRecommendationRenderer";
import { JeongsiScoreAnalysisRenderer } from "./JeongsiScoreAnalysisRenderer";
import { JeongsiUniversityDetailRenderer } from "./JeongsiUniversityDetailRenderer";
import { JeongsiUniversityMatchRenderer } from "./JeongsiUniversityMatchRenderer";

interface JeongsiSectionRendererProps {
  section: JeongsiSection;
  partNumber: string;
  /** 리포트 전체. 다른 섹션의 값을 함께 보여야 하는 쪽(접수 전 확인)에 쓴다 */
  content?: JeongsiReportContent;
}

export const JeongsiSectionRenderer = ({
  section,
  partNumber,
  content,
}: JeongsiSectionRendererProps) => {
  switch (section.sectionId) {
    case "jeongsiScoreAnalysis":
      return (
        <JeongsiScoreAnalysisRenderer data={section} partNumber={partNumber} />
      );
    case "jeongsiUniversityMatch":
      return (
        <JeongsiUniversityMatchRenderer
          data={section}
          partNumber={partNumber}
        />
      );
    case "jeongsiRecommendation":
      return (
        <JeongsiRecommendationRenderer data={section} partNumber={partNumber} />
      );
    case "jeongsiCombination":
      return (
        <JeongsiCombinationRenderer data={section} partNumber={partNumber} />
      );
    case "jeongsiUniversityDetail":
      return (
        <JeongsiUniversityDetailRenderer
          data={section}
          partNumber={partNumber}
        />
      );
    case "jeongsiFinalOpinion":
      return (
        <JeongsiFinalOpinionRenderer
          data={section}
          partNumber={partNumber}
          content={content}
        />
      );
    default:
      return null;
  }
};
