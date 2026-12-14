import { CUT_METRIC_LABEL } from "@/libs/jeongsi/report/cut-format";
import type {
  ConversionTableInfo,
  UnitExplanation,
} from "@/libs/jeongsi/report-types";
import type {
  CutComparison,
  JeongsiUniversityDetailSection,
  UniversityDetailItem,
} from "@/libs/jeongsi/report-types";
import type { AdmissionGroup, ResultMetric } from "@/libs/jeongsi/types";

import {
  JeongsiChanceBadge,
  JeongsiGroupChip,
  JeongsiTierBadge,
  tierLabelOf,
  toneStyleOf,
} from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { ScoreTable } from "./JeongsiUniversityMatchRenderer";
import {
  describeAdmitPosition,
  formatGapPoints,
  formatJudgementValue,
  formatPassRate,
  formatResultYears,
  formatSafeCapReason,
} from "./judgement-format";

interface JeongsiUniversityDetailRendererProps {
  data: JeongsiUniversityDetailSection;
  partNumber: string;
}

const UNIT: Record<ResultMetric, string> = {
  percentile: "백분위점",
  convertedScore: "점",
};

const STUDENT_LABEL: Record<ResultMetric, string> = {
  percentile: "나",
  convertedScore: "내 환산점수",
};

/** 위치 축 라벨이 가장자리에서 잘리지 않도록 가운데 정렬 기준점을 안쪽에 둔다 */
const LABEL_EDGE_PERCENT = 7;

/** 두 라벨이 이 거리(%)보다 가까우면 위아래로 엇갈려 놓는다 */
const LABEL_COLLISION_PERCENT = 14;

const formatSigned = (value: number): string =>
  `${value > 0 ? "+" : value < 0 ? "−" : "±"}${Math.abs(value).toFixed(1)}`;

const clampLabel = (percent: number): number =>
  Math.min(100 - LABEL_EDGE_PERCENT, Math.max(LABEL_EDGE_PERCENT, percent));

/**
 * 컷 비교값. cutComparison 이 생기기 전에 저장된 리포트는 컷이 전부
 * 환산점수 기준이었으므로 그 기준으로 복원한다.
 */
const resolveComparison = (
  item: UniversityDetailItem
): CutComparison | null => {
  if (item.cutComparison !== undefined) {
    return item.cutComparison;
  }
  if (item.referenceCut === null) {
    return null;
  }
  const latest = [...item.cutHistory]
    .sort((a, b) => b.year - a.year)
    .find((entry) => entry.cut !== null);
  return {
    metric: "convertedScore",
    studentValue: item.convertedScore,
    referenceCut: item.referenceCut,
    previousYear:
      latest && latest.cut !== null
        ? { year: latest.year, cut: latest.cut }
        : null,
  };
};

interface AxisWindow {
  min: number;
  max: number;
}

/**
 * 위치 축의 표시 구간. 0부터 그리면 내 값과 컷이 한쪽 끝에 몰려 구분이
 * 안 되므로 값이 모인 구간만 보여주고, 축 양 끝 값을 함께 적는다.
 */
const buildAxisWindow = (values: number[]): AxisWindow => {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * 0.2, 1);
  return { min: Math.floor(min - padding), max: Math.ceil(max + padding) };
};

const toPercent = (value: number, window: AxisWindow): number =>
  ((value - window.min) / (window.max - window.min)) * 100;

interface PositionAxisProps {
  comparison: CutComparison;
  cuts: { year: number; cut: number }[];
}

