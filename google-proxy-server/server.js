// google-proxy-server/server.js
// 외부 API 키를 브라우저에 노출하지 않기 위한 프록시 서버.
// 프론트는 이 서버의 /api/* 엔드포인트만 호출하고, 키는 서버 환경변수(.env)에만 둔다.
import express from "express";
import axios from "axios";
import cors from "cors";
import { rateLimit } from "express-rate-limit";

const {
  GOOGLE_API_KEY,
  GEMINI_API_KEY,
  KCISA_API_KEY,
  ALLOWED_ORIGINS = "http://localhost:3000",
  PORT = 8080,
} = process.env;

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const MAX_PROMPT_LENGTH = 8000;

export function createApp() {
  const app = express();
  app.use(express.json({ limit: "32kb" }));

  // 허용한 출처(프론트 주소)에서 온 요청만 받는다.
  const allowed = ALLOWED_ORIGINS.split(",").map((o) => o.trim());
  app.use(cors({ origin: allowed }));

  // 프록시 주소를 아는 누구나 키를 대신 쓰는 것을 막기 위한 요청 횟수 제한.
  // 일반 API: IP당 1분에 60회, 비용이 드는 LLM 호출: IP당 1분에 10회.
  const generalLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_PER_MIN || 60),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "요청이 너무 많습니다. 잠시 후 다시 시도하세요." },
  });
  const llmLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: Number(process.env.LLM_RATE_LIMIT_PER_MIN || 10),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "AI 요청이 너무 많습니다. 잠시 후 다시 시도하세요." },
  });
  app.use("/api", generalLimiter);

  app.get("/api/health", (req, res) => res.json({ ok: true }));

  // Google Places: 장소 이름 → 대표 사진 URL
  app.get("/api/photo", async (req, res) => {
    const query = req.query.query;
    if (!query) return res.status(400).json({ error: "검색어가 없습니다." });
    try {
      const { data } = await axios.get(
        "https://maps.googleapis.com/maps/api/place/findplacefromtext/json",
        {
          params: {
            input: query,
            inputtype: "textquery",
            fields: "photos",
            key: GOOGLE_API_KEY,
          },
        }
      );
      const photoRef = data?.candidates?.[0]?.photos?.[0]?.photo_reference;
      if (!photoRef) return res.json({ photoUrl: null });

      // 사진 URL에 키가 붙지 않도록, 이미지도 이 서버를 거쳐 내려준다.
      res.json({
        photoUrl: `/api/photo/image?ref=${encodeURIComponent(photoRef)}`,
      });
    } catch (err) {
      console.error("Google Places 오류:", err.message);
      res.status(502).json({ error: "Google API 요청 실패" });
    }
  });

  app.get("/api/photo/image", async (req, res) => {
    const ref = req.query.ref;
    if (!ref) return res.status(400).end();
    try {
      const upstream = await axios.get(
        "https://maps.googleapis.com/maps/api/place/photo",
        {
          params: { maxwidth: 800, photo_reference: ref, key: GOOGLE_API_KEY },
          responseType: "stream",
        }
      );
      res.set("Content-Type", upstream.headers["content-type"] || "image/jpeg");
      res.set("Cache-Control", "public, max-age=86400");
      upstream.data.pipe(res);
    } catch (err) {
      console.error("Google Photo 오류:", err.message);
      res.status(502).end();
    }
  });

  // Google Geocoding: 주소 → 좌표
  app.get("/api/geocode", async (req, res) => {
    const address = req.query.address;
    if (!address) return res.status(400).json({ error: "주소가 없습니다." });
    try {
      const { data } = await axios.get(
        "https://maps.googleapis.com/maps/api/geocode/json",
        { params: { address, key: GOOGLE_API_KEY } }
      );
      const loc = data?.results?.[0]?.geometry?.location;
      if (data.status !== "OK" || !loc) {
        return res.json({ location: null, status: data.status });
      }
      res.json({ location: { lat: loc.lat, lng: loc.lng }, status: "OK" });
    } catch (err) {
      console.error("Geocoding 오류:", err.message);
      res.status(502).json({ error: "Geocoding 요청 실패" });
    }
  });

  // Gemini: 프롬프트 → 텍스트 응답 (JSON 파싱은 프론트에서 수행)
  app.post("/api/gemini", llmLimiter, async (req, res) => {
    const { prompt, maxOutputTokens = 2048 } = req.body || {};
    if (typeof prompt !== "string" || !prompt.trim()) {
      return res.status(400).json({ error: "프롬프트가 없습니다." });
    }
    if (prompt.length > MAX_PROMPT_LENGTH) {
      return res.status(413).json({ error: "프롬프트가 너무 깁니다." });
    }
    try {
      const { data } = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: Math.min(Number(maxOutputTokens) || 2048, 8192),
          },
        },
        { headers: { "x-goog-api-key": GEMINI_API_KEY } }
      );
      const text =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || "")
          .join("\n")
          .trim() ?? "";
      res.json({ text });
    } catch (err) {
      console.error("Gemini 오류:", err.response?.status, err.message);
      res.status(502).json({ error: "AI 요청 실패" });
    }
  });

  // KCISA 문화데이터광장: 여행지 목록 (serviceKey는 서버에서만 붙인다)
  app.get("/api/kcisa", async (req, res) => {
    const pageNo = Number(req.query.pageNo) || 1;
    const numOfRows = Math.min(Number(req.query.numOfRows) || 20, 100);
    try {
      const { data } = await axios.get(
        "https://api.kcisa.kr/openapi/API_CNV_061/request",
        { params: { serviceKey: KCISA_API_KEY, pageNo, numOfRows } }
      );
      res.json(data);
    } catch (err) {
      console.error("KCISA 오류:", err.message);
      res.status(502).json({ error: "KCISA 요청 실패" });
    }
  });

  return app;
}

// 테스트에서 import할 때는 서버를 띄우지 않는다.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  const missing = ["GOOGLE_API_KEY", "GEMINI_API_KEY", "KCISA_API_KEY"].filter(
    (k) => !process.env[k]
  );
  if (missing.length) {
    console.warn(`⚠️  환경변수 누락: ${missing.join(", ")} (.env.example 참고)`);
  }
  createApp().listen(PORT, () =>
    console.log(`✅ 프록시 서버 실행: http://localhost:${PORT}`)
  );
}
