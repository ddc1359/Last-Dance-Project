// src/utils/safeParseJSON.js
// LLM 응답이 순수 JSON이 아닐 때(```json 코드펜스, 앞뒤 설명문 등)를 복구한다.
// 1) 그대로 파싱 → 2) 코드펜스 제거 후 첫 '{'부터 마지막 '}'까지 잘라 파싱
// → 3) 그래도 실패하면 fallback(text)이 있으면 그 값을, 없으면 에러를 던진다.
export function safeParseJSON(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    const cleaned = String(text || "")
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    if (first !== -1 && last > first) {
      try {
        return JSON.parse(cleaned.slice(first, last + 1));
      } catch {
        // 아래 fallback으로 넘어간다.
      }
    }
    if (fallback) return fallback(cleaned);
    throw new Error("AI 응답 JSON 파싱 실패");
  }
}