const PositionAxis = ({ comparison, cuts }: PositionAxisProps) => {
  const { studentValue, referenceCut, metric } = comparison;
  const window = buildAxisWindow([
    studentValue,
    referenceCut,
    ...cuts.map((entry) => entry.cut),
  ]);
  const meX = toPercent(studentValue, window);
  const cutX = toPercent(referenceCut, window);
  const labelsCollide = Math.abs(meX - cutX) < LABEL_COLLISION_PERCENT;

  return (
    <>
      <div className={`${styles.blockTitle} ${styles.positionTitle}`}>
        내 위치{" "}
        <span className={styles.blockTitleSub}>
          / {CUT_METRIC_LABEL[metric]} 기준, 축 {window.min}–{window.max}
        </span>
      </div>
      <div className={styles.positionAxis}>
        <div className={styles.positionTrack} />
        <div className={styles.positionPass} style={{ left: `${cutX}%` }} />
        <div className={styles.positionCut} style={{ left: `${cutX}%` }} />
        <span
          className={styles.positionLabel}
          style={{
            left: `${clampLabel(cutX)}%`,
            top: labelsCollide ? -38 : -20,
            color: "var(--tone-fg)",
          }}
        >
          기준컷 {referenceCut.toFixed(1)}
        </span>

        {/* 값이 가까운 연도 라벨끼리 겹치지 않도록 값 순서대로 두 줄에 번갈아 놓는다 */}
        {[...cuts]
          .sort((a, b) => a.cut - b.cut)
          .map((entry, index) => {
            const x = toPercent(entry.cut, window);
            return (
              <div key={entry.year}>
                <div
                  className={styles.positionTick}
                  style={{ left: `${x}%` }}
                />
                <span
                  className={styles.positionTickLabel}
                  style={{
                    left: `${clampLabel(x)}%`,
                    top: 38 + (index % 2) * 14,
                  }}
                >
                  {entry.year} 컷 {entry.cut}
                </span>
              </div>
            );
          })}

        <div className={styles.positionMe} style={{ left: `${meX}%` }} />
        <span
          className={styles.positionLabel}
          style={{ left: `${clampLabel(meX)}%`, top: -20 }}
        >
          {STUDENT_LABEL[metric]} {studentValue.toFixed(1)}
        </span>

        <span className={styles.positionEnd} style={{ left: 0 }}>
          {window.min}
        </span>
        <span className={styles.positionEnd} style={{ right: 0 }}>
          {window.max}
        </span>
      </div>
    </>
  );
};

interface DetailProfileProps {
  item: UniversityDetailItem;
  index: number;
  /** 같은 군의 다른 후보 (없으면 null) */
  alternative: UniversityDetailItem | null;
}

const GROUPS: AdmissionGroup[] = ["가", "나", "다"];

/** 상세 둘째 쪽 분량을 맞추려고 확인할 점의 조건과 변수는 각각 이만큼만 싣는다 */
const MAX_EXPLAIN_ITEMS = 2;

/** 군 순서(가, 나, 다)로 놓는다. 군 안에서는 원래 순서를 지킨다 */
export const sortDetailItemsByGroup = (
  items: UniversityDetailItem[]
): UniversityDetailItem[] =>
  GROUPS.flatMap((group) => items.filter((item) => item.group === group));

const formatPlain = (value: number): string =>
  Number.isInteger(value) ? String(value) : value.toFixed(1);

/**
 * 계산식 한 줄. 계산 내역의 칸을 그대로 더해 환산점수가 되는지 보인다.
 * 칸의 합이 환산점수와 다르면(대학 고유 산식) 줄을 싣지 않는다.
 */
const composeFormulaLine = (item: UniversityDetailItem): string | null => {
  const { breakdown } = item;
  if (!breakdown) return null;
  const parts = [
    ...breakdown.areas.map((area) => area.earned),
    breakdown.englishAdjustment ?? 0,
    breakdown.historyAdjustment,
    breakdown.bonusAdjustment,
    breakdown.baseScore ?? 0,
  ].filter((value) => value !== 0);
  const sum = parts.reduce((total, value) => total + value, 0);
  if (parts.length < 2 || Math.abs(sum - breakdown.convertedScore) > 0.05) {
    return null;
  }
  return `${parts
    .map((value, index) =>
      index === 0
        ? formatPlain(value)
        : `${value < 0 ? "−" : "+"} ${formatPlain(Math.abs(value))}`
    )
    .join(" ")} = ${formatPlain(breakdown.convertedScore)}점`;
};

