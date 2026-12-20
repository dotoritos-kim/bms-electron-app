# QA 테스트 작업 변경 기록

> 작성일: 2026-04-05
> 작업 범위: QA_TEST_STRATEGY.md 문서 기반 테스트 인프라 구축 및 버그 수정

---

## 1. 작업 요약

QA_TEST_STRATEGY.md 설계 문서를 기반으로 테스트 인프라를 구축하고, 실행 과정에서
발견된 모든 버그와 설정 오류를 수정하여 **531개 테스트(Vitest 506 + E2E 25)가
100% 통과**하는 상태로 완성했다.

### 최종 수치

| 항목 | 수치 |
|------|------|
| Vitest 테스트 파일 | 15개 |
| Vitest 테스트 케이스 | 506개 (all passed) |
| E2E 시나리오 | 25개 (all passed) |
| 커버리지 (Statements) | 95.7% |
| 커버리지 (Lines) | 96.8% |
| 커버리지 (Functions) | 97.2% |
| 발견/수정된 앱 버그 | 2건 |
| 수정된 테스트 인프라 문제 | 4건 |

---

## 2. 발견 및 수정된 앱 버그 (2건)

### BUG-001: `audio.ts`, `entries` 미정의 참조 (이전 세션에서 수정)

- **파일**: `src/main/ipc/audio.ts:28`
- **심각도**: Critical
- **증상**: `readdir` 실패 시 `entries` 변수가 정의 전 참조 → 앱 크래시
- **원인**: `const entries = Object.entries(keysoundMap)`가 line 38에 선언되었으나,
  line 28의 catch 블록에서 먼저 사용
- **수정**: `entries` 선언을 `readdir` 호출 전(line 24)으로 이동
- **회귀 테스트**: `tests/unit/ipc/audio.test.ts`, "directory not found" 케이스

### BUG-002: `Editor.tsx`, Temporal Dead Zone 에러

- **파일**: `src/renderer/routes/Editor.tsx`
- **심각도**: Critical (에디터 진입 불가)
- **증상**: 에디터 화면 진입 시 `Cannot access 'handleSaveWithCleanup' before initialization` 크래시.
  이후 `handlePlayTest`, `handlePlaybackToggle`도 동일 TDZ 에러 발생.
- **원인**: `useEffect` 키보드 핸들러(line ~635) 내에서 3개 콜백을 참조하나,
  이들이 모두 `const`/`useCallback`으로 해당 `useEffect` **이후**에 선언되어 있었음.
  - `handleSaveWithCleanup` → line 945
  - `handlePlaybackToggle` → line 844
  - `handlePlayTest` → line 969
- **수정**:
  1. `handleSaveWithCleanup` 정의를 키보드 핸들러 이전(line 627)으로 이동
  2. 나머지 2개 콜백은 `useRef` 패턴으로 전환:
     - `handlePlayTestRef`, `handlePlaybackToggleRef` ref 생성
     - 키보드 핸들러에서 `ref.current?.()` 호출
     - 각 콜백 정의 직후 ref 갱신
  3. `useEffect` 의존성 배열에서 3개 콜백 제거 (ref 사용으로 불필요)
- **회귀 테스트**: E2E `tests/e2e/editor.spec.ts`, "editor renders without crash"
- **변경된 코드** (diff 요약):
  ```
  src/renderer/routes/Editor.tsx | 31 insertions, 12 deletions
  ```

---

## 3. 수정된 테스트 인프라 문제 (4건)

### INFRA-001: Vitest `globals: true`와 `import from 'vitest'` 충돌

- **영향 파일** (10개):
  - `tests/unit/ipc/audio.test.ts`
  - `tests/unit/ipc/file.test.ts`
  - `tests/unit/lib/keyBindings.test.ts`
  - `tests/unit/lib/keysoundPlayerAdapter.test.ts`
  - `tests/unit/lib/LocalAudioWorker.test.ts`
  - `tests/unit/lib/midiInput.test.ts`
  - `tests/compatibility/format-compliance.test.ts`
  - `tests/compatibility/writer-snapshots.test.ts`
  - `tests/integration/chart-roundtrip.test.ts`
  - `tests/integration/editor-workflow.test.ts`
- **증상**: 두 가지 에러가 혼재
  - `Error: Vitest failed to find the runner`: `// @vitest-environment node` + 명시적 import 조합
  - `TypeError: Cannot read properties of undefined (reading 'config')`: jsdom 환경에서 명시적 import
- **원인**: `vitest.config.ts`에 `globals: true`가 설정되어 `describe`, `it`, `expect`,
  `vi`, `beforeEach` 등이 전역 사용 가능한데, 테스트 파일에서 `import { ... } from 'vitest'`를
  명시적으로 호출하면 Vitest 러너 초기화 타이밍과 충돌
