import { Fragment } from "react";

import type {
  CutComparison,
  JeongsiRecommendationSection,
  RecommendationItem,
  UnitJudgement,
} from "@/libs/jeongsi/report-types";

import { TIER_ORDER, toneStyleOf } from "./JeongsiBadge";
import type { RecommendableTier } from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { JeongsiCriteriaTable } from "./JeongsiCriteriaTable";
import { JeongsiPartHeading } from "./JeongsiPartHeading";
import {
  BAND_EDGES,
  METRIC_NAME,
  describeAdmitPosition,
  formatGapPoints,
  formatGapRatio,
  formatJudgementValue,
  formatPassRate,
  formatResultYears,
  toAxisPercent,
} from "./judgement-format";

interface JeongsiRecommendationRendererProps {
  data: JeongsiRecommendationSection;
  partNumber: string;
}

/**
 * 판정 근거가 생기기 전(2026-11-14)에 저장된 리포트용 비교값.
 * cutComparison 도 없으면 컷이 전부 환산점수 기준이던 시절의 값으로 복원한다.
 */
const resolveComparison = (item: RecommendationItem): CutComparison | null => {
  if (item.cutComparison !== undefined) {
    return item.cutComparison;
  }
  if (item.referenceCut === null) {
    return null;
  }
  return {
    metric: "convertedScore",
    studentValue: item.convertedScore,
    referenceCut: item.referenceCut,
    previousYear: null,
  };
};

/** 모든 대학 공통 축(스나이핑 하한 ~ 안정 상한) 위의 내 위치 */
const PositionBar = ({ judgement }: { judgement: UnitJudgement }) => (
  <div className={styles.bandTrack}>
    <div
      className={`${styles.bandZone} ${styles.bandSnipe}`}
      style={{ left: 0, width: `${BAND_EDGES.상향}%` }}
    />
    <div
      className={`${styles.bandZone} ${styles.bandReach}`}
      style={{
        left: `${BAND_EDGES.상향}%`,
        width: `${BAND_EDGES.적정 - BAND_EDGES.상향}%`,
      }}
    />
    <div
      className={`${styles.bandZone} ${styles.bandMatch}`}
      style={{
        left: `${BAND_EDGES.적정}%`,
        width: `${BAND_EDGES.안정 - BAND_EDGES.적정}%`,
      }}
    />
    <div
      className={`${styles.bandZone} ${styles.bandSafety}`}
      style={{ left: `${BAND_EDGES.안정}%`, right: 0 }}
    />
    <div
      className={styles.bandMarker}
      style={{ left: `${toAxisPercent(judgement.gapRatio)}%` }}
    />
  </div>
);

interface RecommendationRowProps {
  item: RecommendationItem;
  style: React.CSSProperties;
}

