import { SMALL_QUOTA_MAX } from "@/libs/jeongsi/engine/classify";

import styles from "./jeongsi-report.module.css";
import { JUDGEMENT_CRITERIA } from "./judgement-format";

/**
 * 구분 판정 기준 (모든 대학 공통). 값은 엔진 상수에서 온다.
 * "계산값"(내 값·기준컷·차이)과 "판단"(구분·가능성)을 잇는 규칙을 그대로 보인다.
 */
export const JeongsiCriteriaTable = () => (
  <div className={styles.criteriaBox}>
    <span className={styles.criteriaTitle}>판정 기준 (모든 대학 공통)</span>
    <div className={styles.criteriaGrid}>
      <span className={styles.criteriaHead}>구분</span>
      <span className={styles.criteriaHead}>기준컷 대비 격차</span>
      <span className={styles.criteriaHead}>
        과거 비슷한 격차의 다음 해 70% 컷 통과 비율
      </span>
      {JUDGEMENT_CRITERIA.map((row) => (
        <span key={row.tier} className={styles.criteriaRow}>
          <b>{row.tier}</b>
          <span>{row.range}</span>
          <span>{row.chance}</span>
        </span>
      ))}
    </div>
    <p className={styles.criteriaNote}>
      대학이 환산점수 입결을 공개한 곳은 내 대학별 환산점수로, 평균 백분위
      입결만 공개한 곳은 같은 기준의 내 백분위로 비교합니다. 백분위로 비교한
      곳은 영어와 반영비율이 빠진 비교라 &lsquo;안정&rsquo;으로 매기지 않습니다.
      격차 단위는 만점 대비 %(환산점수 차이 ÷ 점수 차이가 날 수 있는 폭 ×
      100)이며, 기본점수가 있는 대학은 만점에서 기본점수를 뺀 폭으로 나눕니다.
      기준컷은 공개된 2025년, 2026년 70% 컷 중 비교할 수 있는 해의 값(두 해가
      모두 있으면 가중평균)에 모집인원 변화를 반영한 리포트 추정 기준컷입니다.
      여유가 있어도 가장 최근 학년도 70% 컷보다 내 점수가 낮으면
      &lsquo;상향&rsquo;으로 둡니다. 구간은 2025 입결로 만든 기준컷과 2026 실제
      70% 컷을 견줘, 다음 해 70% 컷을 넘은 비율로 나눴습니다. 이 비율은 과거
      통계이며 학생 개인의 합격 확률이 아닙니다. 공개된 합격 점수가 적거나 과거
      입결이 다른 모집군에서 나온 대학, 모집인원이 {SMALL_QUOTA_MAX}명 이하라
      컷이 크게 움직이는 대학은 여유가 커도 &lsquo;안정&rsquo; 대신
      &lsquo;적정&rsquo;으로 표시합니다.
    </p>
    <p className={styles.criteriaNote}>
      다른 입시 분석과 구분이 다를 수 있습니다. 이 리포트는 대학 공개 자료(대학
      환산식, 최종등록자 70% 컷, 모집인원)로 다시 계산할 수 있는 값만 씁니다.
      다른 분석이 50% 컷이나 등록자 평균, 모의지원 같은 자체 자료를 기준으로
      삼으면 같은 대학도 구분이 달라질 수 있습니다. 2027 최종 모집인원(수시 이월
      반영)이 발표되면 합격선도 달라질 수 있습니다.
    </p>
  </div>
);
