import type {
  CombinationItem,
  CombinationSlot,
  JeongsiCombinationSection,
} from "@/libs/jeongsi/report-types";
import type { AdmissionGroup, RiskAppetite } from "@/libs/jeongsi/types";

import { JeongsiTierBadge, tierLabelOf, toneStyleOf } from "./JeongsiBadge";
import styles from "./jeongsi-report.module.css";
import { JeongsiPartHeading } from "./JeongsiPartHeading";
import { formatGapPoints, formatJudgementValue } from "./judgement-format";

interface JeongsiCombinationRendererProps {
  data: JeongsiCombinationSection;
  partNumber: string;
}

/** 조합 표는 항상 가·나·다 3칸을 유지한다. 빈 군도 자리를 비워 보여준다 */
const GROUP_ORDER: AdmissionGroup[] = ["가", "나", "다"];

// 연결형 "성향, ~" 로 이어 쓴다
const RISK_NOTE: Record<RiskAppetite, string> = {
  안정: "합격 여유를 우선하는 성향으로, 안정 검토와 적정 비중이 높은 조합을 위에 두었습니다.",
  균형: "소신 한 장과 안전망 한 장을 함께 두는 성향으로, 세 군의 구분이 서로 다른 조합을 위에 두었습니다.",
  공격: "상단 대학 도전을 우선하는 성향으로, 소신 비중이 높은 조합을 위에 두었습니다.",
};

const letterOf = (index: number): string => String.fromCharCode(65 + index);

/** 조합 한 개의 원서 표 (군, 모집단위, 내 점수, 기준컷 대비, 판단) */
const CombinationSlotTable = ({
  combination,
}: {
  combination: CombinationItem;
}) => (
  <table className={styles.dataTable}>
    <thead>
      <tr>
        <th>군</th>
        <th className={styles.cellLeft}>대학 및 모집단위</th>
        <th>내 점수</th>
        <th>기준컷 대비</th>
        <th>판단</th>
      </tr>
    </thead>
    <tbody>
      {GROUP_ORDER.map((group) => {
        const slot = combination.slots.find((item) => item.group === group);
        if (!slot) {
          return (
            <tr key={group}>
              <td className={styles.cellBold}>{group}</td>
              <td className={styles.cellLeft} colSpan={4}>
                {combination.emptySlots?.find((item) => item.group === group)
                  ?.reason ?? "지원 없음"}
              </td>
            </tr>
          );
        }
        return (
          <tr key={group}>
            <td className={styles.cellBold}>{group}</td>
            <td className={styles.cellLeft}>
              <b>{slot.university}</b> {slot.department}
            </td>
            <td>
              {slot.studentValue === undefined
                ? "—"
                : formatJudgementValue(slot.studentValue)}
            </td>
            <td
              className={`${styles.cellBold} ${styles.toneText}`}
              style={toneStyleOf(slot.tier)}
            >
              {slot.gapPoints === undefined
                ? "—"
                : formatGapPoints(slot.gapPoints)}
            </td>
            <td>
              <JeongsiTierBadge tier={slot.tier} />
            </td>
          </tr>
        );
      })}
    </tbody>
  </table>
);

const slotKeyOf = (slot: CombinationSlot | undefined): string =>
  slot ? `${slot.university}|${slot.department}` : "";

/** 모든 조합에서 같은 원서가 놓인 군. 조합이 둘 이상일 때만 따진다 */
const findCommonGroups = (
  combinations: CombinationItem[]
): Set<AdmissionGroup> => {
  if (combinations.length < 2) return new Set();

  return new Set(
    GROUP_ORDER.filter((group) => {
      const keys = combinations.map((combination) =>
        slotKeyOf(combination.slots.find((slot) => slot.group === group))
      );
      return keys[0] !== "" && keys.every((key) => key === keys[0]);
    })
  );
};

