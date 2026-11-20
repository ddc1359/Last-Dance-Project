// src/utils/proxyApi.js
// 모든 외부 API(Gemini, Google, KCISA)는 프록시 서버를 거쳐 호출한다.
// 브라우저 코드에는 API 키가 없다.
export const PROXY_BASE = (
  process.env.REACT_APP_PROXY_URL || "http://localhost:8080"
).replace(/\/$/, "");

async function request(path, options) {
  const res = await fetch(`${PROXY_BASE}${path}`, options);
  if (res.status === 429) {
    throw new Error("요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `프록시 요청 실패 (${res.status})`);
  }
  return res.json();
}

/** Gemini에 프롬프트를 보내고 텍스트 응답을 받는다. */
export async function callGemini(prompt, { maxOutputTokens = 2048 } = {}) {
  const { text } = await request("/api/gemini", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, maxOutputTokens }),
  });
  if (!text) throw new Error("AI 응답이 비어 있습니다.");
  return text;
}

const SEOUL = { lat: 37.5665, lng: 126.978 };

/** 주소 → 좌표. 실패하면 서울시청 좌표를 돌려준다. */
export async function geocode(address) {
  if (!address) return SEOUL;
  try {
    const { location } = await request(
      `/api/geocode?address=${encodeURIComponent(address)}`
    );
    return location || SEOUL;
  } catch (e) {
    console.warn("Geocoding 실패:", e.message, address);
    return SEOUL;
  }
}

/** 장소 이름 → 사진 URL (프록시를 거치는 주소라 키가 붙지 않는다) */
export async function getPlacePhotoUrl(placeName) {
  try {
    const { photoUrl } = await request(
      `/api/photo?query=${encodeURIComponent(placeName)}`
    );
    return photoUrl ? `${PROXY_BASE}${photoUrl}` : null;
  } catch (e) {
    console.error("사진 조회 실패:", e.message);
    return null;
  }
}

/** KCISA 문화데이터광장 원본 응답 */
export function fetchKcisaRaw({ pageNo = 1, numOfRows = 20 } = {}) {
  return request(`/api/kcisa?pageNo=${pageNo}&numOfRows=${numOfRows}`);
}
