import type {
  FinalPriorityChoice,
  JeongsiFinalOpinionSection,
} from "@/libs/jeongsi/report-types";

import { JeongsiGroupChip, JeongsiTierBadge } from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { JeongsiPartHeading } from "./JeongsiPartHeading";

interface JeongsiFinalOpinionRendererProps {
  data: JeongsiFinalOpinionSection;
  partNumber: string;
}

interface PriorityChoiceProps {
  label: string;
  choice: FinalPriorityChoice | null;
}

const PriorityChoice = ({ label, choice }: PriorityChoiceProps) => (
  <span className={styles.notListedName}>
    {label}{" "}
    {choice ? (
      <>
        <b>{choice.university}</b> {choice.department}{" "}
        <JeongsiTierBadge tier={choice.tier} />
      </>
    ) : (
      <span className={styles.muted}>없음</span>
    )}
  </span>
);

/**
 * 마지막 PART — 담당 컨설턴트 종합 의견과 군별 최종 지원 우선순위.
 * 최상위 자식 하나가 페이지 분할 단위다(AutoPaginatedSection).
 */
export const JeongsiFinalOpinionRenderer = ({
  data,
  partNumber,
}: JeongsiFinalOpinionRendererProps) => (
  <>
    <div>
      <JeongsiPartHeading
        partNumber={partNumber}
        title={data.title}
        lead="앞의 분석을 모아, 실제로 원서를 어떻게 쓰면 좋을지 담당 컨설턴트의 의견과 군별 우선순위로 정리했습니다."
      />
    </div>

    <div className={styles.insightBox}>
      <span className={styles.insightLabel}>담당 컨설턴트 종합 의견</span>
      {data.opinion.map((paragraph, index) => (
        <p key={`opinion-${index}`} className={styles.insightText}>
          {paragraph}
        </p>
      ))}
    </div>

    <div className={styles.explainPanel}>
      <span className={styles.explainPanelTitle}>최종 지원 우선순위</span>
      <div className={styles.ruledList}>
        {data.priorities.map((row) => (
          <div key={row.group} className={styles.notListedRow}>
            <span className={styles.notListedName}>
              <JeongsiGroupChip group={row.group} />
            </span>
            <div className={styles.priorityBody}>
              <PriorityChoice label="1순위" choice={row.first} />
              <PriorityChoice label="2순위" choice={row.second} />
              <span className={styles.notListedReason}>{row.note}</span>
            </div>
          </div>
        ))}
      </div>
    </div>

    <div className={styles.noticeBox}>
      <span className={styles.noticeLabel}>원서 접수 전에 확인할 것</span>
      {data.checks.map((check, index) => (
        <p key={`check-${index}`} className={styles.noticeText}>
          {check}
        </p>
      ))}
    </div>
  </>
);
