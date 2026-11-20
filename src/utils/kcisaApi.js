// src/utils/kcisaApi.js
import { fetchKcisaRaw } from "./proxyApi";

/**
 * KCISA 문화데이터광장 API 호출 (프록시 서버 경유, 페이지별 요청)
 * @param {Object} params
 * @param {number} params.pageNo - 페이지 번호
 * @param {number} params.numOfRows - 한 페이지당 개수
 */
export async function fetchKCISA({ pageNo = 1, numOfRows = 20 } = {}) {
  try {
    // serviceKey는 프록시 서버가 붙인다.
    const data = await fetchKcisaRaw({ pageNo, numOfRows });

    const body = data?.response?.body;
    const items =
      body?.items?.item && Array.isArray(body.items.item)
        ? body.items.item
        : body?.items?.item
        ? [body.items.item]
        : [];

    const totalCount = body?.totalCount || 0; // ✅ 전체 데이터 개수

    console.log(`📡 KCISA: page ${pageNo} / ${numOfRows}개 불러옴`);
    return { data: items, totalCount };
  } catch (e) {
    console.error("❌ KCISA API Error:", e);
    return { data: [], totalCount: 0 };
  }
}
