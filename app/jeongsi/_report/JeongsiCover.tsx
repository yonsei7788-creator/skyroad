import { Fragment } from "react";

import type {
  JeongsiCombinationSection,
  JeongsiFinalOpinionSection,
  JeongsiRecommendationSection,
  JeongsiReportMeta,
  JeongsiScoreAnalysisSection,
} from "@/libs/jeongsi/report-types";
import { calcPercentileAverages } from "@/libs/jeongsi/engine/diagnose";
import { parseMajorFieldTarget } from "@/libs/jeongsi/engine/field-groups";
import { TARGET_SCOPE_LABEL } from "@/libs/jeongsi/report/system-prompt";
import type { RawScoreSplit } from "@/libs/jeongsi/types";

import { ReportPage } from "../../report/_components";
import { TIER_ORDER, tierLabelOf, toneStyleOf } from "./JeongsiBadge";
import { APPLY_PRIORITY_LABEL, STUDENT_GENDER_LABEL } from "../_lib/options";
import styles from "./jeongsi-report.module.css";

interface JeongsiCoverProps {
  meta: JeongsiReportMeta;
  score?: JeongsiScoreAnalysisSection;
  recommendation?: JeongsiRecommendationSection;
  combination?: JeongsiCombinationSection;
  finalOpinion?: JeongsiFinalOpinionSection;
}

interface ScoreCell {
  label: string;
  /** [항목명, 값] — 원점수·백분위·표준점수·등급 순 */
  lines: [string, string][];
  rawNote?: string;
}

const rawLine = (raw: RawScoreSplit | undefined): [string, string][] =>
  raw ? [["원점수", `${raw.common + raw.elective}`]] : [];

/** 원점수 공통·선택 내역. 칸이 좁아 값 옆이 아니라 아래 줄에 둔다 */
const rawNoteOf = (raw: RawScoreSplit | undefined): string | undefined =>
  raw ? `공통 ${raw.common} / 선택 ${raw.elective}` : undefined;

const rawScoreLine = (rawScore: number | undefined): [string, string][] =>
  rawScore === undefined ? [] : [["원점수", `${rawScore}`]];

const buildScoreCells = (meta: JeongsiReportMeta): ScoreCell[] => {
  const { korean, math, english, inquiry1, inquiry2, history } =
    meta.input.score;

  return [
    {
      label: `국어 (${korean.elective})`,
      lines: [
        ...rawLine(korean.raw),
        ["백분위", `${korean.percentile}`],
        ["표준점수", `${korean.standardScore}`],
      ],
      rawNote: rawNoteOf(korean.raw),
    },
    {
      label: `수학 (${math.elective})`,
      lines: [
        ...rawLine(math.raw),
        ["백분위", `${math.percentile}`],
        ["표준점수", `${math.standardScore}`],
      ],
      rawNote: rawNoteOf(math.raw),
    },
    ...[inquiry1, inquiry2].map(
      (inquiry): ScoreCell => ({
        label: `탐구 (${inquiry.subject})`,
        lines: [
          ...rawScoreLine(inquiry.rawScore),
          ["백분위", `${inquiry.percentile}`],
          ["표준점수", `${inquiry.standardScore}`],
          ...(inquiry.grade === undefined
            ? []
            : ([["등급", `${inquiry.grade}`]] as [string, string][])),
        ],
      })
    ),
    {
      label: "영어",
      lines: [...rawScoreLine(english.rawScore), ["등급", `${english.grade}`]],
    },
    {
      label: "한국사",
      lines: [["등급", `${history.grade}`]],
    },
  ];
};

/** 문단의 첫 문장. 리포트 본문에 이미 있는 문장만 요약에 옮긴다 */
const firstSentenceOf = (text: string): string =>
  text.trim().split(/(?<=[.!?])\s+/)[0] ?? "";

