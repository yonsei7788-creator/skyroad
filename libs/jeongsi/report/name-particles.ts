// ============================================================
// 대학명·학과명 뒤 조사 맞추기
//
// 이름은 학생마다 달라 받침도 달라진다. 모델은 프롬프트 예시의 "<학과명>을"을
// 그대로 옮겨 "컴퓨터공학부을"이라 쓰고(실측 2026-12-13), 코드 문장도 조사를
// 고정해 "…전공로"가 나왔다. 문장마다 맞추지 않고 저장 직전에 한 번에 맞춘다.
// ============================================================

import type { JeongsiReportContent } from "../report-types.ts";

const HANGUL_START = 0xac00;
const HANGUL_END = 0xd7a3;
const JONGSEONG_CYCLE = 28;
const RIEUL = 8;

/** [받침 있을 때, 받침 없을 때] */
const PARTICLE_PAIRS: readonly (readonly [string, string])[] = [
  ["을", "를"],
  ["은", "는"],
  ["이", "가"],
  ["과", "와"],
  ["으로", "로"],
];

/** 이름을 소리 내어 읽을 때 마지막 한글 글자의 받침 (없으면 0, 한글이 없으면 null) */
const lastJongseong = (name: string): number | null => {
  const hangul = [...name].reverse().find((char) => {
    const code = char.charCodeAt(0);
    return code >= HANGUL_START && code <= HANGUL_END;
  });
  return hangul
    ? (hangul.charCodeAt(0) - HANGUL_START) % JONGSEONG_CYCLE
    : null;
};

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PARTICLE_ALTERNATION = PARTICLE_PAIRS.flatMap(([closed, open]) => [
  closed,
  open,
])
  .sort((a, b) => b.length - a.length)
  .join("|");

/**
 * 이름 바로 뒤에 붙은 조사를 이름의 받침에 맞춘다. 조사 뒤가 띄어쓰기나 문장부호일
 * 때만 본다("학과이며"의 "이"는 조사가 아니다). 이름에 조사를 붙인 꼴이 또 다른
 * 이름이면(예: "약학" 과 "약학과") 건드리지 않는다.
 */
export const fixNameParticles = (
  text: string,
  names: readonly string[]
): string => {
  const known = new Set(names);
  return [...names]
    .sort((a, b) => b.length - a.length)
    .reduce((result, name) => {
      const jongseong = lastJongseong(name);
      if (jongseong === null || !result.includes(name)) {
        return result;
      }
      const pattern = new RegExp(
        `(${escapeRegExp(name)})(${PARTICLE_ALTERNATION})(?=[\\s,.]|$)`,
        "g"
      );
      return result.replace(
        pattern,
        (match, head: string, particle: string) => {
          if (known.has(match)) {
            return match;
          }
          const pair = PARTICLE_PAIRS.find((item) => item.includes(particle));
          if (!pair) {
            return match;
          }
          const [closed, open] = pair;
          // "으로/로"는 ㄹ 받침에도 "로"를 쓴다
          const useOpen =
            jongseong === 0 || (closed === "으로" && jongseong === RIEUL);
          return `${head}${useOpen ? open : closed}`;
        }
      );
    }, text);
};

/** 리포트에 나오는 대학명·학과명 */
const collectNames = (content: JeongsiReportContent): string[] => {
  const names = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (!value || typeof value !== "object") {
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (
        (key === "university" || key === "department") &&
        typeof child === "string"
      ) {
        names.add(child);
      } else {
        visit(child);
      }
    }
  };
  visit(content.sections);
  return [...names];
};

/**
 * 원문 학과명에 붙은 전형 표기를 읽기 쉽게 바꾼다. 같은 학과를 전형별로 나눠 뽑는
 * 곳이 있어 표기를 지우지는 않는다(검수 2026-12-15: "(수능(일반학생2))", "[전공개방모집]").
 */
export const tidyDepartmentName = (name: string): string =>
  name
    .replace(/\(수능\(([^()]+)\)\)/, "($1)")
    .replace(/\(수능(일반전형[^()]*)\)/, "($1)")
    .replace(/^\[([^\]]+)\]\s*(.+)$/, "$2($1)")
    .replace(/^(.+?)\s*\[([^\]]+)\]$/, "$1($2)");

/** 엔진이 캠퍼스 표기 없는 본교 모집단위에 붙이는 이름 (analyze.ts MAIN_CAMPUS_LABEL) */
const MAIN_CAMPUS_SUFFIX = " 본캠퍼스";

/**
 * "본캠퍼스"는 같은 리포트에 그 대학의 다른 캠퍼스가 있을 때만 남긴다.
 * 다른 캠퍼스가 없으면 구분할 필요가 없어 이름만 길어진다(표지 한 쪽이 넘쳤다).
 */
const tidyName = (name: string, names: readonly string[]): string => {
  if (!name.endsWith(MAIN_CAMPUS_SUFFIX)) {
    return tidyDepartmentName(name);
  }
  const base = name.slice(0, -MAIN_CAMPUS_SUFFIX.length);
  const otherCampus = names.some(
    (other) => other !== name && other.startsWith(`${base} `)
  );
  return otherCampus ? name : base;
};

/**
 * 리포트에 남은 내부 용어를 고객사 최종본의 말로 바꾼다. 코드 문장과 모델 문장이
 * 함께 쓰는 말이라 저장 직전에 한 번에 바꾼다(검수 2026-12-15).
 */
const PLAIN_TERMS: readonly (readonly [string, string])[] = [
  ["70%컷", "70% 컷"],
  ["공개 입결", "공개된 합격 점수"],
  ["실측 비율", "과거 통과 비율"],
  ["원문 자료", "대학 공개 자료"],
  ["원문에", "대학 공개 자료에"],
  ["판정 기준상 ", ""],
  ["라인입니다", "원서입니다"],
  ["근거가 부족해", "과거 자료만으로 확신하기 어려워"],
];

/** 바꾼 뒤 조사를 다시 맞춰야 하는 명사 (원래 용어와 받침이 다르다) */
const PLAIN_NOUNS = ["공개된 합격 점수", "과거 통과 비율", "대학 공개 자료"];

export const toPlainTerms = (text: string): string =>
  PLAIN_TERMS.reduce((result, [from, to]) => result.split(from).join(to), text);

/** 리포트 본문(sections)의 학과명 표기와 용어를 정리하고, 대학명·학과명 뒤 조사를 맞춘다 */
export const fixNameParticlesInContent = (
  content: JeongsiReportContent
): JeongsiReportContent => {
  const renames = collectNames(content)
    .map((name) => [name, tidyName(name, collectNames(content))] as const)
    .filter(([name, tidy]) => name !== tidy)
    .sort(([a], [b]) => b.length - a.length);
  const rename = (text: string): string =>
    renames.reduce(
      (result, [name, tidy]) => result.split(name).join(tidy),
      text
    );
  const names = [
    ...collectNames(content).map((name) =>
      tidyName(name, collectNames(content))
    ),
    ...PLAIN_NOUNS,
  ];
  const visit = (value: unknown, key?: string): unknown => {
    if (typeof value === "string") {
      const renamed = toPlainTerms(rename(value));
      return key === "university" || key === "department"
        ? renamed
        : fixNameParticles(renamed, names);
    }
    if (Array.isArray(value)) {
      return value.map((item) => visit(item));
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([childKey, child]) => [
          childKey,
          visit(child, childKey),
        ])
      );
    }
    return value;
  };
  return {
    ...content,
    sections: visit(content.sections) as JeongsiReportContent["sections"],
  };
};