const RecommendationRow = ({ item, style }: RecommendationRowProps) => {
  const { judgement } = item;
  const legacy = judgement ? null : resolveComparison(item);

  return (
    <div className={styles.recItem} style={style}>
      <div className={styles.recRow}>
        <span className={styles.recName}>
          <b>{item.university}</b> <span>{item.department}</span>
          {item.outsideTargetCategory && (
            <span className={styles.outsideChip}>
              {item.fitKind === "sameField" ? "동일 계열" : "유사 전공"}
            </span>
          )}
          {judgement && (
            <span className={styles.recBasis}>
              {METRIC_NAME[judgement.metric]} 비교 /{" "}
              {formatResultYears(judgement)}
              {describeAdmitPosition(judgement) &&
                ` / ${describeAdmitPosition(judgement)?.short}`}
            </span>
          )}
        </span>
        <span className={styles.alignCenter}>{item.group}</span>
        <span className={styles.alignRight}>
          {judgement
            ? formatJudgementValue(judgement.studentValue)
            : legacy
              ? formatJudgementValue(legacy.studentValue)
              : "—"}
        </span>
        <span className={styles.alignRight}>
          {judgement
            ? formatJudgementValue(judgement.referenceCut)
            : legacy
              ? formatJudgementValue(legacy.referenceCut)
              : "—"}
        </span>
        <div className={styles.gapCell}>
          {judgement ? (
            <>
              <PositionBar judgement={judgement} />
              <span className={styles.gapValue}>
                {formatGapPoints(judgement.gapPoints)}
                <span className={styles.passRate}>
                  {judgement.metric === "convertedScore"
                    ? `만점 대비 ${formatGapRatio(judgement.gapRatio)}%`
                    : `${formatGapRatio(judgement.gapRatio)}백분위점`}
                </span>
              </span>
            </>
          ) : legacy ? (
            <span className={styles.gapValue}>
              {formatGapPoints(legacy.studentValue - legacy.referenceCut)}
            </span>
          ) : (
            <span className={styles.muted}>비교 불가</span>
          )}
        </div>
        <span className={`${styles.alignRight} ${styles.toneText}`}>
          {judgement?.historicalPassRate != null
            ? formatPassRate(judgement.historicalPassRate)
            : "—"}
        </span>
      </div>
      <p className={styles.recComment}>{item.comment}</p>
      {item.conversionNote && (
        <p className={styles.recNote}>환산점수: {item.conversionNote}</p>
      )}
      {(item.suneungWeight !== undefined || item.selectionNote) && (
        <p className={styles.recNote}>
          수능 {item.suneungWeight ?? 100}% 전형
          {item.selectionNote ? `, 수능 외 요소: ${item.selectionNote}` : ""}.
          구분은 수능 성적만으로 본 위치입니다.
        </p>
      )}
    </div>
  );
};

