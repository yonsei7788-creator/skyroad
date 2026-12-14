import type {
  AdvantageItem,
  JeongsiUniversityMatchSection,
  ScoreBreakdown,
  UnitJudgement,
} from "@/libs/jeongsi/report-types";
import type { ScoreArea } from "@/libs/jeongsi/types";

import {
  JeongsiGroupChip,
  JeongsiTierBadge,
  tierLabelOf,
  toneStyleOf,
} from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { JeongsiPartHeading } from "./JeongsiPartHeading";
import {
  METRIC_NAME,
  formatGapPoints,
  formatJudgementValue,
} from "./judgement-format";

const AREA_LABEL: Record<ScoreArea, string> = {
  korean: "국어",
  math: "수학",
  english: "영어",
  inquiry: "탐구",
};

const formatPoint = (value: number): string =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

const formatSignedPoint = (value: number): string =>
  `${value > 0 ? "+" : value < 0 ? "−" : "±"}${formatPoint(Math.abs(value))}`;

interface ScoreTableProps {
  breakdown: ScoreBreakdown;
  judgement?: UnitJudgement;
}

/**
 * 대학 환산식을 내 성적에 그대로 적용한 점수표. 영역마다 받은 점수와 그 영역
 * 만점을 보여, 어느 영역이 이 대학에서 점수를 벌고 잃는지 숫자로 비교된다.
 */
export const ScoreTable = ({ breakdown, judgement }: ScoreTableProps) => (
  <div className={styles.scoreTable}>
    {breakdown.areas.map((area) => (
      <div key={area.area} className={styles.scoreCell}>
        <span className={styles.scoreCellLabel}>
          {AREA_LABEL[area.area]} {formatPoint(area.ratio)}%
        </span>
        <span className={styles.scoreCellValue}>
          {formatPoint(area.earned)}
          <span className={styles.scoreCellMax}>/{formatPoint(area.max)}</span>
        </span>
      </div>
    ))}
    {breakdown.englishVsFirstGrade !== null && (
      <div className={styles.scoreCell}>
        <span className={styles.scoreCellLabel}>영어 1등급 대비</span>
        <span className={styles.scoreCellValue}>
          {formatSignedPoint(breakdown.englishVsFirstGrade)}
        </span>
      </div>
    )}
    {/* 아래 가감 칸은 영역 점수와 더해 환산점수가 되도록 실제 반영분을 보인다 */}
    {!!breakdown.englishAdjustment && (
      <div className={styles.scoreCell}>
        <span className={styles.scoreCellLabel}>
          영어 {breakdown.englishAdjustment > 0 ? "가산" : "감점"}
        </span>
        <span className={styles.scoreCellValue}>
          {formatSignedPoint(breakdown.englishAdjustment)}
        </span>
      </div>
    )}
    {breakdown.historyAdjustment !== 0 && (
      <div className={styles.scoreCell}>
        <span className={styles.scoreCellLabel}>
          한국사 {breakdown.historyAdjustment > 0 ? "가산" : "감점"}
        </span>
        <span className={styles.scoreCellValue}>
          {formatSignedPoint(breakdown.historyAdjustment)}
        </span>
      </div>
    )}
    {breakdown.bonusAdjustment !== 0 && (
      <div className={styles.scoreCell}>
        <span className={styles.scoreCellLabel}>선택과목 가산점</span>
        <span className={styles.scoreCellValue}>
          {formatSignedPoint(breakdown.bonusAdjustment)}
        </span>
      </div>
    )}
    <div className={`${styles.scoreCell} ${styles.scoreCellTotal}`}>
      <span className={styles.scoreCellLabel}>내 환산점수</span>
      <span className={styles.scoreCellValue}>
        {formatPoint(breakdown.convertedScore)}
        <span className={styles.scoreCellMax}>
          /{formatPoint(breakdown.totalScore)}
        </span>
      </span>
    </div>
    {judgement && (
      <div
        className={`${styles.scoreCell} ${styles.scoreCellTotal}`}
        style={toneStyleOf(judgement.tier)}
      >
        <span className={styles.scoreCellLabel}>
          기준컷 대비 ({METRIC_NAME[judgement.metric]})
        </span>
        <span className={`${styles.scoreCellValue} ${styles.toneText}`}>
          {formatGapPoints(judgement.gapPoints)}
          <span className={styles.scoreCellMax}>
            {" "}
            {tierLabelOf(judgement.tier)} / 기준컷{" "}
            {formatJudgementValue(judgement.referenceCut)}
          </span>
        </span>
      </div>
    )}
  </div>
);

/** 점수에 들어가는 영역 (반영비율이나 받은 점수가 있는 영역) */
const reflectedAreasOf = (item: AdvantageItem): ScoreArea[] =>
  (item.breakdown?.areas ?? [])
    .filter((area) => area.ratio > 0 || area.earned > 0)
    .map((area) => area.area);

const AREA_ORDER: ScoreArea[] = ["korean", "math", "english", "inquiry"];

interface MethodGroup {
  key: string;
  title: string;
  lead: string;
  items: AdvantageItem[];
}

/**
 * 반영하는 영역이 같은 대학끼리 묶는다(고객사 최종본 2026-12-14).
 * 묶음 순서는 처음 나온 순서, 묶음 안 순서는 원래 순서(유리한 순)를 지킨다.
 */