- **수정**: 10개 파일에서 `import { ... } from 'vitest'` 구문 일괄 제거
- **교훈**: `globals: true` 설정 시 vitest에서 직접 import하면 안 됨

### INFRA-002: WAV 헤더 오프셋 테스트 오류

- **파일**: `tests/unit/ipc/file.test.ts:282`
- **증상**: `file:saveWavSlice` 테스트에서 `blockAlign` 값 검증 실패
  - `expect(buffer.readUInt16LE(30)).toBe(4)` → 실제 값 2
- **원인**: 테스트가 WAV 표준과 다른 비표준 오프셋을 사용. 소스 코드는 정확했음:
  - offset 32: `blockAlign` (channels * 2)
  - offset 34: `bitsPerSample` (16)
- **수정**: 테스트 오프셋을 소스 코드와 일치하도록 수정 (30→32, 32→34)

### INFRA-003: E2E Playwright `ELECTRON_RUN_AS_NODE` 환경변수 간섭

- **파일**: `tests/e2e/electron-app.ts`
- **증상**: 모든 E2E 테스트에서 `Error: Process failed to launch!`
- **원인**: Claude Code (VSCode 확장) 실행 환경에서 `ELECTRON_RUN_AS_NODE=1`이 설정됨.
  Playwright의 `_electron.launch()`가 `process.env`를 그대로 전달하면
  Electron이 Node.js 모드로 실행되어 `electron.app`이 undefined가 됨.
- **수정**: fixture에서 `ELECTRON_RUN_AS_NODE`를 제거한 환경변수 전달:
  ```ts
  const { ELECTRON_RUN_AS_NODE, ...cleanEnv } = process.env;
  ```

### INFRA-004: 루트 레벨 중복 테스트 파일

- **삭제된 파일** (5개):
  - `tests/autoChart.test.ts`
  - `tests/editorStore.test.ts`
  - `tests/ipc-audio.test.ts` (jsdom 환경에서 node 모듈 import 시도로 실패)
  - `tests/pathUtils.test.ts`
  - `tests/wavWriter.test.ts`
- **원인**: 테스트를 `tests/unit/` 하위 디렉토리로 정리하면서 루트 레벨 원본이 남아있었음
- **영향**: `npm test` (디렉토리 미지정) 실행 시 `ipc-audio.test.ts`가 실패

---

## 4. 커버리지 개선 작업

### 4.1 midiInput.ts: 49.2% → 100%

- **추가된 테스트**: 15개 (총 15 → 30)
- **새로 커버된 함수**:
  - `requestMidiAccess()`: 성공, 캐시, 거부 3개 케이스
  - `getMidiInputDevices()`: 미접속, 정상, 미명명 디바이스
  - `connectMidiInput()`: 미접속, 미존재 디바이스, 정상 연결
  - MIDI 메시지 처리: Note On, Note Off(velocity 0), CC, 짧은 메시지
  - `disconnectMidiInput()` / `isConnected()`: 연결 해제, 디바이스 교체
- **기법**: `vi.resetModules()` + dynamic import로 모듈 레벨 상태 격리,
  `navigator.requestMIDIAccess` 런타임 모킹

### 4.2 file.ts (IPC): 59.5% → 96.8%

- **추가된 테스트**: 16개 (총 30 → 46)
- **새로 커버된 핸들러**:
  - `file:readBms`: 버퍼 반환
  - `file:saveAs`: 취소, 성공, rename 실패 폴백, null 윈도우
  - `file:importKeysounds`: 취소, 복사 성공, 동일 경로 스킵, null 윈도우
  - `dialog:openAudioFile`: 취소, 성공, null 윈도우
  - `file:saveWavSlices`: 다중 슬라이스, RIFF/WAVE 헤더, 빈 배열, float→int16 변환

---

## 5. 변경된 파일 전체 목록

### 소스 코드 (앱 버그 수정)

| 파일 | 변경 | 설명 |
|------|------|------|
| `src/main/ipc/audio.ts` | Modified | BUG-001: entries 선언 위치 이동 |
| `src/renderer/routes/Editor.tsx` | Modified | BUG-002: TDZ 에러: ref 패턴 전환 |

### 테스트 파일 (신규 생성)