export const JeongsiCover = ({
  meta,
  score,
  recommendation,
  combination,
  finalOpinion,
}: JeongsiCoverProps) => {
  const { input, createdAt } = meta;
  const { preference } = input;

  const date = new Date(createdAt).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const listedItems =
    recommendation?.groups.flatMap((group) => group.items) ?? [];
  const tierCounts = TIER_ORDER.map((tier) => ({
    tier,
    count: listedItems.filter(
      (item) =>
        (item.judgement?.tier ??
          recommendation?.groups.find((group) => group.items.includes(item))
            ?.tier) === tier
    ).length,
  })).filter(({ count }) => count > 0);
  const universityCount = new Set(listedItems.map((item) => item.university))
    .size;
  const groupCounts = (["가", "나", "다"] as const)
    .map((group) => ({
      group,
      count: listedItems.filter((item) => item.group === group).length,
    }))
    .filter(({ count }) => count > 0);
  const combinationCount = groupCounts.reduce(
    (product, { count }) => product * count,
    1
  );

  const strengthRows =
    score?.rows.filter((row) => score.strengthAreas.includes(row.area)) ?? [];
  const weaknessRows =
    score?.rows.filter((row) => score.weaknessAreas.includes(row.area)) ?? [];
  const labelsOf = (items: typeof strengthRows): string =>
    items.map((row) => row.label).join(", ") || "없음";
  const averages = calcPercentileAverages(input.score);

  const interests = [preference.target, ...(preference.interests ?? [])];
  const priority = preference.priority ?? "major";
  // 표지 첫 문장. 입력한 지원 기준과 군별 후보 수만으로 쓴다
  const intro =
    listedItems.length === 0
      ? "입력하신 조건으로 지원 후보를 찾았지만 추천 범위에 드는 모집단위가 없었습니다."
      : `${
          priority === "university"
            ? "학과는 열어 두고 대학을 먼저 보는 기준으로"
            : `${interests.join(", ")} 분야를 먼저 보는 기준으로`
        } 지원 후보를 골랐습니다. ${groupCounts
          .map(({ group, count }) => `${group}군 ${count}곳`)
          .join(", ")}을 놓고 원서 세 장을 어떻게 쓸지 비교했습니다.`;

  const recommended = combination?.combinations.find(
    (item) => item.recommended
  );
  const keyPoints: { title: string; text: string }[] = [
    ...(recommended
      ? [
          {
            title: `${recommended.label} 조합`,
            text: `${recommended.slots
              .map(
                (slot) =>
                  `${slot.group}군 ${slot.university} ${slot.department}`
              )
              .join(", ")}을 먼저 비교합니다.`,
          },
        ]
      : []),
    ...(finalOpinion?.priorities.some((row) => row.second)
      ? [
          {
            title: "지원 전 결정할 부분",
            // 표지는 한 쪽 고정이라 대학 이름만 적는다. 같은 대학끼리면 학과까지 적는다
            text: `${finalOpinion.priorities
              .flatMap((row) => {
                if (!row.first || !row.second) return [];
                const sameUniversity =
                  row.first.university === row.second.university;
                const nameOf = (choice: {
                  university: string;
                  department: string;
                }) =>
                  sameUniversity
                    ? `${choice.university} ${choice.department}`
                    : choice.university;
                return [
                  `${row.group}군은 ${nameOf(row.first)} 또는 ${nameOf(row.second)}`,
                ];
              })
              .join(", ")} 가운데 어디에 쓸지 정하시면 됩니다.`,
          },
        ]
      : []),
  ];

  return (
    <ReportPage showHeader={false} showWatermark={false}>
      <div className={styles.coverTopBar} />
      <div className={styles.standaloneBody}>
        <div className={styles.coverBrandRow}>
          <div className={styles.coverBrand}>
            시대 <span className={styles.coverBrandAccent}>컨설팅</span>
          </div>
          <span className={styles.coverDate}>발행 {date}</span>
        </div>

        <div className={styles.coverTitleBlock}>
          <span className={styles.coverOverline}>
            JEONGSI ADMISSION REPORT / 2027학년도
          </span>
          <h1 className={styles.coverTitle}>정시 지원 분석 리포트</h1>
          <p className={styles.coverSubtitle}>{intro}</p>
        </div>

        <div className={styles.coverScoreStrip}>
          {buildScoreCells(meta).map((cell) => (
            <div key={cell.label} className={styles.coverScoreCell}>
              <span className={styles.coverScoreLabel}>{cell.label}</span>
              {cell.lines.map(([name, value]) => (
                <Fragment key={name}>
                  <span className={styles.coverScoreLine}>
                    <span className={styles.coverScoreSub}>{name}</span>
                    <span className={styles.coverScoreValue}>{value}</span>
                  </span>
                  {name === "원점수" && cell.rawNote && (
                    <span className={styles.coverScoreSub}>{cell.rawNote}</span>
                  )}
                </Fragment>
              ))}
            </div>
          ))}
        </div>

        {score?.overallComment && (
          <p className={styles.coverScoreComment}>{score.overallComment}</p>
        )}

        <div className={styles.coverPrefRow}>
          <span>
            <b>지원 기준</b>
            {APPLY_PRIORITY_LABEL[priority]}
          </span>
          <span>
            <b>관심 분야</b>
            {interests.join(", ")}
            {preference.targetKind === "field" &&
            !parseMajorFieldTarget(preference.target)
              ? " (계열)"
              : ""}
          </span>
          {priority === "major" && preference.scope && (
            <span>
              <b>범위</b>
              {TARGET_SCOPE_LABEL[preference.scope]}
            </span>
          )}
          {preference.region && preference.region !== "전국" && (
            <span>
              <b>선호 지역</b>
              {preference.region}
            </span>
          )}
          <span>
            <b>성향</b>
            {preference.risk}
          </span>
          {input.gender && (
            <span>
              <b>성별</b>
              {STUDENT_GENDER_LABEL[input.gender]}
            </span>
          )}
        </div>

        <div className={styles.summaryHeading}>
          <span className={styles.summaryOverline}>EXECUTIVE SUMMARY</span>
          <span className={styles.summaryTitle}>핵심 요약</span>
        </div>

        <div className={styles.summaryCards}>
          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>검토한 원서 조합</span>
            <span className={styles.summaryCardValue}>
              {listedItems.length === 0 ? 0 : combinationCount}
              <span className={styles.summaryCardUnit}>가지</span>
            </span>
            <span className={styles.summaryCardNote}>
              {groupCounts
                .map(({ group, count }) => `${group}군 ${count}곳`)
                .join(" × ")}
            </span>
          </div>

          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>검토 모집단위</span>
            <span className={styles.summaryCardValue}>
              {listedItems.length}
              <span className={styles.summaryCardUnit}>곳</span>
            </span>
            <span className={styles.summaryCardNote}>
              {universityCount}개 대학
            </span>
            <div className={styles.summaryTierCounts}>
              {tierCounts.map(({ tier, count }) => (
                <span
                  key={tier}
                  className={styles.toneText}
                  style={toneStyleOf(tier)}
                >
                  {tierLabelOf(tier)} {count}
                </span>
              ))}
            </div>
          </div>

          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>
              국어, 수학, 탐구 평균 백분위
            </span>
            <span className={styles.summaryCardValue}>
              {averages.koreanMathInquiry2.toFixed(1)}
            </span>
            <span className={styles.summaryCardNote}>
              강점 {labelsOf(strengthRows)} / 약점 {labelsOf(weaknessRows)}
              {score && (
                <>
                  <br />
                  표준점수 합 {score.totalStandardScore}
                </>
              )}
            </span>
          </div>

          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>추천 조합</span>
            <span className={styles.summaryCardValue}>
              {combination?.combinations.length ?? 0}
              <span className={styles.summaryCardUnit}>가지</span>
            </span>
            <span className={styles.summaryCardNote}>
              지원 성향 {preference.risk}
            </span>
          </div>
        </div>

        {keyPoints.length > 0 && (
          <div className={styles.summaryPoints}>
            {keyPoints.map((point, index) => (
              <div key={point.title} className={styles.summaryPoint}>
                <span className={styles.summaryPointNum}>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <p className={styles.summaryPointText}>
                  <b>{point.title}</b>
                  <br />
                  {point.text}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </ReportPage>
  );
};
