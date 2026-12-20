# BMS Desktop

> Cross-package BMS (Be-Music Script) 데스크톱 애플리케이션. 리듬 게임 플레이어와 채보 에디터를 하나의 Electron 앱으로 통합한 프로젝트입니다.

[![Release](https://github.com/dotoritos-kim/bms-electron-app/actions/workflows/release.yml/badge.svg)](https://github.com/dotoritos-kim/bms-electron-app/actions/workflows/release.yml)
[![CI](https://github.com/dotoritos-kim/bms-electron-app/actions/workflows/ci.yml/badge.svg)](https://github.com/dotoritos-kim/bms-electron-app/actions/workflows/ci.yml)

## 소개

`bms-electron-app`은 BMS 계열 채보 파일(`.bms`, `.bme`, `.bml`, `.pms`, `.bmson`)을 재생하고 편집할 수 있는 Windows 데스크톱 앱입니다. 본 저장소는 다음 sibling 패키지들을 통합하는 셸 역할을 합니다.

- [`bms-core`](https://github.com/dotoritos-kim/bms-core): 파서 / 도메인 모델 / 오디오 엔진 코어
- [`bms-player`](https://github.com/dotoritos-kim/bms-player): 플레이어 UI 및 노트 렌더링
- [`bms-editor`](https://github.com/dotoritos-kim/bms-editor): 채보 에디터 (편집 / 단축키 / 패턴 라이브러리)

### 주요 기능

- **Player**: 채보 재생, 키음 재생, 채보의 `#RANK` / `#DEFEXRANK` / `#TOTAL`을 판정·게이지에 반영
- **Editor**: 노트 편집 (단노트를 롱노트로 변환, 끝을 드래그해 롱노트 길이 조절), BPM Tap, MIDI 매핑, 패턴 라이브러리, AI 자동 채보, 오디오 슬라이서, 파형 오버레이
- **키 모드**: 4K~48K. 4K / 6K / 8K (U_E Yuipack) 채보는 Qwilight가 읽는 방식(`#4K` / `#6K` / `#8K` 명령과 IIDX 채널)으로 저장하고 다시 열어도 키 모드가 유지됩니다.
- **BGM 레인 / 키음**: BGM 레인을 파일의 `#xxx01` 줄 순서(BMSE / iBMSC의 B1, B2… 열)대로 배치, 키음 패널에서 Ctrl/Shift+클릭으로 키음 여러 개를 골라 해당 노트를 한 번에 선택, AI 채보와 패턴 배치는 같은 박자에서 울리는 BGM 키음을 노트로 옮겨 받습니다 (울리는 키음이 없으면 노트를 놓지 않음).
- **재생 화면**: 재생 중에는 판정선이 화면 아래에서 20% 높이에 고정되고 채보가 그 위로 흘러갑니다. 화면 위치는 오디오 시계를 따라가는 프레임 단위 재생 시계로 계산해 판정선이 떨리지 않습니다. 멈춘 상태에서는 노트 뒤에 얇은 선만 표시합니다.
- **키음 배치 검사** (설정 → 키음 배치 검사): 원본 BMS(보통 모든 키음이 BGM에 있는 BLANK 파일)와 지금 차트가 저장될 내용을 비교합니다. 레인은 보지 않고 위치와 소리만 비교해 어긋남 / 소리 바뀜(같은 자리의 같은 번호가 다른 WAV 파일을 가리킴. `#WAV` 번호가 바뀌었거나 `#BASE 62` 대소문자가 섞인 경우) / 빠짐 / 추가됨으로 나눠 보여 주고, 각 행의 "이동" 버튼으로 그 위치로 갈 수 있습니다. 1/192 격자를 벗어난 위치(BMSE로 열면 어긋남)와 원본의 대소문자 합쳐짐도 경고합니다.
- **스냅**: 스냅이 켜져 있으면 붙여넣기와 패턴 배치 모두 커서 아래 격자선을 기준으로 놓입니다.
- **에디터 옵션** (설정 → 에디터 옵션): 노트 드래그 방향, 채보를 열 때의 BGM 레인 배치, 화면에 보이는 BGM 레인 수
- **저장**: 원본 인코딩(Shift_JIS, EUC-KR, UTF-8 BOM 등) 그대로 저장, 모델링하지 않은 채널 보존, `#EXBPMxx` / `#LNTYPE 2` 지원
- **세션 복원**: 마지막으로 열었던 파일과 라우트를 자동으로 복구
- **파일 연관(File Association)**: `.bms` / `.bme` / `.bml` / `.pms` / `.bmson` 더블클릭으로 실행
- **메뉴 단축키**: `Ctrl+O` / `Ctrl+Shift+O` / `Ctrl+S` / `Ctrl+Shift+S`

## 요구 사항

- **Node.js** 20.x (CI 기준)
- **npm** 10+
- **Windows 10/11** (배포 타겟; 개발은 macOS/Linux에서도 가능)
- **Git submodule 지원**: sibling 패키지(`bms-core`, `bms-player`, `bms-editor`)는 `vendor/` 하위에 submodule로 포함되며 npm workspaces로 연결됩니다.

## 빠른 시작

```bash
# 저장소 클론 (submodule 포함)
git clone --recurse-submodules https://github.com/dotoritos-kim/bms-electron-app.git
cd bms-electron-app

# 이미 clone한 경우라면
# git submodule update --init --recursive

# 워크스페이스 전체 의존성 설치 (root + vendor/*)
npm ci --legacy-peer-deps

# sibling 패키지 빌드 (npm workspaces)
npm run build --workspace=@rhythm-archive/bms-core
npm run build --workspace=@rhythm-archive/bms-player
npm run build --workspace=@rhythm-archive/bms-editor

# 앱 실행
npm run dev
```

> 개발 중에는 `electron.vite.config.ts`의 별칭이 `vendor/<pkg>/src/index.ts`를 직접 가리키므로, sibling 패키지를 매번 다시 빌드하지 않아도 HMR이 동작합니다. 단, `npm run package`로 배포 빌드를 만들 때는 위 sibling 빌드가 선행되어야 합니다.

## npm 스크립트

| 스크립트 | 설명 |
| --- | --- |
| `npm run dev` | electron-vite 개발 서버 + Electron 메인 프로세스 동시 실행 (HMR) |
| `npm run build` | main / preload / renderer 번들을 `out/`에 빌드 |
| `npm start` | 빌드된 결과물을 Electron으로 실행 |
| `npm run preview` | electron-vite preview |
| `npm run package` | `electron-builder --win`으로 NSIS / Portable 패키징 |
| `npm run type-check` | `tsconfig.node.json` + `tsconfig.web.json` 타입 검사 |
| `npm test` | Vitest 단위 테스트 (1회) |
| `npm run test:watch` | Vitest watch 모드 |
| `npm run test:coverage` | v8 커버리지 리포트 |
| `npm run test:compat` | `tests/compatibility/` 호환성 스위트 |
| `npm run test:e2e` | Playwright E2E |
| `npm run test:all` | Vitest + Playwright 전부 실행 |
| `npm run test:mutation` | Stryker 변이 테스트 |
| `npm run i18n:extract` | 소스에서 i18n 키를 추출해 locale JSON 갱신 |
| `npm run i18n:check` | locale JSON이 소스와 어긋나면 실패 |
| `npm run lint:i18n` | 하드코딩 한국어 금지 ESLint 룰 |
| `npm run format` / `format:check` | Prettier 적용 / 검사 |

## 프로젝트 구조

```
bms-electron-app/
├── src/                       # 앱 본체 (main / preload / renderer / shared)
│   ├── main/                  # Electron Main 프로세스
│   │   ├── index.ts           # 앱 부트, BrowserWindow 생성
│   │   ├── menu.ts            # 애플리케이션 메뉴
│   │   ├── ipc/               # IPC 핸들러 (file / audio / locale / handle / validate)
│   │   └── store/, i18n/      # 로케일 저장, 메인 프로세스 메뉴 번역
│   ├── preload/               # contextBridge: window.api 노출
│   │   ├── index.ts
│   │   └── index.d.ts
│   ├── renderer/              # React 19 + Vite 렌더러
│   │   ├── App.tsx            # 라우트(home / player / editor) + 세션 복원
│   │   ├── main.tsx
│   │   ├── index.html
│   │   ├── routes/            # Home / Player / Editor
│   │   ├── components/        # Layout, Dialog, Toast, Waveform, ...
│   │   ├── stores/            # Zustand 스토어 (editorStore, editorOptionsStore)
│   │   ├── hooks/, lib/, workers/
│   │   └── global.css         # Tailwind v4 entry
│   └── shared/
│       └── ipc-contract.ts    # main ↔ renderer IPC 타입 계약
├── vendor/                    # Git submodule (npm workspace)
│   ├── bms-core/              # 파서 / 도메인 모델 / 오디오 엔진 코어
│   ├── bms-player/            # 플레이어 UI 및 노트 렌더링
│   └── bms-editor/            # 채보 에디터
├── scripts/                   # dev.js, generate-test-fixtures.ts, generate-app-icon.py ...
├── tests/                     # Vitest + Playwright
├── build/                     # 앱 아이콘 (icon.ico / icon.png)
├── docs/                      # BMS 스펙 준수 현황 / QA 전략 / 변경 이력 / 프롬프트 기록
├── electron.vite.config.ts
├── .gitmodules                # vendor/* submodule URL 정의
├── playwright.config.ts
├── stryker.config.mjs
├── vitest.config.ts
└── package.json               # npm workspaces 루트
```

### 아키텍처 메모

- **Main ↔ Renderer 계약**은 [src/shared/ipc-contract.ts](src/shared/ipc-contract.ts)에 단일 진실 공급원으로 정의되며, preload에서 `window.api`로 노출됩니다 (`contextIsolation: true`, `nodeIntegration: false`).
- **렌더러는 React 19 + Tailwind v4 + Zustand + react-three/fiber** 조합을 사용합니다.
- **개발 모드 별칭**: `electron.vite.config.ts`에서 `@rhythm-archive/bms-*`를 `vendor/<pkg>/src/index.ts`로 직접 별칭 처리하여, sibling 패키지를 다시 빌드하지 않고도 HMR이 동작합니다.
- **세션 영속화**는 `lib/sessionStorage.ts`에서 처리하며, 마지막 라우트와 파일 경로를 저장합니다.

## 빌드 & 배포

### 로컬 패키징 (Windows)

```bash
npm run build       # out/ 빌드
npm run package     # NSIS 설치 파일 + Portable 빌드 → dist/
```

`electron-builder` 설정은 `package.json`의 `build` 필드에 있습니다.

- `appId`: `net.dotoritos.bms-desktop`
- `productName`: `BMS Desktop`
- 타겟: `nsis` (인스톨러), `portable` (단일 실행 파일)
- 파일 연관: `.bms` / `.bme` / `.bml` / `.pms` / `.bmson`
- 아이콘: `build/icon.ico` (`scripts/generate-app-icon.py`로 다시 생성)
- 인스톨러: 설치 경로 선택 가능, 바탕화면 / 시작 메뉴 바로가기 `BMS Desktop` 생성

### GitHub Releases 자동 배포

릴리즈는 [release-please](https://github.com/googleapis/release-please) 기반으로 완전 자동화되어 있습니다. 개발자는 수동으로 버전을 올리거나 태그를 푸시할 필요가 없습니다.

릴리스 흐름:

1. PR이 default 브랜치에 머지되면 [release-please.yml](.github/workflows/release-please.yml)이 실행되어, [Conventional Commits](https://www.conventionalcommits.org/) 형식의 커밋(`feat:`, `fix:`, `perf:` 등)을 분석합니다.
2. release-please가 **Release PR**을 자동 생성/업데이트합니다. 여기에는 `package.json` 버전 bump와 `CHANGELOG.md` 갱신이 포함됩니다.
3. Release PR을 머지하면 release-please가 GitHub Release와 `v*` 태그를 자동 생성합니다.
4. 태그 생성으로 [release.yml](.github/workflows/release.yml)이 트리거되어 다음을 수행합니다.
   - `bms-electron-app` 체크아웃 (submodule 재귀 포함)
   - `npm ci`로 워크스페이스 전체 의존성 설치
   - `npm run build --workspace=...`로 sibling 패키지 빌드
   - `bms-electron-app` 빌드 + `electron-builder --win --publish always`
   - NSIS / Portable 인스톨러를 GitHub Releases에 첨부 + 워크플로 아티팩트로도 업로드

코드 서명은 선택 사항입니다. `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` secret이 있으면 electron-builder가 서명하고, 비어 있으면 서명 없이 빌드합니다.

커밋 메시지 규칙:

| Prefix | 의미 | 버전 영향 |
|--------|------|-----------|
| `feat:` | 새 기능 | minor bump |
| `fix:` | 버그 수정 | patch bump |
| `perf:` | 성능 개선 | patch bump |
| `feat!:` / `BREAKING CHANGE:` | 호환성 깨는 변경 | major bump (1.0.0 이후) |
| `chore:` / `docs:` / `test:` / `ci:` / `build:` / `refactor:` | CHANGELOG 비공개 | bump 없음 |

`SIBLING_REPO_TOKEN` secret은 release-please가 Release PR과 태그를 생성할 때, 그리고 `release.yml`이 sibling 저장소(submodule)를 체크아웃할 때 사용됩니다. 부재 시 `GITHUB_TOKEN`로 폴백합니다.

> 긴급 hotfix 등 수동으로 릴리즈를 강제할 경우, `release.yml`을 `workflow_dispatch`로 직접 실행해 기존 태그를 재배포할 수 있습니다.

## 테스트 전략

- **Unit / Component**: Vitest + Testing Library + jsdom
- **E2E**: Playwright (`tests/` 하위)
- **Mutation**: Stryker (`stryker.config.mjs`)
- **호환성**: `tests/compatibility/`에서 다른 BMS 플레이어와 동작을 비교합니다.
- **회귀 테스트**: `tests/unit/adversarial/`는 이미 고친 버그가 다시 생기지 않는지 확인합니다.
- **저장 왕복**: `tests/utils/saveRoundTrip.ts` 하네스로 열기 → 저장 → 다시 열기 결과가 같은지, 두 번째 저장이 바이트 단위로 같은지 검사합니다 (`tests/integration/save-fidelity/harness.test.ts`).
- **sibling 패키지 테스트**: `vendor/bms-editor` 등은 각 폴더에서 `npm test`(`vitest run`)로 따로 실행합니다. Windows에서 현재 경로의 드라이브 문자가 소문자(`c:\...`)이면 `vendor/bms-editor`의 Vitest가 모든 파일에서 `Cannot read properties of undefined (reading 'config')`로 실패하므로, 드라이브 문자가 대문자 `C:`로 잡히는 경로에서 실행하세요 (Git Bash라면 `cd /c/SourceCode/...`로 이동한 뒤 실행).

자세한 전략은 [docs/QA_TEST_STRATEGY.md](docs/QA_TEST_STRATEGY.md)를 참고하세요.

## 라이선스

[MIT License](LICENSE). Copyright (c) 2026 dotoritos-kim

`vendor/` 하위 sibling 패키지(`bms-core`, `bms-player`, `bms-editor`)도 모두 MIT 라이선스이며, 각 저장소의 `LICENSE` 파일에 동일한 저작권 표기가 포함되어 있습니다.

## 관련 문서

- [CHANGELOG.md](CHANGELOG.md): 릴리스별 변경 사항
- [CONTRIBUTING.md](CONTRIBUTING.md): 기여 가이드
- [docs/BMS_SPEC_COMPLIANCE.md](docs/BMS_SPEC_COMPLIANCE.md): BMS 명령별 지원 현황
- [REFACTOR-PLAN.md](REFACTOR-PLAN.md): 2026-05 리팩터링 분석·계획 기록
- [docs/QA_TEST_STRATEGY.md](docs/QA_TEST_STRATEGY.md)
- [docs/QA_CHANGELOG.md](docs/QA_CHANGELOG.md)