| 파일 | 테스트 수 | 설명 |
|------|----------|------|
| `tests/unit/stores/editorStore.test.ts` | 176 | Zustand 스토어 전체 액션 |
| `tests/unit/lib/autoChart.test.ts` | 22 | AI 채보 생성 알고리즘 |
| `tests/unit/lib/keyBindings.test.ts` | 53 | 단축키 바인딩/직렬화 |
| `tests/unit/lib/keysoundPlayerAdapter.test.ts` | 8 | 오디오 어댑터 |
| `tests/unit/lib/LocalAudioWorker.test.ts` | 10 | IPC 기반 Worker shim |
| `tests/unit/lib/midiInput.test.ts` | 30 | MIDI 입력/매핑/저장 |
| `tests/unit/lib/pathUtils.test.ts` | 24 | 경로 유틸리티 |
| `tests/unit/lib/patternTemplates.test.ts` | 24 | 패턴 템플릿 CRUD |
| `tests/unit/ipc/file.test.ts` | 46 | 파일 IPC 핸들러 |
| `tests/unit/ipc/audio.test.ts` | 10 | 오디오 IPC 핸들러 |
| `tests/unit/electron-specific.test.ts` | 23 | Electron 렌더러 특수 동작 |
| `tests/integration/chart-roundtrip.test.ts` | 15 | BMS 파싱→수정→출력 주기 |
| `tests/integration/editor-workflow.test.ts` | 20 | 크로스 모듈 워크플로우 |
| `tests/compatibility/format-compliance.test.ts` | 30 | BMS 사양 준수 |
| `tests/compatibility/writer-snapshots.test.ts` | 15 | BMSWriter 출력 스냅샷 |
| `tests/e2e/electron-app.ts` | - | Playwright 공유 fixture |
| `tests/e2e/home.spec.ts` | 5 | 홈 화면 시나리오 |
| `tests/e2e/editor.spec.ts` | 10 | 에디터 시나리오 |
| `tests/e2e/player.spec.ts` | 4 | 플레이어 시나리오 |
| `tests/e2e/navigation.spec.ts` | 6 | 네비게이션 시나리오 |

### 테스트 파일 (수정)

| 파일 | 변경 | 설명 |
|------|------|------|
| `tests/unit/ipc/audio.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/unit/ipc/file.test.ts` | import 제거 + WAV 오프셋 수정 + 16개 테스트 추가 | INFRA-001, INFRA-002, 커버리지 개선 |
| `tests/unit/lib/keyBindings.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/unit/lib/keysoundPlayerAdapter.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/unit/lib/LocalAudioWorker.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/unit/lib/midiInput.test.ts` | import 제거 + 15개 테스트 추가 | INFRA-001, 커버리지 개선 |
| `tests/compatibility/format-compliance.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/compatibility/writer-snapshots.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/integration/chart-roundtrip.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/integration/editor-workflow.test.ts` | `import from 'vitest'` 제거 | INFRA-001 |
| `tests/e2e/electron-app.ts` | `ELECTRON_RUN_AS_NODE` 환경변수 제거 | INFRA-003 |

### 테스트 파일 (삭제)

| 파일 | 사유 |
|------|------|
| `tests/autoChart.test.ts` | `tests/unit/lib/autoChart.test.ts`와 중복 |
| `tests/editorStore.test.ts` | `tests/unit/stores/editorStore.test.ts`와 중복 |
| `tests/ipc-audio.test.ts` | `tests/unit/ipc/audio.test.ts`와 중복 + jsdom 환경 오류 |
| `tests/pathUtils.test.ts` | `tests/unit/lib/pathUtils.test.ts`와 중복 |
| `tests/wavWriter.test.ts` | `tests/unit/ipc/file.test.ts`에 통합 |

### 설정/CI 파일 (신규 생성)

| 파일 | 설명 |
|------|------|
| `vitest.config.ts` | 단위/통합/호환성 테스트 설정 |
| `playwright.config.ts` | E2E 테스트 설정 |
| `stryker.config.mjs` | 뮤테이션 테스트 설정 |
| `.github/workflows/test.yml` | PR/Push 자동 테스트 + E2E |
| `.github/workflows/nightly.yml` | 야간 뮤테이션 + 호환성 테스트 |

### 문서

| 파일 | 설명 |
|------|------|
| `docs/QA_TEST_STRATEGY.md` | 커버리지 수치/테스트 수/버그 정보 업데이트 |
| `docs/QA_CHANGELOG.md` | 본 문서 (작업 변경 기록) |

---

## 6. 검증 방법

```bash
# 전체 Vitest 실행 (506 tests)
npm test

# 커버리지 리포트
npm run test:coverage

# E2E 테스트 (빌드 후 실행, 25 scenarios)
npm run build && npm run test:e2e

# 전체 실행
npm run test:all
```

---

## 7. GUI 테스트 자동화 확장 (2026-04-05)

> 에디터 5K~48K 전 키 모드 GUI 검증 및 모든 인터랙티브 컴포넌트 테스트 자동화

