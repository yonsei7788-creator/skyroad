import { Fragment } from "react";

import type {
  JeongsiCombinationSection,
  JeongsiRecommendationSection,
  JeongsiReportMeta,
  JeongsiScoreAnalysisSection,
} from "@/libs/jeongsi/report-types";
import { calcPercentileAverages } from "@/libs/jeongsi/engine/diagnose";
import { parseMajorFieldTarget } from "@/libs/jeongsi/engine/field-groups";
import { TARGET_SCOPE_LABEL } from "@/libs/jeongsi/report/system-prompt";
import type { RawScoreSplit } from "@/libs/jeongsi/types";

import { ReportPage } from "../../report/_components";
import { TIER_ORDER, toneStyleOf } from "./JeongsiBadge";
import { STUDENT_GENDER_LABEL } from "../_lib/options";
import styles from "./jeongsi-report.module.css";

interface JeongsiCoverProps {
  meta: JeongsiReportMeta;
  score?: JeongsiScoreAnalysisSection;
  recommendation?: JeongsiRecommendationSection;
  combination?: JeongsiCombinationSection;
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
}: JeongsiCoverProps) => {
  const { input, createdAt } = meta;
  const { preference } = input;

  const date = new Date(createdAt).toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  // 소신은 고른 곳이 있을 때만 보인다. 개수는 최종 목록(소신 포함)에서 센다
  const tierCounts = TIER_ORDER.map((tier) => ({
    tier,
    count:
      recommendation?.groups.find((group) => group.tier === tier)?.items
        .length ?? 0,
  })).filter(({ tier, count }) => tier !== "소신" || count > 0);
  const listedItems =
    recommendation?.groups.flatMap((group) => group.items) ?? [];
  const universityCount = new Set(listedItems.map((item) => item.university))
    .size;

  const strengthRows =
    score?.rows.filter((row) => score.strengthAreas.includes(row.area)) ?? [];
  const weaknessRows =
    score?.rows.filter((row) => score.weaknessAreas.includes(row.area)) ?? [];
  const labelsOf = (items: typeof strengthRows): string =>
    items.map((row) => row.label).join(", ") || "—";

  const averages = calcPercentileAverages(input.score);

  // 성적 해설은 성적표 바로 아래 단락으로 싣는다(별도 PART 없음)
  const keyPoints = [
    recommendation?.overallComment,
    combination?.overallComment,
  ]
    .filter((text): text is string => typeof text === "string")
    .map(firstSentenceOf)
    .filter((text) => text.length > 0);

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
          <p className={styles.coverSubtitle}>
            자체 축적한 과거 입시 데이터와 올해 대학별 환산점수, 모집군, 선발
            인원을 종합해
            <br />
            학생의 강점이 살아나는 모집단위를 선별하고 정시 원서 세 장의
            조합까지 설계했습니다.
          </p>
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
          {input.gender && (
            <span>
              <b>성별</b>
              {STUDENT_GENDER_LABEL[input.gender]}
            </span>
          )}
          <span>
            <b>희망</b>
            {preference.target}
            {preference.targetKind === "field" &&
            !parseMajorFieldTarget(preference.target)
              ? " (계열)"
              : ""}
          </span>
          {preference.scope && (
            <span>
              <b>범위</b>
              {TARGET_SCOPE_LABEL[preference.scope]}
            </span>
          )}
          <span>
            <b>성향</b>
            {preference.risk}
          </span>
        </div>

        <div className={styles.summaryHeading}>
          <span className={styles.summaryOverline}>EXECUTIVE SUMMARY</span>
          <span className={styles.summaryTitle}>핵심 요약</span>
        </div>

        <div className={styles.summaryCards}>
          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>
              국어, 수학, 탐구 2과목 평균 백분위
            </span>
            <span className={styles.summaryCardValue}>
              {averages.koreanMathInquiry2.toFixed(1)}
            </span>
            <span className={styles.summaryCardNote}>
              탐구 상위 1과목 적용 {averages.koreanMathInquiry1.toFixed(1)}
              <br />
              상위 2영역 반영 {averages.topTwoAreas.toFixed(1)}
              {score && (
                <>
                  <br />
                  표준점수 합 {score.totalStandardScore}
                </>
              )}
            </span>
          </div>

          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>지원 가능 목록</span>
            <span className={styles.summaryCardValue}>
              {listedItems.length}
              <span className={styles.summaryCardUnit}>개 모집단위</span>
            </span>
            <span className={styles.summaryCardNote}>
              {universityCount}개 대학 (중복 제외)
            </span>
            <div className={styles.summaryTierCounts}>
              {tierCounts.map(({ tier, count }) => (
                <span
                  key={tier}
                  className={styles.toneText}
                  style={toneStyleOf(tier)}
                >
                  {tier} {count}
                </span>
              ))}
            </div>
          </div>

          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>강점과 약점 영역</span>
            <span className={styles.summaryCardValueSmall}>
              <span className={styles.summaryStrength}>
                {labelsOf(strengthRows)}
              </span>
              {" / "}
              <span className={styles.summaryWeakness}>
                {labelsOf(weaknessRows)}
              </span>
            </span>
          </div>

          <div className={styles.summaryCard}>
            <span className={styles.summaryCardLabel}>지원 조합</span>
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
              <div key={`point-${index}`} className={styles.summaryPoint}>
                <span className={styles.summaryPointNum}>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <p className={styles.summaryPointText}>{point}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </ReportPage>
  );
};
