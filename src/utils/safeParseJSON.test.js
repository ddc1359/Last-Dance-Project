import { safeParseJSON } from "./safeParseJSON";

describe("safeParseJSON", () => {
  test("올바른 JSON은 그대로 파싱한다", () => {
    expect(safeParseJSON('{"a":1}')).toEqual({ a: 1 });
  });

  test("```json 코드펜스로 감싼 응답을 복구한다", () => {
    const text = '```json\n{"summary":"부산 1박2일"}\n```';
    expect(safeParseJSON(text)).toEqual({ summary: "부산 1박2일" });
  });

  test("JSON 앞뒤에 설명문이 붙어도 복구한다", () => {
    const text = '네, 일정입니다.\n{"days":[]}\n즐거운 여행 되세요!';
    expect(safeParseJSON(text)).toEqual({ days: [] });
  });

  test("복구할 수 없으면 에러를 던진다", () => {
    expect(() => safeParseJSON("JSON이 아닌 문장")).toThrow("AI 응답 JSON 파싱 실패");
  });

  test("잘린 JSON도 복구할 수 없으면 에러를 던진다", () => {
    expect(() => safeParseJSON('{"days":[{"title":"1일차"')).toThrow();
  });

  test("fallback이 있으면 복구 실패 시 fallback 결과를 돌려준다", () => {
    const result = safeParseJSON("그냥 설명문", (t) => ({ description: t }));
    expect(result).toEqual({ description: "그냥 설명문" });
  });
});