### 7.1 작업 요약

| 항목 | 이전 | 이후 |
|------|------|------|
| Vitest 테스트 파일 | 15개 | 22개 (+7) |
| Vitest 테스트 케이스 | 506개 | 833개 (+327) |
| E2E spec 파일 | 5개 | 9개 (+4) |
| E2E 시나리오 | 32개 | ~130개 (+~98) |
| BMS 테스트 픽스처 | 1개 (7K) | 13개 (4K~48K + stress) |
| RTL 컴포넌트 테스트 | 0개 | 68개 |
| 키 모드 커버리지 | 1개 (7K 묵시적) | 12개 (전 모드) |

### 7.2 Phase별 작업 내역

#### Phase 0: 테스트 인프라 구축

| 파일 | 설명 |
|------|------|
| `tests/setup.ts` | RTL jest-dom 설정 (`@testing-library/jest-dom` import) |
| `tests/utils/renderWithStore.tsx` | Zustand 스토어 + React 렌더 래퍼 |
| `scripts/generate-test-fixtures.ts` | 12개 키 모드별 BMS 픽스처 자동 생성 스크립트 |
| `vitest.config.ts` | `setupFiles` 추가, `process.env.NODE_ENV` define 추가 |
| `src/renderer/routes/Editor.tsx` | 14개 `data-testid` 어트리뷰트 추가 |

**생성된 픽스처** (`tests/e2e/fixtures/`):
- `test-4k.bms` ~ `test-48k.bms` (11개 모드)
- `test-stress.bms` (7K, 50마디, 2000+ 노트)

**추가된 `data-testid`**:
`back-btn`, `toggle-left-panel`, `toggle-right-panel`, `diff-btn`, `bpm-btn`, `play-test-btn`, `ai-btn`, `slicer-btn`, `midi-btn`, `keybindings-btn`, `save-btn`, `left-panel`, `right-panel`, `playback-controls`, `status-bar`

#### Phase 1: 레인 설정 단위 테스트 (기존 완료)

- **파일**: `tests/unit/laneConfig.test.ts` (107 테스트)
- 이전 QA 세션에서 12개 전 모드 레인 설정 검증 완료
- 레인 개수, ID, 스크래치/FZ, 폭, 색상, x좌표 단조 증가 등 전수 검증

#### Phase 2: 트랜스폼 정합성: 키 모드 교차 검증 (신규)

- **파일**: `tests/unit/stores/editorStore-transforms.test.ts` (115 테스트)
- **Tier A 4개 대표 모드**: 7K (IIDX SP), 9K (PMS), 14K (IIDX DP), 24K (KB DP)
- **검증 항목**:
  - Mirror: 첫번째↔마지막 레인, SC↔SC2, FZ↔FZ2, 이중 미러 = 항등, 9K 중앙 레인 불변
  - Random: 컬럼 유효성, 중복 없음, 미선택 노트 보존
  - Flip: 비트 역전, LN beat<endBeat 보장, 이중 플립 = 항등
  - Quantize: 그리드 스냅, 정렬된 노트 불변
  - Undo: 모든 트랜스폼 후 복원 정합성
- **14K 특수 테스트**: SC→SC2, FZ→FZ2, 컬럼1→14, 컬럼7→8, 전체 레인 미러
- **24K 특수 테스트**: 1→24, 12→13, 24→1
- **9K 특수 테스트**: 중앙 레인(5) 미러 불변, 1→9

#### Phase 3: RTL 컴포넌트 테스트: 다이얼로그 (신규)

| 파일 | 테스트 수 | 주요 검증 항목 |
|------|----------|--------------|
| `tests/unit/components/KeyBindingsDialog.test.tsx` | 20 | 편집 모드, 충돌 감지, 저장/리셋/취소, ARIA |
| `tests/unit/components/AutoChartDialog.test.tsx` | 16 | 생성/제안 탭, 슬라이더, Apply/Cancel |
| `tests/unit/components/MidiMappingDialog.test.tsx` | 15 | 장치, 프리셋, 녹음 모드, Learn |
| `tests/unit/components/PatternLibraryPanel.test.tsx` | 17 | 카테고리, 검색, 적용, 사용자 패턴 삭제 |

**RTL 환경 설정 이슈**: React 19의 프로덕션 빌드는 `React.act`를 export하지 않아 RTL v16이 실패함. `vitest.config.ts`에 `define: { 'process.env.NODE_ENV': '"development"' }` 추가로 해결.

#### Phase 4: 에디터 패널 & 상태 테스트 (신규)

