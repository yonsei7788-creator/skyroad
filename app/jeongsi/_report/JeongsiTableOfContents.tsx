import type {
  JeongsiSection,
  UniversityDetailItem,
} from "@/libs/jeongsi/report-types";

import { AutoPaginatedSection } from "../../report/_components";
import { tierLabelOf, toneStyleOf } from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { JEONGSI_BODY_PARTS } from "./part-config";

/** 목차 쪽 아래에 함께 실을 수 있는 수록 대학 줄 수 (한 줄에 두 곳) */
const MAX_ROWS_ON_TOC_PAGE = 4;

interface JeongsiTableOfContentsProps {
  sections: JeongsiSection[];
  detailItems: UniversityDetailItem[];
}

export const JeongsiTableOfContents = ({
  sections,
  detailItems,
}: JeongsiTableOfContentsProps) => {
  const presentIds = new Set(sections.map((section) => section.sectionId));
  const parts = JEONGSI_BODY_PARTS.filter((part) =>
    part.sectionIds.some((id) => presentIds.has(id))
  );

  const rows = detailItems.reduce<UniversityDetailItem[][]>(
    (acc, item, index) =>
      index % 2 === 0
        ? [...acc, [item]]
        : [...acc.slice(0, -1), [...acc[acc.length - 1], item]],
    []
  );

  const renderRow = (row: UniversityDetailItem[], rowIndex: number) => (
    <div key={`grid-${rowIndex}`} className={styles.tocUnivGrid}>
      {row.map((item) => (
        <div
          key={`${item.university}-${item.department}-${item.group}`}
          className={styles.tocUniv}
          style={toneStyleOf(item.tier)}
        >
          <span className={styles.tocUnivTier}>{tierLabelOf(item.tier)}</span>
          <span>
            <b>{item.university}</b>{" "}
            <span className={styles.tocUnivDept}>{item.department}</span>
          </span>
          <span className={styles.tocUnivGroup}>{item.group}군</span>
        </div>
      ))}
    </div>
  );

  return (
    // 수록 대학이 많으면 한 쪽에 다 들어가지 않아, 넘치는 만큼 다음 쪽으로 넘긴다
    <AutoPaginatedSection sectionTitle="CONTENTS" studentName="">
      <>
        <div className={styles.tocHead}>
          <span className={styles.tocOverline}>CONTENTS</span>
          <h2 className={styles.tocTitle}>목차</h2>
        </div>

        <div className={styles.tocParts}>
          {parts.map((part) => (
            <div
              key={part.partNumber}
              className={styles.tocPart}
              style={{ "--part-color": part.color } as React.CSSProperties}
            >
              <span className={styles.tocPartNumber}>{part.partNumber}</span>
              <div className={styles.tocPartText}>
                <span className={styles.tocPartTitle}>{part.title}</span>
                <span className={styles.tocPartDesc}>
                  {part.tocDescription ?? part.description}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/*
          수록 대학이 적으면 목차 아래에 한 덩어리로 싣고, 많으면 새 쪽에서
          시작해 줄 단위로 나눈다. 목차 쪽에 억지로 넣으면 아래가 잘린다.
        */}
        {rows.length > 0 && rows.length <= MAX_ROWS_ON_TOC_PAGE && (
          <div>
            <div className={`${styles.blockTitle} ${styles.tocUnivTitle}`}>
              PART 4 수록 대학
            </div>
            {rows.map(renderRow)}
          </div>
        )}
        {rows.length > MAX_ROWS_ON_TOC_PAGE &&
          rows.map((row, rowIndex) => (
            <div
              key={`row-${rowIndex}`}
              data-page-break={rowIndex === 0 ? "before" : undefined}
            >
              {rowIndex === 0 && (
                <div className={`${styles.blockTitle} ${styles.tocUnivTitle}`}>
                  PART 4 수록 대학
                </div>
              )}
              {renderRow(row, rowIndex)}
            </div>
          ))}
      </>
    </AutoPaginatedSection>
  );
};
