import type {
  AdmissionGroup,
  AdmissionTier,
  PassChance,
} from "@/libs/jeongsi/types";

import styles from "./jeongsi-report.module.css";

export type RecommendableTier = Exclude<AdmissionTier, "지원불가">;

const TIER_TOKEN: Record<RecommendableTier, string> = {
  소신: "reach",
  적정: "match",
  안정: "safety",
  상향: "snipe",
};

/**
 * 구분 색을 CSS 변수로 주입하는 style.
 * 요소 안에서 --tone-fg / --tone-bg / --tone-border / --tone-bar 를 쓴다.
 */
export const toneStyleOf = (tier: RecommendableTier): React.CSSProperties => {
  const token = TIER_TOKEN[tier];
  return {
    "--tone-fg": `var(--tier-${token}-fg)`,
    "--tone-bg": `var(--tier-${token}-bg)`,
    "--tone-border": `var(--tier-${token}-border)`,
    "--tone-bar": `var(--tier-${token}-bar)`,
  } as React.CSSProperties;
};

/** 상향 → 소신 → 적정 → 안정 순서를 항상 고정한다 */
export const TIER_ORDER: RecommendableTier[] = ["상향", "소신", "적정", "안정"];

/** 화면 표기. 안정은 "안정 검토"로 적는다(고객사 최종본 2026-12-14) */
export const tierLabelOf = (tier: RecommendableTier): string =>
  tier === "안정" ? "안정 검토" : tier;

interface JeongsiTierBadgeProps {
  tier: RecommendableTier;
}

/** 구분 배지 — 소신 / 적정 / 안정 */
export const JeongsiTierBadge = ({ tier }: JeongsiTierBadgeProps) => (
  <span className={styles.tonePill} style={toneStyleOf(tier)}>
    {tierLabelOf(tier)}
  </span>
);

interface JeongsiChanceBadgeProps {
  /** 과거 비슷한 격차의 다음 해 70% 컷 통과 비율 (0~1). 없으면 배지를 그리지 않는다 */
  passRate: number | null | undefined;
  tier: RecommendableTier;
}

/** 과거 통계 배지 — 학생 개인의 합격 확률이 아니라 과거 유사 모집단위의 실측 비율 */
export const JeongsiChanceBadge = ({
  passRate,
  tier,
}: JeongsiChanceBadgeProps) =>
  passRate == null ? null : (
    <span className={styles.toneOutlinePill} style={toneStyleOf(tier)}>
      과거 비슷한 격차의 다음 해 70% 컷 통과 비율 {Math.round(passRate * 100)}%
    </span>
  );

interface JeongsiGroupChipProps {
  group: AdmissionGroup;
}

/** 모집군 칩 — 가군 / 나군 / 다군 */
export const JeongsiGroupChip = ({ group }: JeongsiGroupChipProps) => (
  <span className={styles.pill}>{`${group}군`}</span>
);
