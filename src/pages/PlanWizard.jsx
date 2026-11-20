import React, { useEffect, useState } from "react";
import useAuthUser from "../hooks/useAuthUser";
import { db } from "../firebase";
import { collection, onSnapshot } from "firebase/firestore";
import { savePlan } from "../utils/userData";
import { callGemini } from "../utils/proxyApi";
import { safeParseJSON } from "../utils/safeParseJSON";


/** ✅ 기본 일정 생성용 프롬프트 */
async function callAIPlan({
  city,
  days,
  themes,
  budget,
  pace,
  companions,
  mustEat,
  notes,
}) {
  const system = `
너는 한국 여행 일정 설계 전문가야.
반드시 아래 JSON 형식으로만 응답해.

{
  "summary": string,
  "tips": string[],
  "days": [
    {
      "dateOffset": number,
      "title": string,
      "items": [
        {
          "time": "HH:mm",
          "type": "visit" | "food" | "move" | "rest",
          "name": string,
          "address": string | null,
          "note": string
        }
      ]
    }
  ]
}
`;

  const userPrompt = `
도시: ${city}
여행일수: ${days}
테마: ${themes.join(", ")}
예산: ${budget}
페이스: ${pace}
동행: ${companions}
고정 포함 장소: ${mustEat.length ? mustEat.join(", ") : "없음"}
추가 메모: ${notes || "없음"}
`;

  const text = await callGemini(system + "\n\n" + userPrompt, {
    maxOutputTokens: 8192,
  });
  return safeParseJSON(text);
}

/** ✅ 기존 일정 + 한 줄 프롬프트 기반 재생성 */
async function callAIRefine(previousPlan, userFeedback) {
  const system = `
너는 한국 여행 일정 설계 전문가야.
이전 일정(previousPlan)을 참고해서, 사용자 수정 요청(userFeedback)을 최대한 반영한 "새로운 일정"을 만들어라.
단, 항상 아래 JSON 구조를 그대로 유지해야 한다.

{
  "summary": string,
  "tips": string[],
  "days": [
    {
      "dateOffset": number,
      "title": string,
      "items": [
        {
          "time": "HH:mm",
          "type": "visit" | "food" | "move" | "rest",
          "name": string,
          "address": string | null,
          "note": string
        }
      ]
    }
  ]
}

설명 문장 없이, JSON만 반환해라.
`;

  const userPrompt = `
previousPlan(JSON):
${JSON.stringify(previousPlan)}

userFeedback(사용자 수정 요청):
${userFeedback}
`;

  const text = await callGemini(system + "\n\n" + userPrompt, {
    maxOutputTokens: 8192,
  });
  return safeParseJSON(text);
}

/** ✅ 진행률 바 */
const ProgressBar = ({ value, label }) => (
  <div style={{ marginTop: 10 }}>
    {label && (
      <div style={{ color: "#ff7f30", fontSize: 13, marginBottom: 4 }}>
        {label}
      </div>
    )}
    <div style={{ background: "#ffe6d1", borderRadius: 999, height: 8 }}>
      <div
        style={{
          width: `${value}%`,
          height: "100%",
          background: "#ff7f30",
          borderRadius: 999,
          transition: "width 0.2s ease",
        }}
      />
    </div>
  </div>
);

