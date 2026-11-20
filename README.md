# 떠나보자 — 국내 여행지 추천 & 일정 관리 서비스

강남대학교 소프트웨어응용학과 졸업작품 (개인, 2025.03 – 2025.12)
기획, 요구사항 정의, 화면 설계, 개발까지 혼자 진행했습니다.

- **서비스 주소**: (배포 후 추가 예정)
- **기술 스택**: React 19 · React Router v7 · Firebase (Auth, Firestore) · Express (API 프록시) · Gemini API · Google Maps/Places API · KCISA 문화데이터광장 Open API

## 주요 기능
- **여행지 탐색**: KCISA 문화데이터광장 API로 지역별 여행지 목록과 상세 정보를 보여줍니다.
- **AI 장소 설명**: Gemini가 장소 이름, 주소, 키워드를 바탕으로 소개글을 만듭니다.
- **AI 일정 생성**: 도시, 일수, 테마, 예산, 동행 정보를 입력하면 Gemini가 일자별 일정을 JSON으로 만들고, 한 줄 피드백으로 다시 생성할 수 있습니다.
- **일정·찜 관리**: Firebase에 일정과 찜한 장소를 저장하고, 마이페이지와 지도에서 확인합니다.

## 구조

```
브라우저 (React)                     google-proxy-server (Express)          외부 API
──────────────────                  ─────────────────────────────          ─────────────
src/utils/proxyApi.js  ── /api/gemini  ──►  키는 서버 .env에만  ──────────►  Gemini
                       ── /api/geocode ──►  CORS: 허용 출처만   ──────────►  Google Geocoding
                       ── /api/photo   ──►  요청 횟수 제한      ──────────►  Google Places
                       ── /api/kcisa   ──►                     ──────────►  KCISA
```

브라우저 코드에는 Gemini, Google Places/Geocoding, KCISA 키가 없습니다. 지도 표시용 Google Maps JavaScript API 키만 브라우저에 있는데, 이 API는 브라우저에서 키를 쓰도록 설계되어 있습니다. 그래서 Google Cloud 콘솔에서 **HTTP 리퍼러 제한**으로 보호합니다.

## 트러블슈팅: API 키가 빌드 결과물에 노출되던 문제

**문제**: 처음에는 Gemini와 Google API 키를 `REACT_APP_` 환경변수로 관리했습니다. 그런데 배포 후 번들 파일을 열어 보니 키 값이 그대로 들어 있었습니다. CRA는 `REACT_APP_` 값을 빌드할 때 코드에 그대로 박아 넣기 때문에, 환경변수에 뒀다고 해서 숨겨지는 게 아니었습니다.

**1차 조치**: Express 프록시 서버를 만들어 Google Places 호출을 서버로 옮겼습니다.

**남아 있던 문제와 마무리** (2026.11):
1. Gemini, Geocoding, KCISA 호출은 여전히 브라우저에서 키를 붙여 보내고 있었습니다. → 모두 프록시 엔드포인트(`/api/gemini`, `/api/geocode`, `/api/kcisa`)로 옮겼습니다. 사진 URL에도 키가 붙어 나가던 것을 `/api/photo/image`로 서버가 이미지를 대신 내려주도록 바꿨습니다.
2. 프록시 서버 코드와 `index.html`에 키가 직접 적혀 있었습니다. → 서버는 `.env`, 지도 스크립트는 `%REACT_APP_GOOGLE_MAPS_API_KEY%`로 바꿨습니다. 코드에서 지워도 Git 기록에는 남아 있으므로, 노출됐던 키는 폐기하고 새로 발급해야 합니다.
3. 프록시 엔드포인트에 인증이 없어서 주소를 아는 사람이면 누구나 내 키로 API를 호출할 수 있었습니다. → **요청 횟수 제한**(IP당 1분에 일반 60회, 비용이 드는 AI 호출은 10회)과 **CORS 허용 출처 제한**을 추가했습니다. 프롬프트 길이도 8,000자로 제한했습니다.
4. `setupProxy.js`는 개발 서버에서만 동작해서 배포 환경에서는 KCISA 호출이 막혔습니다. → KCISA도 프록시 서버를 거치도록 바꿔 개발과 운영의 경로를 하나로 통일했습니다.

**확인**: `npm run build` 결과물(`build/`)에서 `AIza`(Google 키 접두사), `generativelanguage`, `serviceKey` 문자열을 검색해 키와 직접 호출이 남아 있지 않음을 확인했습니다.

## 트러블슈팅: LLM 응답이 온전한 JSON으로 오지 않는 문제

Gemini에 "JSON으로만 답하라"고 해도 ```` ```json ```` 코드펜스로 감싸거나 앞뒤에 설명문을 붙여 보내는 경우가 있었습니다. `src/utils/safeParseJSON.js`에서 ① 그대로 파싱 → ② 코드펜스를 제거하고 첫 `{`부터 마지막 `}`까지 잘라 다시 파싱 → ③ 그래도 실패하면 에러를 던지거나, 장소 설명처럼 텍스트로도 쓸 수 있는 경우에는 원문을 그대로 사용합니다. 이 동작은 단위 테스트로 검증합니다.

## 실행 방법

```bash
# 1) 프록시 서버
cd google-proxy-server
cp .env.example .env      # GOOGLE_API_KEY, GEMINI_API_KEY, KCISA_API_KEY 입력
npm install
npm start                 # http://localhost:8080 (Node 20.6 이상)

# 2) 프론트엔드 (새 터미널)
cd ..
cp .env.example .env      # REACT_APP_PROXY_URL, 지도 키, Firebase 설정 입력
npm install
npm start                 # http://localhost:3000
```

## 테스트

```bash
# 프록시 서버: CORS 허용 출처, 요청 횟수 제한(429), 입력 검증(400/413)
cd google-proxy-server && npm test

# 프론트: LLM 응답 JSON 복구 로직
npm test -- --watchAll=false src/utils
```

## 남은 과제
- Git 기록에 남은 기존 Google API 키 폐기·재발급 (Google Cloud 콘솔)
- 프록시 서버에 사용자 인증(Firebase ID 토큰 검증)을 붙여, 로그인한 사용자만 AI 기능을 쓰도록 제한
- 요청 횟수 제한을 서버 메모리가 아닌 공용 저장소(Redis 등)로 옮겨 서버가 여러 대일 때도 동작하게 하기