- **파일**: `tests/unit/components/EditorPanels.test.ts` (34 테스트)
- **검증 항목**:
  - `estimateDifficulty`: 빈 노트→0, 1-12 범위, NPS/BPM/LN 기여도, 12 클램핑
  - `computeChartStats`: 타입별 카운트, NPS 계산, 마디 수, 재생 시간
  - `formatTime`: m:ss 포맷, 소수 절삭
  - 스토어 UI 상태: 패널 토글, Toast, BackConfirm, InputDialog, AudioPhase, 볼륨, A-B 루프

#### Phase 5: Playwright E2E: 키 모드별 렌더링 (업데이트)

- **파일**: `tests/e2e/editor-keymodes.spec.ts` (~48 시나리오)
- 12개 전 모드 로딩 + 크래시 미발생 + 제목 표시 + 스크린샷
- 모드별 툴바/패널 표시, 도구 전환
- DP 모드 (10K, 14K): 양측 노트 로딩 검증
- 키보드 모드 (8K, 9K, 12K, 18K): 스크래치 없는 렌더링
- 확장 모드 (24K, 48K): 좁은 레인 렌더링, 기본 조작 응답

#### Phase 6: Playwright E2E: 다이얼로그 심층 인터랙션 (업데이트)

- **파일**: `tests/e2e/editor-dialogs.spec.ts` (~30 시나리오)
- **추가된 테스트**:
  - BPM 탭: 탭 등록→BPM 표시, 리셋으로 초기화
  - 키 바인딩: 리바인딩 편집 모드, 기본값 복원
  - 차트 Diff: 변경 후 비교 오버레이 표시/닫기
- **기존**: 노트 검색, AI 차트, 키 바인딩, MIDI, 슬라이서, 마디 삽입/삭제, Back 확인, BPM 입력

#### Phase 7: 성능 & 스트레스 테스트 (신규)

- **파일**: `tests/e2e/editor-performance.spec.ts` (5 시나리오)
- 스트레스 차트 (2000+ 노트) 10초 이내 로딩
- 도구 빠른 전환 20사이클 (V→A→D→M→K→B→T)
- 대량 Undo/Redo 10회 정합성
- 48K 모드 기본 조작 (선택, 퀀타이즈, 언두)
- 다이얼로그 연속 개폐 사이클

#### Phase 8: 접근성 테스트 (신규)

- **파일**: `tests/e2e/editor-accessibility.spec.ts` (~15 시나리오)
- 도구 단축키 (V/A/D/M/K/B/T) 전부 기능 동작
- Ctrl+Z/Y, Ctrl+C/X/V, A-B 루프 ([ ] \), P 패턴 패널
- Escape 키: 노트 검색, 키 바인딩, BPM 탭 다이얼로그 닫기
- 아이콘 버튼 `title` 어트리뷰트 존재 검증
- 좌측/우측 패널 토글 동작

### 7.3 신규 파일 전체 목록

| 파일 | 유형 | 테스트 수 |
|------|------|----------|
| `tests/setup.ts` | 설정 | - |
| `tests/utils/renderWithStore.tsx` | 헬퍼 | - |
| `scripts/generate-test-fixtures.ts` | 스크립트 | - |
| `tests/unit/stores/editorStore-transforms.test.ts` | 단위 | 115 |
| `tests/unit/components/KeyBindingsDialog.test.tsx` | RTL | 20 |
| `tests/unit/components/AutoChartDialog.test.tsx` | RTL | 16 |
| `tests/unit/components/MidiMappingDialog.test.tsx` | RTL | 15 |
| `tests/unit/components/PatternLibraryPanel.test.tsx` | RTL | 17 |
| `tests/unit/components/EditorPanels.test.ts` | 단위 | 34 |
| `tests/e2e/editor-keymodes.spec.ts` | E2E | ~48 |
| `tests/e2e/editor-dialogs.spec.ts` | E2E | ~30 |
| `tests/e2e/editor-performance.spec.ts` | E2E | 5 |
| `tests/e2e/editor-accessibility.spec.ts` | E2E | ~15 |
| `tests/e2e/fixtures/test-{4k..48k}.bms` | 픽스처 | - |
| `tests/e2e/fixtures/test-stress.bms` | 픽스처 | - |

### 7.4 수정된 기존 파일

| 파일 | 변경 내용 |
|------|----------|
| `vitest.config.ts` | `setupFiles`, `define` 추가 |
| `src/renderer/routes/Editor.tsx` | 14개 `data-testid` 어트리뷰트 추가 |
| `tests/e2e/editor-keymodes.spec.ts` | 픽스처 경로 수정 (`test-chart-XK` → `test-xk`), 타이틀/BPM 기대값 수정 |
| `tests/e2e/editor-dialogs.spec.ts` | BPM 탭, 키 바인딩, Diff 심층 테스트 추가 |

