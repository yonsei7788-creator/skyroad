import type {
  JeongsiRecommendationSection,
  RecommendationItem,
} from "@/libs/jeongsi/report-types";
import type { AdmissionGroup } from "@/libs/jeongsi/types";

import { JeongsiTierBadge, TIER_ORDER, toneStyleOf } from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { JeongsiCriteriaTable } from "./JeongsiCriteriaTable";
import { JeongsiPartHeading } from "./JeongsiPartHeading";
import { formatGapPoints, formatJudgementValue } from "./judgement-format";

interface JeongsiRecommendationRendererProps {
  data: JeongsiRecommendationSection;
  partNumber: string;
}

const GROUPS: AdmissionGroup[] = ["가", "나", "다"];

const nameOf = (item: RecommendationItem): string =>
  `${item.university} ${item.department}`;

/** 표에 적는 내 값과 기준컷. 판정 근거가 없는 예전 리포트는 환산점수로 본다 */
const valuesOf = (
  item: RecommendationItem
): { student: number; cut: number | null; gap: number | null } => {
  const { judgement } = item;
  if (judgement) {
    return {
      student: judgement.studentValue,
      cut: judgement.referenceCut,
      gap: judgement.gapPoints,
    };
  }
  return {
    student: item.convertedScore,
    cut: item.referenceCut,
    gap:
      item.referenceCut === null
        ? null
        : item.convertedScore - item.referenceCut,
  };
};

const tierOf = (
  item: RecommendationItem,
  fallback: (typeof TIER_ORDER)[number]
): (typeof TIER_ORDER)[number] => item.judgement?.tier ?? fallback;

/**
 * 군별 선택 기준 문장. 표에 있는 값만으로 쓴다. 여유는 만점 대비 격차로 견주고
 * (대학마다 만점이 달라 점수 차이는 서로 비교되지 않는다) 표기는 점수로 한다.
 */
