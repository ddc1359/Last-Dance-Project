// src/pages/ExploreMVP.jsx
import React, { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { fetchKCISA } from "../utils/kcisaApi";
import { getPlacePhoto } from "../utils/googlePhotoService";
import useAuthUser from "../hooks/useAuthUser";
import { db } from "../firebase";
import {
  doc,
  setDoc,
  deleteDoc,
  collection,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import { geocode } from "../utils/proxyApi";

/** ✅ 주소 → 좌표 변환 (프록시 서버의 Geocoding 사용) */
const fetchCoordsFromAddress = geocode;

// ✅ 테마 목록
const THEMES = ["자연", "문화", "힐링", "체험", "야경", "맛집", "기타"];

// ✅ 테마별 기본 이미지
const THEME_IMAGES = {
  자연: "https://images.unsplash.com/photo-1506744038136-46273834b3fb",
  문화: "https://images.unsplash.com/photo-1551334787-21e6bd3ab135",
  힐링: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e",
  체험: "https://images.unsplash.com/photo-1519681393784-d120267933ba",
  야경: "https://images.unsplash.com/photo-1500217052183-bc01eee1a74e",
  맛집: "https://images.unsplash.com/photo-1504674900247-0877df9cc836",
  기타: "https://images.unsplash.com/photo-1487017159836-4e23ece2e4cf",
};

/** ✅ 점수 기반 테마 분류 */
function classifyThemes(item) {
  const title = (item?.title || "").toLowerCase();
  const desc = (item?.description || "").toLowerCase();
  const keywords = (item?.keywords || "").toLowerCase();
  const text = [title, desc, keywords].join(" ");

  const THEMES = {
    자연: [
      "산",
      "계곡",
      "해변",
      "바다",
      "숲",
      "호수",
      "정원",
      "폭포",
      "국립공원",
    ],
    문화: [
      "전통",
      "역사",
      "예술",
      "공연",
      "사찰",
      "유적",
      "한옥",
      "공예",
      "미술관",
      "박물관",
    ],
    힐링: [
      "온천",
      "스파",
      "명상",
      "휴식",
      "리조트",
      "캠핑",
      "글램핑",
      "수목원",
      "치유",
      "요가",
    ],
    체험: [
      "체험",
      "만들기",
      "공방",
      "액티비티",
      "농촌",
      "승마",
      "도예",
      "카약",
    ],
    야경: ["야경", "야시장", "불빛", "라이트쇼", "밤", "루프탑", "빛축제"],
    맛집: ["식당", "맛집", "카페", "레스토랑", "먹거리", "향토음식"],
  };

  const scores = Object.fromEntries(Object.keys(THEMES).map((k) => [k, 0]));

  for (const [theme, words] of Object.entries(THEMES)) {
    words.forEach((w) => {
      if (text.includes(w)) scores[theme]++;
    });
  }

  const sorted = Object.entries(scores)
    .sort((a, b) => b[1] - a[1])
    .filter(([, count]) => count > 0)
    .slice(0, 2)
    .map(([theme]) => theme);

  return sorted.length > 0 ? sorted : ["기타"];
}

/** ✅ Firestore 찜 */
function useFavorites() {
  const { user } = useAuthUser();
  const [saved, setSaved] = useState([]);

  useEffect(() => {
    if (!user) return;
    const q = collection(db, "users", user.uid, "favorites");
    const unsub = onSnapshot(q, (snap) => setSaved(snap.docs.map((d) => d.id)));
    return unsub;
  }, [user]);

  const toggle = async (place) => {
    if (!user) return alert("로그인이 필요합니다.");
    const ref = doc(db, "users", user.uid, "favorites", place.id);
    const isSaved = saved.includes(place.id);
    try {
      if (isSaved) await deleteDoc(ref);
      else {
        const coords = await fetchCoordsFromAddress(place.addr);
        await setDoc(ref, {
          name: place.title,
          city: place.addr,
          themes: place.themes || [],
          thumbnail: place.image,
          lat: coords.lat,
          lng: coords.lng,
          createdAt: serverTimestamp(),
        });
      }
    } catch (e) {
      console.error("찜 오류:", e);
    }
  };

  return { saved, toggle };
}

/** ✅ 카드 */
function PlaceCard({ place, saved, onToggle }) {
  const navigate = useNavigate();
  return (
    <div
      style={styles.card}
      onClick={() => navigate(`/place/${place.id}`, { state: place })}
    >
      <img
        src={place.image}
        alt={place.title}
        style={{ width: "100%", height: 180, objectFit: "cover" }}
      />
      <div style={{ padding: 10 }}>
        <h3 style={{ marginBottom: 4 }}>{place.title}</h3>
        <p style={{ fontSize: 13, color: "#6b7280" }}>{place.addr}</p>
        <div style={{ fontSize: 12, color: "#9ca3af" }}>
          {place.themes?.map((t) => `#${t}`).join(" ")}
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggle(place);
          }}
          style={{
            background: "none",
            border: "none",
            fontSize: 18,
            cursor: "pointer",
            marginTop: 4,
          }}
        >
          {saved.includes(place.id) ? "❤️" : "🤍"}
        </button>
      </div>
    </div>
  );
}