export const JeongsiRecommendationRenderer = ({
  data,
  partNumber,
}: JeongsiRecommendationRendererProps) => {
  const {
    groups,
    notices,
    overallComment,
    notListed,
    notCompared,
    percentileReference,
    safetyReview,
  } = data;

  const orderedGroups = TIER_ORDER.map((tier) =>
    groups.find((group) => group.tier === tier)
  ).filter((group): group is (typeof groups)[number] => group !== undefined);

  const countOf = (tier: RecommendableTier): number =>
    orderedGroups.find((group) => group.tier === tier)?.items.length ?? 0;
  // 스나이핑 칸은 고른 곳이 있을 때만 요약에 보인다
  const summaryTiers = TIER_ORDER.filter(
    (tier) => tier !== "소신" || countOf(tier) > 0
  );

  const listedItems = orderedGroups.flatMap((group) => group.items);
  const universityCount = new Set(listedItems.map((item) => item.university))
    .size;

  const sameFieldCount = listedItems.filter(
    (item) => item.fitKind === "sameField"
  ).length;
  const similarCount =
    listedItems.filter((item) => item.outsideTargetCategory).length -
    sameFieldCount;
  const exactCount = listedItems.length - similarCount - sameFieldCount;
  // 같은 군에서는 한 곳만 쓸 수 있다는 관계를 첫머리에 밝힌다(컨설턴트 피드백 2026-12-12)
  const groupCounts = (["가", "나", "다"] as const).map((group) => ({
    group,
    count: listedItems.filter((item) => item.group === group).length,
  }));
  const filledGroups = groupCounts.filter(({ count }) => count > 0);
  const emptyGroups = groupCounts.filter(({ count }) => count === 0);
  const groupChoice =
    filledGroups.length === 1
      ? `실제로는 ${filledGroups[0].group}군에서 1곳을 선택합니다.`
      : `${filledGroups.map(({ group, count }) => `${group}군 후보 ${count}곳`).join(", ")} 중 군마다 한 곳을 선택합니다.`;
  const emptyGroupNote =
    emptyGroups.length > 0
      ? ` ${emptyGroups.map(({ group }) => `${group}군`).join(", ")}은 현재 추천 조건에서 후보 없음입니다.`
      : "";

  // 안정 후보가 없으면 무엇을 넓혀 볼 수 있는지 안내한다(컨설턴트 공통 코멘트 2026-12-12)
  const noSafeNote =
    countOf("안정") === 0
      ? safetyReview && safetyReview.length > 0
        ? " 현재 목록에는 안정 후보가 없어, 범위를 넓혀 찾은 추가 검토 대상을 목록 아래에 따로 실었습니다."
        : " 현재 목록에는 안정 후보가 없습니다. 범위를 같은 대계열까지 넓혀도 기준컷 대비 여유가 안정 구간인 곳을 찾지 못했습니다."
      : "";

  const hasJudgement = orderedGroups.some((group) =>
    group.items.some((item) => item.judgement)
  );

  return (
    <>
      {/* Block 1: 제목 + 구분별 개수 */}
      <div>
        <JeongsiPartHeading
          partNumber={partNumber}
          title={data.title}
          lead={
            <>
              <b>내 대학별 환산점수</b>를 그 대학의 환산점수 입결과 비교해 상향,
              적정, 안정을 나눴습니다. 평균 백분위 입결만 공개한 대학은 백분위로
              비교했고 항목에 표시했습니다. 최종 목록은{" "}
              <b>
                {universityCount}개 대학, {listedItems.length}개 모집단위
              </b>
              입니다.
              {listedItems.length > 0 && (
                <>
                  {" "}
                  희망 전공과 직접 일치하는 곳이 {exactCount}곳, 유사 전공이{" "}
                  {similarCount}곳, 계열만 같은 다른 전공이 {sameFieldCount}
                  곳입니다. {groupChoice}
                  {emptyGroupNote}
                  {noSafeNote}
                </>
              )}
            </>
          }
        />
        <div
          className={`${styles.tierSummary} ${styles.tierSummaryGap}`}
          style={{
            gridTemplateColumns: `repeat(${summaryTiers.length}, minmax(0, 1fr))`,
          }}
        >
          {summaryTiers.map((tier) => (
            <div
              key={tier}
              className={styles.tierSummaryCell}
              style={toneStyleOf(tier)}
            >
              <span className={styles.tierSummaryName}>{tier}</span>
              <span className={styles.tierSummaryCount}>
                <b>{countOf(tier)}</b>곳
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 판정 기준. 학생이 어느 대학의 구분을 물어도 이 표로 설명된다 */}
      {hasJudgement && <JeongsiCriteriaTable />}

      {/* 목록을 그대로 읽으면 오해할 수 있는 전제. 표보다 먼저 읽혀야 한다 */}
      {notices.length > 0 && (
        <div className={styles.noticeBox}>
          <span className={styles.noticeLabel}>먼저 확인하세요</span>
          {notices.map((notice, index) => (
            <p key={`notice-${index}`} className={styles.noticeText}>
              {notice}
            </p>
          ))}
        </div>
      )}

      {/* Block 2~N: 구분별 표.
          구분 머리(머리행·구분명)는 첫 대학과 한 블록으로 묶고, 나머지 대학은
          한 곳씩 독립 블록으로 둔다. 그래야 표가 대학 단위로 쪽을 넘긴다. */}
      {orderedGroups.map((group) => {
        const [firstItem, ...restItems] = group.items;
        const toneStyle = toneStyleOf(group.tier);
        const renderRow = (item: RecommendationItem) => (
          <RecommendationRow
            key={`${item.university}-${item.department}-${item.group}`}
            item={item}
            style={
              item.judgement && item.judgement.tier !== group.tier
                ? toneStyleOf(item.judgement.tier)
                : toneStyle
            }
          />
        );

        return (
          <Fragment key={group.tier}>
            <div className={styles.recTable} style={toneStyle}>
              <div className={styles.recHeadRow}>
                <span>대학 / 학과</span>
                <span className={styles.alignCenter}>군</span>
                <span className={styles.alignRight}>내 값</span>
                <span className={styles.alignRight}>기준컷</span>
                <span>기준컷 대비 (소신, 상향, 적정, 안정)</span>
                <span className={styles.alignRight}>
                  과거 유사 모집단위의 70%컷 초과 비율
                </span>
              </div>
              <div className={styles.recTierLabel}>{group.tier}</div>
              {firstItem === undefined ? (
                <div className={styles.recItem}>
                  <span className={styles.muted}>
                    이 구분에 해당하는 대학이 없습니다.
                  </span>
                </div>
              ) : (
                renderRow(firstItem)
              )}
            </div>
            {restItems.map((item) => renderRow(item))}
          </Fragment>
        );
      })}

      {/* 안정 추천이 없을 때 범위를 넓혀 찾은 곳 */}
      {safetyReview && safetyReview.length > 0 && (
        <div className={styles.explainPanel}>
          <span className={styles.explainPanelTitle}>
            안정 후보가 없어 추가로 검토할 곳
          </span>
          <p className={styles.notComparedReason}>
            추천 목록 밖에서 기준컷 대비 여유가 안정 구간인 곳을 희망 계열 안의
            남은 전공, 그다음 같은 대계열 순으로 찾았습니다. 원서 조합에는 넣지
            않았으니, 받쳐 줄 원서가 필요하면 이 중에서 전공을 확인해 검토해
            보세요.
          </p>
          <div className={styles.ruledList}>
            {safetyReview.map((row) => (
              <div
                key={`${row.university}-${row.department}-${row.group}`}
                className={styles.notListedRow}
              >
                <span className={styles.notListedName}>
                  <b>{row.university}</b> {row.department} ({row.group}군)
                </span>
                <span className={styles.notListedReason}>{row.reason}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 환산점수 입결이 없어 구분 판정 없이 백분위 차이만 보이는 곳 */}
      {percentileReference && percentileReference.length > 0 && (
        <div className={styles.explainPanel}>
          <span className={styles.explainPanelTitle}>
            백분위 입결로만 비교한 곳 (참고)
          </span>
          <p className={styles.notComparedReason}>
            환산점수 입결이 공개되지 않아, 공개된 백분위 70% 컷으로 만든
            기준컷(공개된 해의 값, 두 해가 모두 있으면 가중평균)과 같은 기준의
            내 백분위를 비교했습니다. 위 추천 목록에 싣지 않은 곳이며, 영어와
            대학별 반영비율이 빠진 값이라 참고용으로만 보입니다. 지원을
            검토한다면 모집요강의 환산식으로 다시 확인하세요.
          </p>
          <div className={styles.ruledList}>
            {percentileReference.map((row) => (
              <div key={row.unitKey} className={styles.notListedRow}>
                <span className={styles.notListedName}>
                  <b>{row.university}</b> {row.department} ({row.group}군)
                </span>
                <span className={styles.notListedReason}>
                  내 백분위 {row.studentValue.toFixed(1)} / 기준컷{" "}
                  {row.referenceCut.toFixed(1)} / 차이{" "}
                  {row.gap >= 0 ? "+" : "−"}
                  {Math.abs(row.gap).toFixed(1)}
                  {row.latestCut &&
                    ` (${row.latestCut.year} 70% 컷 ${row.latestCut.cut})`}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 같은 분류인데 목록에 없는 곳과 비교하지 못한 곳. "왜 이 대학은 없나"에 답한다 */}
      {notListed && notListed.length > 0 && (
        <div className={styles.explainPanel}>
          <span className={styles.explainPanelTitle}>
            비교했지만 목록에 넣지 않은 곳
          </span>
          <div className={styles.ruledList}>
            {notListed.map((row) => (
              <div
                key={`${row.university}-${row.department}-${row.group}`}
                className={styles.notListedRow}
              >
                <span className={styles.notListedName}>
                  <b>{row.university}</b> {row.department} ({row.group}군)
                </span>
                <span className={styles.notListedReason}>{row.reason}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {notCompared && notCompared.length > 0 && (
        <div className={styles.explainPanel}>
          <span className={styles.explainPanelTitle}>
            희망 학과와 같은 분류지만 같은 기준으로 비교하지 못한 곳
          </span>
          {notCompared.map((group) => (
            <div key={group.reason} className={styles.notComparedGroup}>
              <p className={styles.notComparedReason}>{group.reason}</p>
              <p className={styles.notComparedUnits}>
                {group.units.join(", ")}
                {group.moreCount ? ` 외 ${group.moreCount}곳` : ""}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* 최종 블록: 지원 전략 */}
      <div className={styles.insightBox}>
        <span className={styles.insightLabel}>지원 전략</span>
        <p className={styles.insightText}>{overallComment}</p>
      </div>
    </>
  );
};
