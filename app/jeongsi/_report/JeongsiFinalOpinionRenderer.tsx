import type {
  FinalPriorityChoice,
  JeongsiFinalOpinionSection,
  JeongsiReportContent,
} from "@/libs/jeongsi/report-types";

import { JeongsiTierBadge } from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { JeongsiPartHeading } from "./JeongsiPartHeading";

interface JeongsiFinalOpinionRendererProps {
  data: JeongsiFinalOpinionSection;
  partNumber: string;
  /** 접수 전 확인 쪽의 성적표, 발행일, 입학처 링크에 쓴다. 없으면 그 칸을 그리지 않는다 */
  content?: JeongsiReportContent;
}

const PriorityCell = ({ choice }: { choice: FinalPriorityChoice | null }) =>
  choice ? (
    <>
      <b>{choice.university}</b> {choice.department}{" "}
      <JeongsiTierBadge tier={choice.tier} />
    </>
  ) : (
    <span className={styles.muted}>없음</span>
  );

interface ScoreColumn {
  label: string;
  standardScore: number | null;
  percentile: number | null;
  grade: number | null;
}

/** 접수 전 확인 쪽의 성적표 열. 탐구는 과목별로 편다 */
const buildScoreColumns = (content: JeongsiReportContent): ScoreColumn[] => {
  const score = content.sections.find(
    (section) => section.sectionId === "jeongsiScoreAnalysis"
  );
  if (score?.sectionId !== "jeongsiScoreAnalysis") return [];
  const columns = score.rows.flatMap((row): ScoreColumn[] =>
    row.subjects && row.subjects.length > 0
      ? row.subjects.map((subject) => ({
          label: subject.name,
          standardScore: subject.standardScore,
          percentile: subject.percentile,
          grade: subject.grade,
        }))
      : [
          {
            label: row.label,
            standardScore: row.standardScore,
            percentile: row.percentile,
            grade: row.grade,
          },
        ]
  );
  return [
    ...columns,
    {
      label: "한국사",
      standardScore: null,
      percentile: null,
      grade: content.meta.input.score.history.grade,
    },
  ];
};

const cellOf = (value: number | null): string =>
  value === null ? "—" : String(value);

/**
 * 마지막 PART — 담당 컨설턴트 종합 의견, 군별 최종 지원 우선순위, 접수 전 확인.
 * 최상위 자식 하나가 페이지 분할 단위다(AutoPaginatedSection).
 */
export const JeongsiFinalOpinionRenderer = ({
  data,
  partNumber,
  content,
}: JeongsiFinalOpinionRendererProps) => {
  // 마지막 문단은 맺음 판단으로 따로 싣는다
  const opinion =
    data.opinion.length >= 2 ? data.opinion.slice(0, -1) : data.opinion;
  const verdict =
    data.opinion.length >= 2 ? data.opinion[data.opinion.length - 1] : null;
  const scoreColumns = content ? buildScoreColumns(content) : [];
  const detail = content?.sections.find(
    (section) => section.sectionId === "jeongsiUniversityDetail"
  );
  const links =
    detail?.sectionId === "jeongsiUniversityDetail"
      ? [
          ...new Map(
            detail.items
              .filter((item) => item.admissionsUrl)
              .map((item) => [item.university, item.admissionsUrl as string])
          ),
        ]
      : [];
  const issuedAt = content
    ? new Date(content.meta.createdAt).toLocaleDateString("ko-KR", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : null;

  return (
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
        {opinion.map((paragraph, index) => (
          <p key={`opinion-${index}`} className={styles.insightText}>
            {paragraph}
          </p>
        ))}
      </div>

      <div>
        <span className={styles.blockTitle}>최종 지원 우선순위</span>
        <table className={styles.dataTable}>
          <thead>
            <tr>
              <th>군</th>
              <th className={styles.cellLeft}>1순위</th>
              <th className={styles.cellLeft}>대안</th>
              <th className={styles.cellLeft}>교체 조건</th>
            </tr>
          </thead>
          <tbody>
            {data.priorities.map((row) => (
              <tr key={row.group}>
                <td className={styles.cellBold}>{row.group}</td>
                <td className={styles.cellLeft}>
                  <PriorityCell choice={row.first} />
                </td>
                <td className={styles.cellLeft}>
                  <PriorityCell choice={row.second} />
                </td>
                <td className={styles.cellLeft}>{row.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {verdict && (
        <div className={styles.insightBox}>
          <span className={styles.insightLabel}>최종 판단</span>
          <p className={styles.insightText}>{verdict}</p>
        </div>
      )}

      <div className={styles.methodGroup}>
        <div className={styles.methodGroupHead}>
          <span className={styles.profileOverline}>FINAL CHECK</span>
          <span className={styles.methodGroupTitle}>
            원서 접수 전 확인할 것
          </span>
        </div>
        {scoreColumns.length > 0 && (
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>영역</th>
                {scoreColumns.map((column) => (
                  <th key={column.label}>{column.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>표준점수</td>
                {scoreColumns.map((column) => (
                  <td key={column.label}>{cellOf(column.standardScore)}</td>
                ))}
              </tr>
              <tr>
                <td>백분위</td>
                {scoreColumns.map((column) => (
                  <td key={column.label}>{cellOf(column.percentile)}</td>
                ))}
              </tr>
              <tr>
                <td>등급</td>
                {scoreColumns.map((column) => (
                  <td key={column.label}>{cellOf(column.grade)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        )}
      </div>

      {data.checks.map((check, index) => (
        <div key={`check-${index}`} className={styles.summaryPoint}>
          <span className={styles.summaryPointNum}>
            {String(index + 1).padStart(2, "0")}
          </span>
          <p className={styles.summaryPointText}>{check}</p>
        </div>
      ))}

      <div className={styles.noticeBox}>
        <span className={styles.noticeLabel}>
          자료 및 산출 기준{issuedAt ? ` / ${issuedAt}` : ""}
        </span>
        <p className={styles.noticeText}>
          이 학생의 성적을 지원 후보 모집단위마다 올해 환산식으로 계산하고,
          군별로 한 곳씩 고른 조합을 비교했습니다. 모집인원, 충원 합격 인원,
          최종등록자 성적은 대학별 모집요강과 공개된 입시 결과를 썼습니다. 지원
          순서는 학생의 희망 조건을 반영한 상담 의견이며, 최종 모집인원과 전형
          내용은 접수 전에 대학 발표로 다시 확인하세요.
        </p>
        {links.length > 0 && (
          <p className={styles.noticeText}>
            {links.map(([university, url], index) => (
              <span key={university}>
                {index > 0 && " / "}
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {university} 입학처 ↗
                </a>
              </span>
            ))}
          </p>
        )}
      </div>
    </>
  );
};