/** ✅ ExploreMVP 메인 */
export default function ExploreMVP() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [themes, setThemes] = useState(new Set());
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(10); // 최대 10페이지까지만
  const { saved, toggle } = useFavorites();

  useEffect(() => {
    fetchPlaces(page);
  }, [page]);

  const fetchPlaces = async (pageNo = 1) => {
    setLoading(true);
    try {
      const { data, totalCount } = await fetchKCISA({ numOfRows: 20, pageNo });
      const mapped = await Promise.all(
        data.map(async (it, i) => {
          const themes = classifyThemes(it);
          const fallback = THEME_IMAGES[themes[0]];
          const title = it?.title || "";
          const addr = it?.spatialCoverage || "";
          const image = (await getPlacePhoto(`${title} ${addr}`)) || fallback;
          return {
            id: it?.seq || `${pageNo}-${i}`,
            title,
            addr,
            keywords: it?.keywords || "",
            themes,
            image,
          };
        })
      );
      setItems(mapped);
      const total = Math.min(Math.ceil(totalCount / 20), 10); // 최대 10페이지만
      setTotalPages(total);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      console.error("데이터 불러오기 실패:", e);
    } finally {
      setLoading(false);
    }
  };

  /** ✅ 필터링 */
  const filtered = useMemo(() => {
    return items.filter((p) => {
      if (themes.size) {
        const match = p.themes?.some((t) => themes.has(t));
        if (!match) return false;
      }
      if (query && !p.title.toLowerCase().includes(query.toLowerCase()))
        return false;
      return true;
    });
  }, [items, query, themes]);

  /** ✅ 테마 토글 */
  const toggleTheme = (t) => {
    setThemes((prev) => {
      const s = new Set(prev);
      s.has(t) ? s.delete(t) : s.add(t);
      return s;
    });
  };

  /** ✅ 페이지 블록 계산 (5개씩 표시) */
  const pageGroup = Math.floor((page - 1) / 5);
  const start = pageGroup * 5 + 1;
  const end = Math.min(start + 4, totalPages);
  const visiblePages = Array.from(
    { length: end - start + 1 },
    (_, i) => start + i
  );

  return (
    <div style={styles.page}>
      <h1>여행지 탐색</h1>

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="검색어 입력..."
        style={styles.search}
      />

      <div style={styles.themeWrap}>
        {THEMES.map((t) => (
          <button
            key={t}
            onClick={() => toggleTheme(t)}
            style={{
              ...styles.themeBtn,
              background: themes.has(t) ? "#ffe8d9" : "white",
              borderColor: themes.has(t) ? "#ff7f30" : "#ddd",
              color: themes.has(t) ? "#ff7f30" : "#333",
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <div style={{ textAlign: "center", marginTop: 40 }}>
          📡 불러오는 중...
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: "center", marginTop: 40 }}>
          😢 검색 결과 없음
        </div>
      ) : (
        <>
          <div style={styles.grid}>
            {filtered.map((p) => (
              <PlaceCard key={p.id} place={p} saved={saved} onToggle={toggle} />
            ))}
          </div>

          {/* ✅ 페이지네이션 */}
          <div style={styles.pagination}>
            {start > 1 && (
              <button onClick={() => setPage(start - 1)} style={styles.pageBtn}>
                ◀ 이전
              </button>
            )}

            {visiblePages.map((p) => (
              <button
                key={p}
                onClick={() => setPage(p)}
                style={{
                  ...styles.pageBtn,
                  background: page === p ? "#ff7f30" : "#fff",
                  color: page === p ? "#fff" : "#333",
                }}
              >
                {p}
              </button>
            ))}

            {end < totalPages && (
              <button onClick={() => setPage(end + 1)} style={styles.pageBtn}>
                다음 ▶
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

const styles = {
  page: {
    maxWidth: 1200,
    margin: "0 auto",
    padding: 20,
    background: "#fffaf4",
  },
  search: {
    width: "100%",
    padding: 12,
    borderRadius: 10,
    border: "1px solid #ffc89c",
    marginBottom: 14,
    outline: "none",
    fontSize: 14,
    boxShadow: "0 2px 6px rgba(255,127,48,0.1)",
  },
  themeWrap: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 16,
  },
  themeBtn: {
    border: "1px solid #ffd4ad",
    borderRadius: 999,
    padding: "6px 12px",
    fontSize: 13,
    cursor: "pointer",
    background: "white",
    color: "#333",
    fontWeight: 500,
    transition: "all 0.2s ease",
  },
  pagination: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    marginTop: 30,
  },
  pageBtn: {
    border: "1px solid #ffd4ad",
    borderRadius: 8,
    padding: "6px 12px",
    fontSize: 13,
    cursor: "pointer",
    fontWeight: 500,
    transition: "0.2s",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
    gap: 20,
  },
  card: {
    background: "#fff",
    borderRadius: 14,
    border: "1px solid #ffe0c2",
    overflow: "hidden",
    boxShadow: "0 3px 10px rgba(255,127,48,0.08)",
  },
};