const composeGroupGuide = (
  group: AdmissionGroup,
  items: RecommendationItem[]
): string => {
  const lines = [
    `${group}군에서는 한 곳에만 지원할 수 있어, 아래 ${items.length}곳 가운데 하나를 고릅니다.`,
  ];
  const withGap = items.filter((item) => item.gapRatio !== null);
  if (withGap.length >= 2) {
    const sorted = [...withGap].sort(
      (a, b) => (b.gapRatio ?? 0) - (a.gapRatio ?? 0)
    );
    const [widest] = sorted;
    const narrowest = sorted[sorted.length - 1];
    lines.push(
      `만점 대비로 견준 기준컷 여유는 ${nameOf(widest)}(${formatGapPoints(valuesOf(widest).gap ?? 0)})에서 가장 크고, ${nameOf(narrowest)}(${formatGapPoints(valuesOf(narrowest).gap ?? 0)})에서 가장 작습니다.`
    );
  }
  if (items.length >= 2) {
    const [largest] = [...items].sort((a, b) => b.quota - a.quota);
    const [smallest] = [...items].sort((a, b) => a.quota - b.quota);
    if (largest.quota !== smallest.quota) {
      lines.push(
        `최초 모집인원은 ${nameOf(largest)}(${largest.quota}명)에서 가장 많고, ${nameOf(smallest)}(${smallest.quota}명)에서 가장 적습니다. 인원이 적을수록 합격선이 해마다 크게 움직입니다.`
      );
    }
  }
  return lines.join(" ");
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

  // 군 → 구분(상향, 소신, 적정, 안정) 순서로 편다
  const listed = TIER_ORDER.flatMap((tier) =>
    (groups.find((group) => group.tier === tier)?.items ?? []).map((item) => ({
      item,
      tier: tierOf(item, tier),
    }))
  );
  const byGroup = GROUPS.map((group) => ({
    group,
    rows: listed.filter(({ item }) => item.group === group),
  }));
  const filledGroups = byGroup.filter(({ rows }) => rows.length > 0);
  const emptyGroups = byGroup.filter(({ rows }) => rows.length === 0);
  const universityCount = new Set(listed.map(({ item }) => item.university))
    .size;
  const combinationCount = filledGroups.reduce(
    (product, { rows }) => product * rows.length,
    1
  );
  const hasJudgement = listed.some(({ item }) => item.judgement);
  const hasSafe = listed.some(({ tier }) => tier === "안정");

  return (
    <>
      {/* Block 1: 제목 + 전체 후보 표 */}
      <div>
        <JeongsiPartHeading
          partNumber={partNumber}
          title={data.title}
          lead={
            listed.length === 0 ? (
              "희망 조건에 맞는 지원 후보가 산출되지 않았습니다."
            ) : (
              <>
                지원 후보는{" "}
                <b>
                  {universityCount}개 대학, {listed.length}개 모집단위
                </b>
                입니다.{" "}
                {filledGroups
                  .map(({ group, rows }) => `${group}군 ${rows.length}곳`)
                  .join(", ")}
                에서 군마다 한 곳씩 고르면 원서 조합은 {combinationCount}
                가지입니다.
                {emptyGroups.length > 0 &&
                  ` ${emptyGroups.map(({ group }) => `${group}군`).join(", ")}은 현재 조건에서 후보가 없습니다.`}
                {!hasSafe &&
                  (safetyReview && safetyReview.length > 0
                    ? " 안정 검토 후보가 없어, 범위를 넓혀 찾은 추가 검토 대상을 아래에 따로 실었습니다."
                    : " 범위를 같은 대계열까지 넓혀도 안정 검토 구간인 곳은 찾지 못했습니다.")}
              </>
            )
          }
        />
        {listed.length > 0 && (
          <table className={styles.dataTable}>
            <thead>
              <tr>
                <th>군</th>
                <th className={styles.cellLeft}>대학 및 모집단위</th>
                <th>최초 인원</th>
                <th>내 점수</th>
                <th>기준컷</th>
                <th>차이</th>
                <th>판단</th>
              </tr>
            </thead>
            <tbody>
              {byGroup.flatMap(({ rows }) =>
                rows.map(({ item, tier }) => {
                  const values = valuesOf(item);
                  return (
                    <tr key={`${nameOf(item)}-${item.group}`}>
                      <td className={styles.cellBold}>{item.group}</td>
                      <td className={styles.cellLeft}>
                        <b>{item.university}</b> {item.department}
                      </td>
                      <td>{item.quota}명</td>
                      <td>{formatJudgementValue(values.student)}</td>
                      <td>
                        {values.cut === null
                          ? "—"
                          : formatJudgementValue(values.cut)}
                      </td>
                      <td
                        className={`${styles.cellBold} ${styles.toneText}`}
                        style={toneStyleOf(tier)}
                      >
                        {values.gap === null
                          ? "—"
                          : formatGapPoints(values.gap)}
                      </td>
                      <td>
                        <JeongsiTierBadge tier={tier} />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* 표 읽는 법. 목록을 그대로 읽으면 오해할 수 있는 전제를 함께 싣는다 */}
      {listed.length > 0 && (
        <div className={styles.noticeBox}>
          <span className={styles.noticeLabel}>표 읽는 법</span>
          <p className={styles.noticeText}>
            차이는 올해 환산식으로 계산한 내 점수에서 기준컷을 뺀 값입니다.
            기준컷은 공개된 최종등록자 70% 컷으로 만들었고, 평균 백분위 입결만
            공개한 대학은 백분위로 비교했습니다. 대학마다 만점과 계산법이 달라
            차이가 큰 순서가 합격 가능성 순서는 아닙니다. 같은 차이여도
            모집인원이 적거나 입결이 한 해뿐이면 판단을 한 단계 보수적으로
            두었습니다.
          </p>
          {notices.map((notice, index) => (
            <p key={`notice-${index}`} className={styles.noticeText}>
              {notice}
            </p>
          ))}
        </div>
      )}

      {/* 군별 후보 비교. 군 제목은 첫 후보와 한 블록으로 묶는다 */}
      {filledGroups.flatMap(({ group, rows }) => [
        ...rows.map(({ item, tier }, index) => {
          const card = (
            <div key={`${group}-${nameOf(item)}`} className={styles.methodCard}>
              <div className={styles.rankTitleRow}>
                <span className={styles.rankTitle}>
                  {item.university}{" "}
                  <span className={styles.rankDept}>{item.department}</span>
                  {item.outsideTargetCategory && (
                    <span className={styles.outsideChip}>
                      {item.fitKind === "other"
                        ? "관심 분야 외"
                        : item.fitKind === "sameField"
                          ? "동일 계열"
                          : item.fitKind === "open"
                            ? "자유전공"
                            : "유사 전공"}
                    </span>
                  )}
                </span>
                <JeongsiTierBadge tier={tier} />
              </div>
              <p className={styles.recComment}>{item.comment}</p>
              {item.conversionNote && (
                <p className={styles.recNote}>
                  환산점수: {item.conversionNote}
                </p>
              )}
              {(item.suneungWeight !== undefined || item.selectionNote) && (
                <p className={styles.recNote}>
                  수능 {item.suneungWeight ?? 100}% 전형
                  {item.selectionNote
                    ? `, 수능 외 요소: ${item.selectionNote}`
                    : ""}
                  . 판단은 수능 성적만으로 본 위치입니다.
                </p>
              )}
            </div>
          );
          return index === 0 ? (
            <div
              key={`group-${group}`}
              className={styles.methodGroup}
              data-page-break="before"
            >
              <div className={styles.methodGroupHead}>
                <span className={styles.methodGroupTitle}>
                  {group}군 지원 후보 비교
                </span>
              </div>
              {card}
            </div>
          ) : (
            card
          );
        }),
        <div key={`guide-${group}`} className={styles.insightBox}>
          <span className={styles.insightLabel}>{group}군 선택 기준</span>
          <p className={styles.insightText}>
            {composeGroupGuide(
              group,
              rows.map(({ item }) => item)
            )}
          </p>
        </div>,
      ])}

      {/* 판단 기준. 학생이 어느 대학의 판단을 물어도 이 표로 설명된다 */}
      {hasJudgement && <JeongsiCriteriaTable />}

      {/* 안정 추천이 없을 때 범위를 넓혀 찾은 곳 */}
      {safetyReview && safetyReview.length > 0 && (
        <div className={styles.explainPanel}>
          <span className={styles.explainPanelTitle}>
            추가 비교: 안정 검토 후보를 어디까지 넓힐 수 있을까
          </span>
          <p className={styles.notComparedReason}>
            안정 추천이 한 곳 이하라, 추천 목록 밖에서 기준컷 대비 여유가 안정
            하한(+4.0%) 이상인 곳을 희망 학과와 같은 분류, 희망 계열 안의 남은
            전공, 그다음 같은 대계열 순으로 찾았습니다. 원서 조합에는 넣지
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
            추가 비교: 검토했지만 후보에 넣지 않은 곳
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