/** 전년도와 올해 모집인원, 충원 결과 (원문 값). 표에 실을 값이 없으면 null */
const QuotaTable = ({ item }: { item: UniversityDetailItem }) => {
  const latest = item.judgement?.latestAdmitCuts;
  const pass = item.judgement?.additionalPass;
  const year = latest?.year ?? pass?.year;
  if (year === undefined) return null;
  const cell = (value: number | undefined): string =>
    value === undefined ? "—" : `${value}명`;
  return (
    <div className={styles.profileColumn}>
      <span className={styles.blockTitle}>모집인원과 충원 결과</span>
      <table className={styles.dataTable}>
        <thead>
          <tr>
            <th>{year} 최초</th>
            <th>{year} 최종</th>
            <th>{year} 충원 합격</th>
            <th>2027 최초</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{cell(latest?.initialQuota)}</td>
            <td>{cell(latest?.finalQuota ?? pass?.quota)}</td>
            <td>{cell(pass?.count)}</td>
            <td className={styles.cellBold}>{item.quota}명</td>
          </tr>
        </tbody>
      </table>
      <p className={styles.notComparedReason}>
        최종 인원은 수시 이월을 더한 값입니다. 2027 최종 인원은 수시 이월 발표
        뒤에 확정되니 접수 전에 다시 확인하세요. 충원 합격 인원은 참고용이며
        판단에는 쓰지 않았습니다.
      </p>
    </div>
  );
};

/** 부호 있는 비율. 예) "+25%" */
const formatSignedPercent = (ratio: number): string => {
  const percent = Math.round(ratio * 100);
  return `${percent > 0 ? "+" : percent < 0 ? "−" : "±"}${Math.abs(percent)}%`;
};