### 7.5 검증 방법

```bash
# 전체 Vitest 실행 (833 tests)
npm test

# 컴포넌트 테스트만
npx vitest run tests/unit/components/

# 트랜스폼 테스트만
npx vitest run tests/unit/stores/editorStore-transforms.test.ts

# E2E 전체 (빌드 필요)
npx electron-vite build && npx playwright test

# 키 모드 E2E만
npx playwright test tests/e2e/editor-keymodes.spec.ts
```

---

## 8. 향후 주의사항

1. **RTL 테스트 시 NODE_ENV**: `vitest.config.ts`의 `define: { 'process.env.NODE_ENV': '"development"' }`를
   제거하면 React 19 프로덕션 빌드가 로드되어 `React.act is not a function` 에러 발생.
   RTL v16 컴포넌트 테스트에 필수.

2. **BMS 픽스처 갱신**: 채널 매핑이 변경되면 `scripts/generate-test-fixtures.ts`를 수정 후
   `npx tsx scripts/generate-test-fixtures.ts`로 재생성해야 함.

3. **data-testid 유지**: E2E 테스트가 `[data-testid="..."]` 셀렉터에 의존하므로,
   Editor.tsx의 data-testid 어트리뷰트를 임의 제거하면 E2E 실패.

4. **Vitest 전역 사용 권장**: `vitest.config.ts`에 `globals: true`가 설정되어 있으므로
   테스트 파일에서 `import { describe, it, ... } from 'vitest'` 없이 전역을 쓰는 것을 기본으로 함.
   2026-04 당시에는 충돌이 났지만 v0.7.0 기준 명시 import 파일 14개도 통과한다(9.4 참고).
   전역 함수(`describe`, `it`, `expect`, `vi`, `beforeEach` 등)를 직접 사용.

2. **E2E 환경변수**: Playwright Electron 테스트 시 `ELECTRON_RUN_AS_NODE` 환경변수가
   설정되어 있으면 Electron이 Node.js 모드로 실행됨. fixture에서 반드시 제거해야 함.

3. **Editor.tsx 콜백 순서**: 키보드 핸들러에서 참조하는 콜백을 추가/변경할 경우,
   해당 콜백이 `useEffect` 이전에 선언되어야 함. 이후에 선언해야 하는 경우 ref 패턴 사용.

---

## 9. v0.5.1 ~ v0.7.0 테스트 변경 (2026-10-21 ~ 2026-11-07)

### 9.1 현재 수치 (v0.7.0, 2026-11-07 `npx vitest run` 기준)

| 항목 | v0.5.0 | v0.7.0 |
|------|--------|--------|
| Vitest 테스트 파일 | 46개 | 56개 (1,422 tests, all passed) |
| Playwright E2E spec | 15개 | 16개 (`test()` 162개) |

### 9.2 신규 테스트 파일

| 파일 | 케이스 | 대상 (커밋) |
|------|--------|-------------|
| `tests/i18n/locale-store.test.ts` | 4 | 시작 로케일 결정 (활성 로케일만 OS 로케일 / `APP_TEST_LANG` 반영) (b6c8bde) |
| `tests/i18n/menu-dialog-titles.test.ts` | 2 | 메인 프로세스 BMS 파일 다이얼로그 제목, 메뉴 사전 없는 로케일은 영어 (b6c8bde) |
| `tests/unit/lib/keyModePersistence.test.ts` | 15 | 4K/6K/8K 키 모드 저장 후 다시 열기 유지 (90b867f) |
| `tests/unit/lib/yuipack.test.ts` | 16 | U_E Yuipack 4K/6K/8K를 Qwilight 방식(`#4K`/`#6K`/`#8K`, IIDX 채널)으로 저장/로드 (c9065a3) |
| `tests/unit/stores/editorStore-longNoteConvert.test.ts` | 11 | 놓인 단노트의 롱노트 변환 (f1cecbf) |
| `tests/unit/i18n/initBeforeLocale.test.tsx` | 1 | 로케일 로드 전 에디터 진입 시 크래시 (000b6c7) |
| `tests/unit/lib/bgmLanes.test.ts` | 9 | 파일의 `#xxx01` 줄 순서대로 BGM 레인 배치 (b5ce6be) |
| `tests/unit/components/KeysoundPanelMultiSelect.test.tsx` | 6 | 키음 패널 Ctrl/Shift+클릭 다중 선택 (b5ce6be) |
| `tests/unit/stores/editorOptionsStore.test.ts` | 4 | 에디터 옵션 저장/복원 (b5ce6be) |
| `tests/e2e/editor-bgm-lanes.spec.ts` | 8 | BGM 레인 배치, 다중 선택, 드래그 방향 옵션 E2E (b5ce6be) |
| `tests/unit/lib/autoKeysound.test.ts` | 10 | AI 채보 / 패턴 배치의 BGM 키음 인계 (50bb91b) |

