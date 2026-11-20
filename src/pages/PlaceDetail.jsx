import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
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
import { callGemini, geocode } from "../utils/proxyApi";
import { safeParseJSON } from "../utils/safeParseJSON";


/** ✅ AI 설명 (Gemini 2.5-flash) */
async function fetchAiPlaceInfo(title, addr, keywords = "") {
  const system = `
너는 한국 여행지를 소개하는 작가야.
아래 정보를 바탕으로 간단한 한국어 설명문을 JSON으로 반환해.
{
  "description": string
}
`;

  const user = `
장소명: ${title}
주소: ${addr}
키워드: ${keywords || "없음"}
`;

  const text = await callGemini(system + "\n\n" + user, {
    maxOutputTokens: 2048,
  });
  return safeParseJSON(text, (t) => ({ description: t }));
}

/** ✅ 주소 → 좌표 변환 (프록시 서버의 Geocoding 사용) */
const fetchCoordsFromAddress = geocode;

/** ✅ Firestore 찜 훅 */
function useFavorites() {
  const { user } = useAuthUser();
  const [saved, setSaved] = useState([]);

  useEffect(() => {
    if (!user) return;
    const q = collection(db, "users", user.uid, "favorites");
    const unsub = onSnapshot(q, (snap) => setSaved(snap.docs.map((d) => d.id)));
    return unsub;
  }, [user]);

  /** ❤️ 찜 토글 (주소 → 좌표 변환 + 저장) */
  const toggle = async (place) => {
    if (!user) return alert("로그인이 필요합니다.");
    if (!place?.id) return alert("잘못된 장소 데이터입니다.");

    const ref = doc(db, "users", user.uid, "favorites", place.id);
    const isSaved = saved.includes(place.id);

    try {
      if (isSaved) {
        await deleteDoc(ref);
        alert("찜이 해제되었습니다 💔");
      } else {
        // ✅ 주소를 좌표로 변환
        const coords = await fetchCoordsFromAddress(place.addr);

        await setDoc(ref, {
          name: place.title || "이름 없음",
          city: place.addr || "",
          themes: place.themes || (place.theme ? [place.theme] : []),
          keywords: place.keywords || "",
          thumbnail: place.image || "",
          lat: coords.lat,
          lng: coords.lng,
          createdAt: serverTimestamp(),
        });

        alert("찜 목록에 추가되었습니다 ❤️");
      }
    } catch (e) {
      console.error("찜 오류:", e);
      alert("찜하기 중 오류 발생: " + e.message);
    }
  };

  return { saved, toggle };
}

/** ✅ PlaceDetail 메인 */
export default function PlaceDetail() {
  const { state: place } = useLocation();
  const navigate = useNavigate();
  const { saved, toggle } = useFavorites();

  const [aiDesc, setAiDesc] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /** ✅ AI 설명 불러오기 */
  useEffect(() => {
    if (!place || place.description) return;
    const runAI = async () => {
      setLoading(true);
      setError("");
      try {
        const result = await fetchAiPlaceInfo(
          place.title,
          place.addr,
          place.keywords
        );
        setAiDesc(result.description || "AI 설명을 불러올 수 없습니다.");
      } catch (err) {
        console.error("AI 오류:", err);
        setError("AI 설명 생성 실패: " + err.message);
      } finally {
        setLoading(false);
      }
    };
    runAI();
  }, [place]);

  if (!place)
    return (
      <div style={styles.container}>
        <p>잘못된 접근입니다.</p>
        <button onClick={() => navigate("/")}>돌아가기</button>
      </div>
    );

  return (
    <div style={styles.container}>
      <button onClick={() => navigate(-1)} style={styles.backBtn}>
        ← 돌아가기
      </button>

      <img src={place.image} alt={place.title} style={styles.image} />
      <h2>{place.title}</h2>
      <p style={styles.addr}>📍 {place.addr}</p>

      {/* ✅ 테마 및 키워드 */}
      <div style={styles.tags}>
        {Array.isArray(place.themes)
          ? place.themes.map((t, i) => (
              <span key={i}>
                #{t}
                {i < place.themes.length - 1 && " "}
              </span>
            ))
          : place.theme && <span>#{place.theme}</span>}
        {place.keywords && <span> | 키워드: {place.keywords}</span>}
      </div>

      {/* ❤️ 찜 버튼 */}
      <button
        onClick={() => toggle(place)}
        style={{
          ...styles.btn,
          background: saved.includes(place.id) ? "#ff7f30" : "#fff",
          color: saved.includes(place.id) ? "#fff" : "#ff7f30",
          border: "1px solid #ff7f30",
        }}
      >
        {saved.includes(place.id) ? "❤️ 찜 완료" : "🤍 찜하기"}
      </button>

      {/* 🧠 AI 설명 */}
      <div style={styles.descBox}>
        {error ? (
          <p style={{ color: "#ef4444" }}>{error}</p>
        ) : loading ? (
          <p>AI가 설명을 생성 중입니다... ⏳</p>
        ) : place.description ? (
          <div dangerouslySetInnerHTML={{ __html: place.description }} />
        ) : (
          <p>{aiDesc}</p>
        )}
      </div>
    </div>
  );
}

/** ✅ 스타일 */
const styles = {
  container: {
    maxWidth: 800,
    margin: "0 auto",
    padding: 24,
    textAlign: "center",
  },
  image: { width: "100%", borderRadius: 12, marginBottom: 16 },
  addr: { color: "#6b7280", marginBottom: 8 },
  tags: { fontSize: 14, color: "#555", marginBottom: 20 },
  descBox: {
    border: "1px solid #e5e7eb",
    padding: 16,
    borderRadius: 10,
    background: "#fffefc",
    color: "#333",
    marginTop: 20,
    lineHeight: 1.6,
  },
  btn: {
    padding: "10px 16px",
    borderRadius: 10,
    cursor: "pointer",
    fontSize: 15,
    fontWeight: 500,
    transition: "0.2s ease",
  },
  backBtn: {
    border: "none",
    background: "none",
    color: "#ff7f30",
    cursor: "pointer",
    fontSize: 16,
    marginBottom: 16,
  },
};