const DetailProfile = ({ item, index, alternative }: DetailProfileProps) => {
  const formulaLine = composeFormulaLine(item);
  const cut50 = item.judgement?.latestAdmitCuts ?? null;
  const comparison = resolveComparison(item);
  const gap =
    comparison === null
      ? null
      : comparison.studentValue - comparison.referenceCut;
  const knownCuts = item.cutHistory.filter(
    (entry): entry is { year: number; cut: number } => entry.cut !== null
  );

  // totalScore 는 가산점을 뺀 기준 만점이라 가산이 붙으면 환산점수가
  // 이를 넘어선다. 오류가 아니라 가산점을 받았다는 신호이므로 명시한다.
  const exceedsBaseMax = item.convertedScore > item.totalScore;

  const specRows: [string, string][] = [
    ...(item.suneungWeight !== undefined || item.selectionNote
      ? [
          [
            "전형 요소",
            `수능 ${item.suneungWeight ?? 100}%${
              item.selectionNote ? `, ${item.selectionNote}` : ""
            } (판정은 수능 성적 기준)`,
          ] as [string, string],
        ]
      : []),
    ["반영비율", item.ratioSummary],
    ["활용지표", item.metricSummary],
    ["영어와 한국사", item.englishHistorySummary],
    // 한국사 가산과 헷갈리지 않게 선택과목 가산점임을 밝힌다
    ["선택과목 가산점", item.bonusSummary ?? "없음"],
    ["응시 제한", item.restrictionSummary ?? "제한 없음"],
  ];

  return (
    <div
      style={toneStyleOf(item.tier)}
      data-page-break={index > 0 ? "before" : undefined}
    >
      <div className={styles.profileHead}>
        <div className={styles.profileTitleBlock}>
          <span className={styles.profileOverline}>
            UNIVERSITY PROFILE {String(index + 1).padStart(2, "0")}
          </span>
          <h3 className={styles.profileTitle}>
            {item.university}{" "}
            <span className={styles.profileDept}>{item.department}</span>
          </h3>
          {item.admissionType && (
            <span className={styles.profileLink}>{item.admissionType}</span>
          )}
          {item.admissionsUrl && (
            <a
              className={styles.profileLink}
              href={item.admissionsUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              입학처 바로가기
              {item.guidePages && ` · 2027 정시 모집요강 ${item.guidePages}`}
            </a>
          )}
        </div>
        <div className={styles.profilePills}>
          <JeongsiGroupChip group={item.group} />
          <JeongsiTierBadge tier={item.tier} />
          <JeongsiChanceBadge
            passRate={item.judgement?.historicalPassRate}
            tier={item.tier}
          />
        </div>
      </div>

      <div className={styles.profileStats}>
        <div className={styles.profileStat}>
          <span className={styles.statLabel}>내 환산점수</span>
          <span className={styles.profileStatValue}>
            {item.convertedScore.toFixed(1)}
            <span className={styles.profileStatUnit}> / {item.totalScore}</span>
          </span>
          {exceedsBaseMax && (
            <span className={styles.bonusNote}>가산점 포함</span>
          )}
        </div>
        <div className={styles.profileStat}>
          <span className={styles.statLabel}>기준컷 대비</span>
          {comparison === null || gap === null ? (
            <span className={`${styles.profileStatValue} ${styles.muted}`}>
              비교 불가
            </span>
          ) : (
            <span className={`${styles.profileStatValue} ${styles.toneText}`}>
              {formatSigned(gap)}
              <span className={styles.profileStatUnit}>
                {" "}
                {UNIT[comparison.metric]}
              </span>
            </span>
          )}
        </div>
        <div className={styles.profileStat}>
          <span className={styles.statLabel}>올해 최초 모집</span>
          <span className={styles.profileStatValue}>
            {item.quota}
            <span className={styles.profileStatUnit}> 명</span>
          </span>
        </div>
        <div className={styles.profileStat}>
          <span className={styles.statLabel}>전년 경쟁률</span>
          <span className={styles.profileStatValue}>
            {item.competitionRate === null ? (
              "—"
            ) : (
              <>
                {item.competitionRate.toFixed(2)}
                <span className={styles.profileStatUnit}> : 1</span>
              </>
            )}
          </span>
        </div>
      </div>

      {comparison === null ? (
        <div className={`${styles.emptyNotice} ${styles.positionTitle}`}>
          전년도 입결이 공개되지 않아 기준컷과 비교할 수 없습니다.
        </div>
      ) : (
        <PositionAxis comparison={comparison} cuts={knownCuts} />
      )}

      <div className={`${styles.insightBox} ${styles.profileReason}`}>
        <span className={styles.insightLabel}>
          지원 판단 / {tierLabelOf(item.tier)}
        </span>
        <p className={styles.insightText}>{item.reason}</p>
      </div>

      <div className={styles.profileColumn}>
        <span className={styles.blockTitle}>
          학년도별 최종등록자 점수{" "}
          {comparison && (
            <span className={styles.blockTitleSub}>
              / {CUT_METRIC_LABEL[comparison.metric]}
            </span>
          )}
        </span>
        <table className={styles.dataTable}>
          <thead>
            <tr>
              {item.cutHistory.map((entry) => (
                <th key={entry.year}>{entry.year}학년도 70%</th>
              ))}
              {cut50 && <th>{cut50.year}학년도 50%</th>}
              {cut50 && comparison && <th>50% 대비</th>}
              {comparison && <th>판단 기준컷</th>}
            </tr>
          </thead>
          <tbody>
            <tr>
              {item.cutHistory.map((entry) => (
                <td key={entry.year}>
                  {entry.cut === null ? "미공개" : entry.cut}
                </td>
              ))}
              {cut50 && (
                <td>{cut50.cut50 === null ? "비교 보류" : cut50.cut50}</td>
              )}
              {cut50 && comparison && (
                <td>
                  {cut50.cut50 === null
                    ? "—"
                    : `${formatSigned(comparison.studentValue - cut50.cut50)}${UNIT[comparison.metric]}`}
                </td>
              )}
              {comparison && (
                <td className={styles.cellBold}>
                  {comparison.referenceCut.toFixed(1)}
                </td>
              )}
            </tr>
          </tbody>
        </table>
        {item.explanation?.tierReason[0] && (
          <p className={styles.tableNote}>{item.explanation.tierReason[0]}</p>
        )}
      </div>

      {/* 대안은 판단과 함께 첫 쪽에서 본다 */}
      {alternative && (
        <div className={styles.profileColumn}>
          <span className={styles.blockTitle}>
            같은 {item.group}군 대안 / {alternative.university}{" "}
            {alternative.department}
          </span>
          <p className={styles.notComparedReason}>
            {item.groupNote ?? composeAlternativeLine(alternative)}
          </p>
        </div>
      )}

      {/* 둘째 쪽: 반영방식과 계산 내역부터 새 쪽에서 시작한다 */}
      <div className={styles.profileSecondHead} data-page-break="soft">
        <span className={styles.profileOverline}>
          UNIVERSITY PROFILE {String(index + 1).padStart(2, "0")} / {item.group}
          군
        </span>
        <h3 className={styles.profileTitle}>
          {item.university}{" "}
          <span className={styles.profileDept}>{item.department}</span>
        </h3>
      </div>

      <div className={styles.profileColumn}>
        <span className={styles.blockTitle}>수능 반영방식</span>
        {/* 한 문단으로 적는다. 해당 없는 항목은 뺀다 */}
        <p className={styles.notComparedReason}>
          {specRows
            .filter(([, value]) => value !== "없음" && value !== "제한 없음")
            .map(([label, value]) => `${label}: ${value}`)
            .join(" / ")}
        </p>
      </div>

      {item.breakdown && (
        <div className={styles.profileColumn}>
          <span className={styles.blockTitle}>
            내 점수 계산 내역 (영역별 받은 점수 / 영역 만점)
          </span>
          <ScoreTable breakdown={item.breakdown} />
          {formulaLine && (
            <p className={styles.formulaLine}>계산식 {formulaLine}</p>
          )}
          {item.scoreNotes?.map((note) => (
            <p key={note} className={styles.notComparedReason}>
              {note}
            </p>
          ))}
        </div>
      )}

      <QuotaTable item={item} />

      {item.conversionTable && (
        <ConversionTableBlock table={item.conversionTable} />
      )}

      {item.explanation && <ExplanationBlock explanation={item.explanation} />}
    </div>
  );
};

/** 대학 환산에 쓴 탐구 변환표: 적용 학년도, 공식 출처, 과목별 백분위와 변환점수 */
/** 탐구 변환표. 상세 둘째 쪽에 들어가도록 한 문단으로 적는다 */
const ConversionTableBlock = ({ table }: { table: ConversionTableInfo }) => {
  const year =
    table.year === undefined
      ? table.label
      : `${table.year}학년도${table.scope ? ` ${table.scope}` : ""}`;
  const rows = table.rows
    .map(
      (row) =>
        `${row.subject} 백분위 ${row.percentile} → ${
          row.converted === null ? "표에 없음" : row.converted.toFixed(2)
        }`
    )
    .join(", ");
  return (
    <p className={styles.tableNote}>
      탐구 변환표준점수({year}
      {table.estimated ? `, ${table.label}` : ""}): {rows}.{" "}
      {/* 출처는 대학 공지 링크만 싣는다. 자료 수집 경로 설명은 내부 기록이다 */}
      {table.url && (
        <a href={table.url} target="_blank" rel="noopener noreferrer">
          대학 공지 ↗
        </a>
      )}
    </p>
  );
};

/** 판정 설명 (코드 작성): 왜 이 구분인지, 유리·불리, 조건, 변수, 다른 분류 근거 */
const firstSentenceOf = (text: string): string => {
  const end = text.indexOf("다. ");
  return end === -1 ? text : text.slice(0, end + 2);
};

/** 같은 군 대안 한 줄. 대학마다 만점이 달라 그 대학 안의 차이만 적는다 */
const composeAlternativeLine = (alternative: UniversityDetailItem): string => {
  const comparison = alternative.cutComparison ?? null;
  const tier = tierLabelOf(alternative.tier);
  if (!comparison) {
    return `${tier}으로 본 후보입니다. 같은 군에는 한 곳만 지원할 수 있으니 둘 중 하나를 고르시면 됩니다.`;
  }
  return `기준컷 대비 ${formatSigned(comparison.studentValue - comparison.referenceCut)}${UNIT[comparison.metric]}으로 ${tier}인 후보입니다. 같은 군에는 한 곳만 지원할 수 있으니 둘 중 하나를 고르시면 됩니다.`;
};

/** 원서 결정 전 확인할 점 (코드 작성): 다른 분류 안내, 판단이 달라지는 조건, 변수 */
const ExplanationBlock = ({
  explanation,
}: {
  explanation: UnitExplanation;
}) => (
  <div className={styles.explainPanel}>
    <span className={styles.explainPanelTitle}>원서 결정 전 확인할 점</span>
    {explanation.fitNote && (
      <p className={styles.explainText}>
        {firstSentenceOf(explanation.fitNote)}
      </p>
    )}
    {explanation.conditions.slice(0, MAX_EXPLAIN_ITEMS).map((sentence) => (
      <p key={sentence} className={styles.explainText}>
        {sentence}
      </p>
    ))}
    {explanation.variables.length > 0 && (
      <ul className={styles.explainBullets}>
        {explanation.variables.slice(0, MAX_EXPLAIN_ITEMS).map((sentence) => (
          <li key={sentence}>{sentence}</li>
        ))}
      </ul>
    )}
  </div>
);

/** 군별 최종 비교: 같은 군 후보의 모집 규모와 50% 컷 대비 위치를 한 표에 놓는다 */
const GroupComparison = ({
  group,
  items,
}: {
  group: AdmissionGroup;
  items: UniversityDetailItem[];
}) => {
  const rows = items.map((item) => {
    const latest = item.judgement?.latestAdmitCuts ?? null;
    const previous = latest?.initialQuota;
    return {
      item,
      latest,
      change: previous === undefined ? null : item.quota - previous,
    };
  });
  const [moved] = rows
    .filter(
      (row): row is typeof row & { change: number } =>
        row.change !== null && row.change !== 0
    )
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const year = rows.find((row) => row.latest)?.latest?.year;
  return (
    <div className={styles.methodCard} data-page-break="before">
      <span className={styles.methodGroupTitle}>{group}군 최종 비교</span>
      <table className={styles.dataTable}>
        <thead>
          <tr>
            <th className={styles.cellLeft}>모집단위</th>
            <th>전년 최초</th>
            <th>전년 최종</th>
            <th>올해 최초</th>
            <th>전년 50% 대비</th>
            <th>판단</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, latest }) => (
            <tr key={`${item.university}-${item.department}`}>
              <td className={styles.cellLeft}>
                <b>{item.university}</b> {item.department}
              </td>
              <td>
                {latest?.initialQuota === undefined
                  ? "—"
                  : `${latest.initialQuota}명`}
              </td>
              <td>
                {latest?.finalQuota === undefined
                  ? "—"
                  : `${latest.finalQuota}명`}
              </td>
              <td className={styles.cellBold}>{item.quota}명</td>
              <td>
                {latest?.cut50 == null || !item.judgement
                  ? "비교 보류"
                  : formatGapPoints(item.judgement.studentValue - latest.cut50)}
              </td>
              <td>
                <JeongsiTierBadge tier={item.tier} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.notComparedReason}>
        {moved
          ? `최초 모집인원이 ${year ?? "전년"}학년도와 가장 많이 달라진 곳은 ${moved.item.university} ${moved.item.department}입니다(${moved.item.quota - moved.change}명에서 ${moved.item.quota}명). 인원이 줄면 합격선이 오르기 쉽고, 늘면 내려가기 쉽습니다. `
          : ""}
        전년 최종 인원이 최초보다 많은 곳은 수시 이월이 있었던 곳입니다. 올해
        이월 인원은 발표 뒤에 확인하세요. 50% 컷이 공개되지 않은 곳은 비교
        보류로 적었습니다.
      </p>
    </div>
  );
};

export const JeongsiUniversityDetailRenderer = ({
  data,
  partNumber,
}: JeongsiUniversityDetailRendererProps) => {
  const items = sortDetailItemsByGroup(data.items);

  return (
    <>
      {items.length === 0 && (
        <div className={styles.emptyNotice}>
          상세 분석할 대학이 산출되지 않았습니다.
        </div>
      )}

      {/* 대학 1곳 = 쪽 나눔 단위 1개. 군의 마지막 대학 뒤에 군별 최종 비교를 둔다 */}
      {items.flatMap((item, index) => {
        const sameGroup = items.filter((other) => other.group === item.group);
        const isLastOfGroup = sameGroup[sameGroup.length - 1] === item;
        return [
          <DetailProfile
            key={`${item.university}-${item.department}-${item.group}`}
            item={item}
            index={index}
            alternative={sameGroup.find((other) => other !== item) ?? null}
          />,
          ...(isLastOfGroup && sameGroup.length >= 2
            ? [
                <GroupComparison
                  key={`compare-${item.group}`}
                  group={item.group}
                  items={sameGroup}
                />,
              ]
            : []),
        ];
      })}
    </>
  );
};