const groupByMethod = (items: AdvantageItem[]): MethodGroup[] => {
  const groups = new Map<string, MethodGroup>();
  for (const item of items) {
    const reflected = AREA_ORDER.filter((area) =>
      reflectedAreasOf(item).includes(area)
    );
    const excluded = AREA_ORDER.filter((area) => !reflected.includes(area));
    const key = reflected.join("-") || "none";
    const names = reflected.map((area) => AREA_LABEL[area]).join(", ");
    const group = groups.get(key) ?? {
      key,
      title:
        reflected.length === 0
          ? "반영 영역을 따로 확인할 대학"
          : excluded.length === 0
            ? "네 영역을 모두 반영하는 대학"
            : `${names} 영역을 반영하는 대학`,
      lead:
        reflected.length === 0
          ? "영역별 점수 내역이 없어 환산점수만 비교했습니다."
          : excluded.length === 0
            ? "국어, 수학, 영어, 탐구가 모두 점수에 들어가는 반영방식입니다."
            : `${excluded.map((area) => AREA_LABEL[area]).join(", ")} 영역이 점수에서 빠지는 반영방식입니다.`,
      items: [],
    };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
};

/** 영역별로 받는 점수 칸. 만점은 PART 4 계산 내역에 싣고 여기서는 받은 점수만 보인다 */
const MethodTiles = ({ item }: { item: AdvantageItem }) => {
  const { breakdown } = item;
  if (!breakdown) return null;
  return (
    <div className={styles.scoreTable}>
      {breakdown.areas
        .filter((area) => area.ratio > 0 || area.earned > 0)
        .map((area) => (
          <div key={area.area} className={styles.scoreCell}>
            <span className={styles.scoreCellLabel}>
              {AREA_LABEL[area.area]} {formatPoint(area.ratio)}%
            </span>
            <span className={styles.scoreCellValue}>
              {formatPoint(area.earned)}
            </span>
          </div>
        ))}
      {!!breakdown.englishAdjustment && (
        <div className={styles.scoreCell}>
          <span className={styles.scoreCellLabel}>영어</span>
          <span className={styles.scoreCellValue}>
            {formatSignedPoint(breakdown.englishAdjustment)}
          </span>
        </div>
      )}
      {breakdown.historyAdjustment !== 0 && (
        <div className={styles.scoreCell}>
          <span className={styles.scoreCellLabel}>한국사</span>
          <span className={styles.scoreCellValue}>
            {formatSignedPoint(breakdown.historyAdjustment)}
          </span>
        </div>
      )}
      {breakdown.bonusAdjustment !== 0 && (
        <div className={styles.scoreCell}>
          <span className={styles.scoreCellLabel}>가산점</span>
          <span className={styles.scoreCellValue}>
            {formatSignedPoint(breakdown.bonusAdjustment)}
          </span>
        </div>
      )}
      {!!breakdown.baseScore && (
        <div className={styles.scoreCell}>
          <span className={styles.scoreCellLabel}>기본점수</span>
          <span className={styles.scoreCellValue}>
            {formatPoint(breakdown.baseScore)}
          </span>
        </div>
      )}
      <div className={`${styles.scoreCell} ${styles.scoreCellTotal}`}>
        <span className={styles.scoreCellLabel}>내 점수</span>
        <span className={styles.scoreCellValue}>
          {formatPoint(breakdown.convertedScore)}
        </span>
      </div>
      {item.judgement && (
        <div
          className={`${styles.scoreCell} ${styles.scoreCellTotal}`}
          style={toneStyleOf(item.judgement.tier)}
        >
          <span className={styles.scoreCellLabel}>
            기준컷 대비 ({METRIC_NAME[item.judgement.metric]})
          </span>
          <span className={`${styles.scoreCellValue} ${styles.toneText}`}>
            {formatGapPoints(item.judgement.gapPoints)}
          </span>
        </div>
      )}
    </div>
  );
};

interface JeongsiUniversityMatchRendererProps {
  data: JeongsiUniversityMatchSection;
  partNumber: string;
}

export const JeongsiUniversityMatchRenderer = ({
  data,
  partNumber,
}: JeongsiUniversityMatchRendererProps) => {
  const { items, overallComment } = data;
  const groups = groupByMethod(items);

  return (
    <>
      <JeongsiPartHeading
        partNumber={partNumber}
        title={data.title}
        lead="지원 후보를 점수에 들어가는 영역이 같은 대학끼리 묶었습니다. 같은 성적도 어느 영역을 얼마나 반영하느냐에 따라 환산점수가 달라집니다."
      />

      {items.length === 0 && (
        <div className={styles.emptyNotice}>
          희망 조건에 맞는 대학이 산출되지 않았습니다.
        </div>
      )}

      {/* 묶음 제목은 첫 대학과 한 블록으로 묶어 쪽 끝에 제목만 남지 않게 한다 */}
      {groups.flatMap((group) =>
        group.items.map((item, index) => {
          const card = (
            <div
              key={`${item.university}-${item.department}-${item.group}`}
              className={styles.methodCard}
            >
              <div className={styles.rankTitleRow}>
                <span className={styles.rankTitle}>
                  {item.university}{" "}
                  <span className={styles.rankDept}>{item.department}</span>
                </span>
                <span className={styles.chipRow}>
                  <JeongsiGroupChip group={item.group} />
                  {item.judgement && (
                    <JeongsiTierBadge tier={item.judgement.tier} />
                  )}
                </span>
              </div>
              <MethodTiles item={item} />
              <p className={styles.rankReason}>{item.reason}</p>
            </div>
          );
          return index === 0 ? (
            <div key={`group-${group.key}`} className={styles.methodGroup}>
              <div className={styles.methodGroupHead}>
                <span className={styles.methodGroupTitle}>{group.title}</span>
                <p className={styles.partLead}>{group.lead}</p>
              </div>
              {card}
            </div>
          ) : (
            card
          );
        })
      )}

      <div className={styles.insightBox}>
        <span className={styles.insightLabel}>반영방식 총평</span>
        <p className={styles.insightText}>{overallComment}</p>
      </div>
    </>
  );
};