### 9.3 픽스처 변경

- `tests/e2e/fixtures/test-4k.bms`, `test-6k.bms`, `test-8k.bms`: Qwilight 레인 배치(4K = 1,2,4,5 / 6K = 1,2,3,5,6,7 / 8K = 16 + 1~7)와 `#4K`/`#6K`/`#8K` 명령에 맞춰 `scripts/generate-test-fixtures.ts`로 재생성.
- `tests/e2e/fixtures/test-bgm-columns.bms` 신규: 악기별 `#xxx01` 줄을 가진 BGM 레인 E2E용 채보.
- `tests/e2e/editor-canvas.spec.ts`: 단노트를 롱노트로 변환 (f1cecbf), 롱노트 끝 드래그로 길이 조절과 노트 두께를 따르는 잡기 영역 (091b197) 시나리오 추가.

### 9.4 참고

- 8장 4번(`import from 'vitest'` 금지)과 달리 현재 14개 테스트 파일이 `vitest`에서 명시적으로 import하며(`vi`만 6개, `describe`/`it`/`expect` 등 8개) 모두 통과한다.

---

## 10. 에디터 판정선 고정, 키음 배치 검사, 회귀 테스트 (2026-12-20)

### 10.1 수정된 버그

#### 재생 중 판정선 떨림 + 화면 맨 아래에 붙음

- **파일**: `src/renderer/routes/Editor.tsx`, `src/renderer/lib/playbackClock.ts`(신규), `vendor/bms-editor/src/chart/editor/types.ts`, `noteRenderers.tsx`, `gridRenderers.tsx`, `NoteChartEditor.tsx`, `panels/Minimap.tsx`
- **증상**: 재생 중 판정선이 계속 떨리면서 지나가고, 화면 맨 아래에 붙어 있음 (사용자 제보)
- **원인**:
  - 재생 위치 ref가 오디오 워커의 UI 틱(약 50ms 간격, 워커의 `performance.now` 시계)에서만 갱신됨
  - 판정선과 노트 통과 이펙트를 월드 좌표 `beat * beatScale`에 그리고, 카메라는 매 프레임 `lerp(0.15)`로 뒤따라가서 톱니 모양으로 흔들림
  - 카메라 기준점이 현재 박자를 화면 아래 끝에 둠
- **수정**:
  - `PlaybackDisplayClock`: 프레임 시간 × 재생 속도로 나아가며 오디오 시계(`scheduler.currentSec()`)쪽으로 천천히 보정. 뒤로 가지 않고, 최대 50ms까지만 앞서며, 150ms 넘게 어긋나면(탐색, A-B 루프) 바로 맞춤. `beatAtSeconds`로 초를 박자로 변환
  - `Editor.tsx`: 재생 중 매 애니메이션 프레임마다 이 시계로 재생 위치 ref를 갱신하고 `onTick`도 같은 시계 사용. 정지 시 재생 위치 ref를 0으로 되돌리지 않음
  - bms-editor: `JUDGMENT_LINE_RATIO = 0.2`(판정선을 화면 아래에서 높이 20% 위에 고정), `viewBottomBeat()`, `maxScrollBeat()` 공개. 재생 중 카메라는 보간 없이 바로 배치(화면 절반 넘게 건너뛰는 탐색만 부드럽게 이동). 스크롤 한계, 미니맵, Ctrl+휠 확대 기준점, 차트 맞춤이 모두 같은 비율을 사용
  - 판정선과 노트 통과 이펙트는 화면에 고정, 맥동은 더 느리고 얕게
  - 정지 중에는 노트 뒤에 얇고 흐린 선만 그림 (E2E 확인 중 발광 띠가 0박 노트를 덮어 색을 물들이는 문제를 발견해 수정)
- **함께 고친 버그**: Ctrl+휠 확대 시 커서 기준점이 위아래로 뒤집혀 계산되던 문제
- **회귀 테스트**: `tests/unit/lib/playbackClock.test.ts`(6), `vendor/bms-editor/tests/judgmentLine.test.ts`(3), E2E `editor-snap` / `editor-bgm-lanes` / `editor-canvas` 29/29 통과

#### 패턴 삽입이 격자에서 벗어남