export const JeongsiCombinationRenderer = ({
  data,
  partNumber,
}: JeongsiCombinationRendererProps) => {
  const { risk, overallComment } = data;
  // 추천 조합이 A가 되도록 맨 앞에 둔다
  const combinations = [...data.combinations].sort(
    (a, b) => Number(b.recommended) - Number(a.recommended)
  );
  const commonGroups = findCommonGroups(combinations);
  const showsDistinct = combinations.length > 1;

  const recommended = combinations.find(
    (combination) => combination.recommended
  );

  return (
    <>
      {/* Block 1: 제목 */}
      <JeongsiPartHeading
        partNumber={partNumber}
        title={data.title}
        lead={
          <>
            지원 성향 <b>{risk}</b>
            {/* 조합이 하나면 "위에 두었다"는 비교 설명을 쓰지 않는다 */}
            {showsDistinct ? `, ${RISK_NOTE[risk]}` : "입니다."}
            {showsDistinct &&
              " 색이 칠해진 칸이 다른 조합과 갈리는 원서입니다."}
          </>
        }
      />

      {/* Block 2: 조합 표. 길면 조합(행) 단위로 페이지가 나뉜다 */}
      {combinations.length === 0 ? (
        <div className={styles.emptyNotice}>
          유효한 지원 조합이 산출되지 않았습니다.
        </div>
      ) : (
        <div className={styles.comboTable}>
          <div className={styles.comboHeadRow}>
            <span className={styles.comboHeadCell}>조합</span>
            {GROUP_ORDER.map((group) => (
              <span key={group} className={styles.comboHeadCell}>
                {group}군
                {commonGroups.has(group) && (
                  <span className={styles.comboHeadCommon}>
                    {" "}
                    / {combinations.length}개 조합 공통
                  </span>
                )}
              </span>
            ))}
          </div>

          {combinations.map((combination, index) => (
            <div key={combination.id} className={styles.comboRow}>
              <div className={styles.comboNameCell}>
                <span className={styles.comboLetter}>
                  {letterOf(index)}
                  {combination.recommended && (
                    <span className={styles.recommendedBadge}>추천</span>
                  )}
                </span>
                <span className={styles.comboName}>{combination.label}</span>
              </div>
              {GROUP_ORDER.map((group) => {
                const slot = combination.slots.find(
                  (item) => item.group === group
                );
                if (!slot) {
                  const emptyReason = combination.emptySlots?.find(
                    (item) => item.group === group
                  )?.reason;
                  return (
                    <div key={group} className={styles.comboSlot}>
                      <span className={styles.comboEmpty}>
                        {emptyReason ?? "지원 없음"}
                      </span>
                    </div>
                  );
                }
                const distinct = showsDistinct && !commonGroups.has(group);
                return (
                  <div
                    key={group}
                    className={`${styles.comboSlot} ${
                      distinct ? styles.comboSlotDistinct : ""
                    }`}
                    style={toneStyleOf(slot.tier)}
                  >
                    <span className={styles.comboUniv}>{slot.university}</span>
                    <span className={styles.comboDept}>{slot.department}</span>
                    <span className={styles.comboTier}>
                      {tierLabelOf(slot.tier)}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {data.emptyGroupNote && (
        <p className={styles.recommendedNote}>{data.emptyGroupNote}</p>
      )}

      {/* Block 3: 대표 조합 — 왜 이 세 곳인지 (코드가 계산한 값으로 작성) */}
      {recommended && (
        <div className={styles.recommendedBox} data-page-break="before">
          <span className={styles.profileOverline}>RECOMMENDED PLAN</span>
          <span className={styles.recommendedTitle}>
            추천 조합과 선택 이유 /{" "}
            {letterOf(combinations.indexOf(recommended))} {recommended.label}
          </span>
          <CombinationSlotTable combination={recommended} />
          {data.recommendationNote && (
            <p className={styles.recommendedNote}>{data.recommendationNote}</p>
          )}
          <div className={styles.recommendedSlots}>
            {GROUP_ORDER.map((group) => {
              const slot = recommended.slots.find(
                (item) => item.group === group
              );
              const reason = recommended.slotReasons?.find(
                (item) => item.group === group
              )?.reason;
              const outlookSlot = recommended.outlook?.slots.find(
                (item) => item.group === group
              );
              return (
                <div
                  key={group}
                  className={styles.recommendedSlot}
                  style={slot ? toneStyleOf(slot.tier) : undefined}
                >
                  <span className={styles.recommendedGroup}>{group}군</span>
                  {slot ? (
                    <>
                      <span className={styles.comboUniv}>
                        {slot.university}{" "}
                        <span className={styles.comboDept}>
                          {slot.department}
                        </span>
                      </span>
                      <span className={styles.comboTier}>
                        {tierLabelOf(slot.tier)}
                      </span>
                      {reason && (
                        <p className={styles.recommendedReason}>{reason}</p>
                      )}
                      {outlookSlot && (
                        <dl className={styles.outlookList}>
                          <dt>얻는 것</dt>
                          <dd>{outlookSlot.gain}</dd>
                          <dt>감수할 위험</dt>
                          <dd>{outlookSlot.risk}</dd>
                        </dl>
                      )}
                    </>
                  ) : (
                    <span className={styles.comboEmpty}>
                      {recommended.emptySlots?.find(
                        (item) => item.group === group
                      )?.reason ?? "추천 목록에 이 군 후보가 없어 비워 둡니다."}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Block 3-1: 대표 조합 전체 위험과 원서를 바꿀 때 */}
      {recommended?.outlook && (
        <div className={styles.explainPanel}>
          <span className={styles.explainPanelTitle}>
            이 조합의 전체 위험과 원서를 바꿀 때
          </span>
          <p className={styles.explainText}>{recommended.outlook.summary}</p>
          {recommended.outlook.swaps.map((swap) => (
            <div key={swap.group} className={styles.swapGroup}>
              <span className={styles.swapGroupTitle}>
                {swap.group}군 원서를 바꾸면
              </span>
              {swap.note && <p className={styles.explainText}>{swap.note}</p>}
              {swap.options.map((option) => (
                <div
                  key={option.unitKey}
                  className={styles.swapOption}
                  style={toneStyleOf(option.tier)}
                >
                  <span className={styles.swapOptionName}>
                    {option.university} {option.department}
                    <span className={styles.comboTier}>
                      {" "}
                      {tierLabelOf(option.tier)}
                    </span>
                  </span>
                  <p className={styles.explainText}>{option.text}</p>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Block 4: 대체 조합. 조합 하나가 쪽 나눔 단위 1개다 */}
      {combinations
        .filter((combination) => combination !== recommended)
        .map((combination) => (
          <div key={combination.id} className={styles.methodCard}>
            <span className={styles.methodGroupTitle}>
              대체 조합 / {letterOf(combinations.indexOf(combination))}{" "}
              {combination.label}
            </span>
            <CombinationSlotTable combination={combination} />
            <p className={styles.strategyText}>{combination.strategy}</p>
          </div>
        ))}

      {/* Block 5: 조합 선택 가이드 */}
      <div className={styles.insightBox}>
        <span className={styles.insightLabel}>조합 선택 가이드</span>
        <p className={styles.insightText}>{overallComment}</p>
      </div>
    </>
  );
};