export default function PlanWizard() {
  const { user } = useAuthUser?.() ?? { user: null };

  const [favorites, setFavorites] = useState([]);
  const [selected, setSelected] = useState([]);

  const [plan, setPlan] = useState(null); // 현재 화면에 보이는 일정
  const [initialPlan, setInitialPlan] = useState(null); // 첫 생성 시 일정 백업

  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [loadingAI, setLoadingAI] = useState(false);
  const [error, setError] = useState("");

  // 여행 조건
  const [city, setCity] = useState("서울");
  const [days, setDays] = useState(2);
  const [themes, setThemes] = useState(["맛집", "힐링"]);
  const [budget, setBudget] = useState("중간");
  const [pace, setPace] = useState("보통");
  const [companions, setCompanions] = useState("연인");
  const [notes, setNotes] = useState("");

  // 프롬프트 기반 재요청용
  const [feedback, setFeedback] = useState("");
  const [refining, setRefining] = useState(false);

  /** ✅ 찜 목록 실시간 구독 */
  useEffect(() => {
    if (!user?.uid) return;
    const q = collection(db, "users", user.uid, "favorites");
    const off = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setFavorites(list);
    });
    return () => off();
  }, [user?.uid]);

  /** ✅ AI 일정 기본 생성 */
  const generate = async () => {
    if (selected.length === 0) {
      alert("AI가 참고할 여행지를 하나 이상 선택해 주세요.");
      return;
    }

    setLoadingAI(true);
    setProgress(0);
    setProgressLabel("AI 일정 생성 중...");
    setError("");

    let current = 0;
    const timer = setInterval(() => {
      current += Math.random() * 4;
      if (current < 90) setProgress(current);
    }, 250);

    try {
      const result = await callAIPlan({
        city,
        days,
        themes,
        budget,
        pace,
        companions,
        mustEat: selected.map((f) => f.name),
        notes,
      });

      clearInterval(timer);
      setProgress(100);
      setProgressLabel("완료!");

      setInitialPlan(result);
      setPlan(result);
      setFeedback("");
      setTimeout(() => {
        setProgress(0);
        setProgressLabel("");
      }, 800);
    } catch (e) {
      console.error(e);
      clearInterval(timer);
      setProgress(100);
      setProgressLabel("오류 발생");
      setError(e.message || "AI 응답 처리 중 오류가 발생했습니다.");
    } finally {
      setLoadingAI(false);
    }
  };

  /** ✅ 프롬프트 기반 재요청 (수정) */
  const refine = async () => {
    if (!plan) {
      alert("먼저 AI로 일정을 생성해 주세요.");
      return;
    }
    if (!feedback.trim()) {
      alert("어떻게 바꾸고 싶은지 한 줄이라도 적어 주세요.");
      return;
    }

    setRefining(true);
    setProgress(0);
    setProgressLabel("AI가 일정을 다시 다듬는 중...");
    setError("");

    let current = 0;
    const timer = setInterval(() => {
      current += Math.random() * 4;
      if (current < 90) setProgress(current);
    }, 250);

    try {
      const result = await callAIRefine(plan, feedback);
      clearInterval(timer);
      setProgress(100);
      setProgressLabel("수정 완료!");
      setPlan(result);
      setTimeout(() => {
        setProgress(0);
        setProgressLabel("");
      }, 800);
    } catch (e) {
      console.error(e);
      clearInterval(timer);
      setProgress(100);
      setProgressLabel("오류 발생");
      setError(e.message || "AI 재요청 중 오류가 발생했습니다.");
    } finally {
      setRefining(false);
    }
  };

  /** ✅ 일정 저장 (파이어스토어/백엔드) */
  const save = async () => {
    if (!user?.uid) {
      alert("로그인이 필요합니다.");
      return;
    }
    if (!plan) {
      alert("저장할 일정이 없습니다.");
      return;
    }

    try {
      const detailed = {
        title: `${city} ${days}일 코스 (${themes.join("/")})`,
        summary: plan.summary || "",
        tips: plan.tips || [],
        createdAt: Date.now(),
        meta: { city, days, themes, budget, pace, companions },
        days: (plan.days || []).map((d) => ({
          title: d.title,
          dateOffset: d.dateOffset,
          items: (d.items || []).map((it) => ({
            time: it.time,
            name: it.name,
            type: it.type,
            note: it.note || "",
            address: it.address || null,
          })),
        })),
      };

      await savePlan(user.uid, detailed);
      alert("일정을 저장했어요!");
    } catch (e) {
      console.error("저장 실패:", e);
      alert("저장에 실패했습니다. 다시 시도해 주세요.");
    }
  };

  /** ✅ 첫 생성 버전으로 되돌리기 */
  const resetToInitial = () => {
    if (!initialPlan) return;
    setPlan(initialPlan);
  };

  return (
    <div style={styles.page}>
      <h1 style={styles.title}>AI 여행 일정 생성기</h1>

      {/* 🔸 1. 찜한 여행지 선택 영역 */}
      <div style={styles.card}>
        <h2 style={styles.sectionTitle}>📍 찜한 여행지에서 참고할 장소 선택</h2>
        {favorites.length === 0 ? (
          <p style={styles.textMuted}>아직 찜한 여행지가 없습니다.</p>
        ) : (
          <div style={styles.favGrid}>
            {favorites.map((f) => {
              const checked = selected.some((s) => s.id === f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  style={{
                    ...styles.favCard,
                    borderColor: checked ? "#ff7f30" : "#eee",
                    background: checked ? "#fff7ef" : "#fff",
                  }}
                  onClick={() =>
                    setSelected((prev) =>
                      checked ? prev.filter((p) => p.id !== f.id) : [...prev, f]
                    )
                  }
                >
                  <div style={{ flex: 1, textAlign: "left" }}>
                    <div style={{ fontWeight: 600 }}>{f.name}</div>
                    <div style={styles.favMeta}>
                      {f.city || f.location || ""}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    readOnly
                    checked={checked}
                    style={{ accentColor: "#ff7f30" }}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 🔸 2. 여행 조건 설정 */}
      <div style={styles.card}>
        <h2 style={styles.sectionTitle}>⚙️ 여행 조건 설정</h2>
        <div style={styles.grid}>
          <label>도시</label>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            style={styles.input}
          />

          <label>여행 일수</label>
          <input
            type="number"
            min={1}
            max={10}
            value={days}
            onChange={(e) => setDays(Number(e.target.value) || 1)}
            style={styles.input}
          />

          <label>동행</label>
          <select
            value={companions}
            onChange={(e) => setCompanions(e.target.value)}
            style={styles.input}
          >
            <option value="혼자">혼자</option>
            <option value="연인">연인</option>
            <option value="친구">친구</option>
            <option value="가족">가족</option>
          </select>

          <label>예산</label>
          <select
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            style={styles.input}
          >
            <option value="저렴">저렴</option>
            <option value="중간">중간</option>
            <option value="프리미엄">프리미엄</option>
          </select>

          <label>페이스</label>
          <select
            value={pace}
            onChange={(e) => setPace(e.target.value)}
            style={styles.input}
          >
            <option value="여유">여유</option>
            <option value="보통">보통</option>
            <option value="빡빡">빡빡</option>
          </select>

          <label>추가 메모</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            style={{ ...styles.input, minHeight: 60, resize: "vertical" }}
            placeholder="가고 싶은 분위기, 피하고 싶은 것 등을 적어 주세요."
          />
        </div>

        <div style={styles.buttonRow}>
          <button
            type="button"
            style={styles.primaryBtn}
            onClick={generate}
            disabled={loadingAI}
          >
            {loadingAI ? "AI가 일정 만드는 중..." : "AI로 일정 만들기"}
          </button>
          <button
            type="button"
            style={styles.outlineBtn}
            onClick={save}
            disabled={!plan}
          >
            수정된 일정 저장
          </button>
        </div>

        {(loadingAI || refining || progress > 0) && (
          <ProgressBar value={progress} label={progressLabel} />
        )}
      </div>

      {/* 🔸 오류 표시 */}
      {error && (
        <div style={{ ...styles.card, borderColor: "#fca5a5" }}>
          <strong style={{ color: "#b91c1c" }}>⚠ 오류</strong>
          <div style={{ marginTop: 4 }}>{error}</div>
        </div>
      )}

      {/* 🔸 3. AI 결과 + 프롬프트 재요청 영역 */}
      {plan && (
        <div style={styles.card}>
          <div style={styles.planHeader}>
            <div>
              <h2 style={styles.sectionTitle}>🧾 AI 일정 결과</h2>
              <p style={styles.textMuted}>
                아래 일정이 AI가 만든 초안이에요. 마음에 안 드는 부분은 아래
                입력창에 원하는 방향을 적고, 다시 요청해 보세요.
              </p>
            </div>
            <button
              type="button"
              style={styles.smallOutlineBtn}
              onClick={resetToInitial}
              disabled={!initialPlan}
            >
              처음 생성한 버전으로 되돌리기
            </button>
          </div>

          {/* 요약 */}
          {plan.summary && (
            <div style={styles.summaryBox}>
              <div style={styles.summaryLabel}>요약</div>
              <div>{plan.summary}</div>
            </div>
          )}

          {/* 하루씩 카드 형태로 출력 */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {(plan.days || []).map((d, idx) => (
              <div key={idx} style={styles.dayCard}>
                <div style={styles.dayHeader}>
                  <span style={styles.dayBadge}>
                    Day {d.dateOffset ?? idx + 1}
                  </span>
                  <span style={styles.dayTitle}>{d.title}</span>
                </div>
                <ul style={styles.dayList}>
                  {(d.items || []).map((it, i) => (
                    <li key={i} style={styles.dayItem}>
                      <div style={styles.timeCol}>{it.time}</div>
                      <div style={styles.mainCol}>
                        <div style={styles.itemName}>{it.name}</div>
                        {it.note && (
                          <div style={styles.itemNote}>{it.note}</div>
                        )}
                      </div>
                      <div style={styles.typeBadge(it.type)}>
                        {it.type === "food"
                          ? "식사"
                          : it.type === "move"
                          ? "이동"
                          : it.type === "rest"
                          ? "휴식"
                          : "관광"}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {/* 프롬프트 재요청 입력 */}
          <div style={styles.feedbackBox}>
            <label style={styles.feedbackLabel}>
              ✏️ 이 일정, 어떻게 바꾸고 싶나요?
            </label>
            <textarea
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              style={styles.feedbackTextarea}
              placeholder={`예시)\n- 첫째 날은 카페 위주로 힐링 코스로 바꿔줘\n- 이동 시간을 줄이고, 한강 야경 코스를 꼭 넣어줘\n- 맛집을 더 저렴한 곳 위주로 다시 짜줘`}
            />
            <div style={styles.buttonRow}>
              <button
                type="button"
                style={styles.primaryBtn}
                onClick={refine}
                disabled={refining}
              >
                {refining
                  ? "AI가 일정을 다시 다듬는 중..."
                  : "이 내용으로 다시 만들어줘"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 🎨 인라인 스타일 */
const styles = {
  page: {
    maxWidth: 960,
    margin: "40px auto",
    padding: "0 16px 40px",
  },
  title: {
    fontSize: 26,
    fontWeight: 700,
    marginBottom: 20,
    color: "#ff7f30",
  },
  card: {
    borderRadius: 16,
    border: "1px solid #ffe0c2",
    padding: 20,
    background: "#fff",
    boxShadow: "0 4px 12px rgba(0,0,0,0.04)",
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 600,
    marginBottom: 6,
  },
  textMuted: {
    fontSize: 13,
    color: "#6b7280",
  },
  favGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
    gap: 10,
    marginTop: 10,
  },
  favCard: {
    borderRadius: 12,
    border: "1px solid #eee",
    padding: "10px 12px",
    display: "flex",
    alignItems: "center",
    gap: 10,
    cursor: "pointer",
  },
  favMeta: {
    fontSize: 12,
    color: "#6b7280",
    marginTop: 2,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "80px 1fr",
    gap: 8,
    alignItems: "flex-start",
    fontSize: 14,
  },
  input: {
    borderRadius: 8,
    border: "1px solid #e5e7eb",
    padding: "6px 10px",
    fontSize: 14,
    outline: "none",
  },
  buttonRow: {
    display: "flex",
    gap: 10,
    marginTop: 14,
  },
  primaryBtn: {
    background: "#ff7f30",
    color: "#fff",
    borderRadius: 999,
    border: "none",
    padding: "8px 18px",
    fontWeight: 600,
    fontSize: 14,
    cursor: "pointer",
  },
  outlineBtn: {
    background: "#fff",
    color: "#374151",
    borderRadius: 999,
    border: "1px solid #e5e7eb",
    padding: "8px 18px",
    fontWeight: 500,
    fontSize: 14,
    cursor: "pointer",
  },
  smallOutlineBtn: {
    background: "#fff",
    color: "#6b7280",
    borderRadius: 999,
    border: "1px solid #e5e7eb",
    padding: "5px 10px",
    fontSize: 12,
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  planHeader: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    alignItems: "flex-start",
    marginBottom: 10,
  },
  summaryBox: {
    background: "#fff7ef",
    borderRadius: 12,
    padding: "10px 12px",
    marginBottom: 12,
    fontSize: 14,
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: 600,
    color: "#f97316",
    marginBottom: 4,
  },
  dayCard: {
    background: "#f9fafb",
    borderRadius: 12,
    padding: 10,
  },
  dayHeader: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  dayBadge: {
    fontSize: 11,
    padding: "2px 8px",
    borderRadius: 999,
    background: "#ffedd5",
    color: "#c05621",
    fontWeight: 600,
  },
  dayTitle: {
    fontSize: 14,
    fontWeight: 600,
  },
  dayList: {
    listStyle: "none",
    padding: 0,
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  dayItem: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    fontSize: 13,
  },
  timeCol: {
    width: 52,
    color: "#6b7280",
  },
  mainCol: {
    flex: 1,
  },
  itemName: {
    fontWeight: 500,
  },
  itemNote: {
    fontSize: 12,
    color: "#6b7280",
  },
  typeBadge: (type) => ({
    fontSize: 11,
    padding: "2px 8px",
    borderRadius: 999,
    background:
      type === "food"
        ? "#fee2e2"
        : type === "move"
        ? "#dbeafe"
        : type === "rest"
        ? "#dcfce7"
        : "#e5e7eb",
    color: "#374151",
    whiteSpace: "nowrap",
  }),
  feedbackBox: {
    marginTop: 18,
    borderTop: "1px solid #f3f4f6",
    paddingTop: 12,
  },
  feedbackLabel: {
    fontSize: 14,
    fontWeight: 500,
    marginBottom: 6,
  },
  feedbackTextarea: {
    width: "100%",
    minHeight: 80,
    borderRadius: 10,
    border: "1px solid #e5e7eb",
    padding: 10,
    fontSize: 14,
    resize: "vertical",
  },
};