- **파일**: `src/renderer/routes/Editor.tsx` (`handleApplyPattern`)
- **증상**: 재생이나 탐색 뒤 커서가 격자선 사이에 남아 있으면 패턴 전체가 격자 밖에 놓임
- **수정**: 스냅이 켜져 있으면 `snapBeatToMeasureGrid`로 커서 아래 격자선에 맞춰 삽입 (붙여넣기와 같은 규칙)

### 10.2 신규 기능: 키음 배치 검사

- **파일**: `src/renderer/lib/keysoundCheck.ts`, `src/renderer/components/KeysoundCheckDialog.tsx`, 7개 언어 `app.json`의 `keysoundCheck`
- **진입**: 에디터 도구 메뉴의 "키음 배치 검사" (`data-testid="keysound-check-btn"`)
- **동작**: 원본 BMS(보통 모든 키음이 BGM에 있는 BLANK 파일)와 지금 차트가 저장될 텍스트(`BMSWriter` 출력)를 레인과 관계없이 비교
  - 위치가 어긋남 / 소리가 바뀜(같은 위치, 같은 번호(대소문자 무시)인데 `#WAV`가 다른 파일을 가리키거나 `#BASE 62` 대소문자가 섞임) / 빠짐 / 새로 생김
  - 1/192 격자를 벗어난 위치 경고 (BMSE에서 열면 밀림)
  - 원본이 `#BASE 62` 대소문자를 뭉갠 것으로 보이면 경고
  - 행을 누르면 해당 위치로 이동
- **테스트**: `tests/unit/lib/keysoundCheck.test.ts`(11), `tests/unit/components/KeysoundCheckDialog.test.tsx`(2)

### 10.3 신규 회귀 테스트

| 경로 | 내용 |
|------|------|
| `tests/unit/adversarial/` | 이미 고친 버그가 다시 생기지 않도록 지키는 23개 파일 (통과) |
| `tests/integration/save-fidelity/harness.test.ts` | 저장 후 다시 읽었을 때 내용이 보존되는지 확인하는 하네스 (3) |
| `tests/utils/saveRoundTrip.ts` | 위 하네스가 쓰는 저장 왕복 유틸 |

- 아직 고치지 않은 버그를 재현하는 adversarial 파일 27개(`audio-2`~`audio-17`, `main-ipc-7`/`9`~`16`/`20`/`21`)는 커밋하지 않았다. 지금은 실패하므로 CI의 `npm run test -- tests/unit tests/integration tests/compatibility`에 들어가면 CI가 깨진다.
- 커밋 대상 기준 `npx vitest run` 결과: 88개 파일, 1575/1575 통과 (2026-12-20).

### 10.4 확인된 미해결 버그 (소스에서 확인, 미수정)

| 위치 | 증상 |
|------|------|
| `src/main/ipc/file.ts` `collectBmsPaths` / `file:listBmsFolder` | 하위 폴더 하나를 읽지 못하면 폴더 목록 전체가 실패 |
| `src/main/ipc/file.ts` 새 차트 저장 다이얼로그 (`defaultPath: \`${opts.title \|\| 'untitled'}.bms\``) | 제목을 그대로 파일 이름으로 씀. "AC/DC"는 "DC.bms"가 되고 Windows에서 쓸 수 없는 문자도 걸러지지 않음 |
| `src/main/ipc/audio.ts` `inRoot` (`p.startsWith(root + sep)`) | 드라이브 루트(`E:\`)에 있는 차트는 하위 폴더 키음을 찾지 못하고 슬라이서 저장도 실패 |
| `src/renderer/routes/Editor.tsx` `setVolume(volume > 0 ? 0 : 0.8)` | 음소거를 풀면 이전 볼륨이 아니라 80%로 돌아감 |
| `src/renderer/routes/Editor.tsx` Ctrl+G 그룹 생성 | `prompt()`를 쓰는데 Electron은 지원하지 않음 |
| 키음 파일 이름 매칭 | NFC/NFD 정규화가 없어 macOS에서 압축한 한글/일본어 키음 이름이 "Not found" |
| `src/main/menu.ts` 편집 메뉴 | 실행 취소/다시 실행/잘라내기/복사/붙여넣기/모두 선택이 Electron `role`이라 차트 에디터에 전달되지 않음 |
| `src/renderer/routes/Editor.tsx` A-B 루프 표시 | `Math.floor(beat / 4)`로 마디 번호를 계산해 박자표가 바뀐 차트에서 틀린 마디가 표시됨 |

### 10.5 참고

- `vendor/bms-editor`의 vitest는 프로세스 cwd의 드라이브 문자가 소문자(`c:\...`)이면 모든 파일이 `Cannot read properties of undefined (reading 'config')`로 실패한다. `C:\` 경로에서 실행해야 한다 (Git Bash라면 `cd /c/SourceCode/...`).
