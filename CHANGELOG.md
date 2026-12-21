# Changelog

All notable changes to this project will be documented in this file.

This file is automatically maintained by [release-please](https://github.com/googleapis/release-please) based on [Conventional Commits](https://www.conventionalcommits.org/).

## [1.0.1](https://github.com/dotoritos-kim/bms-electron-app/compare/v1.0.0...v1.0.1) (2026-12-21)


### Bug Fixes

* **auto-chart:** detect onsets at the very start and end of the audio; snap E2E on any window size ([#52](https://github.com/dotoritos-kim/bms-electron-app/issues/52)) ([9087e84](https://github.com/dotoritos-kim/bms-electron-app/commit/9087e84aa5eb14affc3737f1d45d48541830f8e3))
* **ci:** stop the snap drag E2E flake and the nightly mutation failure ([#50](https://github.com/dotoritos-kim/bms-electron-app/issues/50)) ([fac20d2](https://github.com/dotoritos-kim/bms-electron-app/commit/fac20d2c13ef9027d100cffc5fa52b0881d65086))

## [1.0.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.9.1...v1.0.0) (2026-12-20)


### Bug Fixes

* **editor:** steady judgment line, keysound placement check ([#47](https://github.com/dotoritos-kim/bms-electron-app/issues/47)) ([234dfc4](https://github.com/dotoritos-kim/bms-electron-app/commit/234dfc4e45bdf6b0431a157e778a775f3e731d57))

## [0.9.1](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.9.0...v0.9.1) (2026-12-07)


### Bug Fixes

* **editor:** snap every editing gesture to the drawn grid ([#44](https://github.com/dotoritos-kim/bms-electron-app/issues/44)) ([999a547](https://github.com/dotoritos-kim/bms-electron-app/commit/999a5476539ac662e4dc13673148af9cd7ef5d6a))

## [0.9.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.8.3...v0.9.0) (2026-12-03)


### Features

* **editor:** make the keysound slicer and pattern library easier to use ([#42](https://github.com/dotoritos-kim/bms-electron-app/issues/42)) ([f95322c](https://github.com/dotoritos-kim/bms-electron-app/commit/f95322c99c2f50a7aa994b2fcf756072fa9f212b))

## [0.8.3](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.8.2...v0.8.3) (2026-11-24)


### Bug Fixes

* **editor:** save integrity and visible grid snap ([#41](https://github.com/dotoritos-kim/bms-electron-app/issues/41)) ([c440935](https://github.com/dotoritos-kim/bms-electron-app/commit/c440935aade6e430cee3333c70cf6de5d884442c))
* **editor:** stop saves from tampering with charts or losing input ([#39](https://github.com/dotoritos-kim/bms-electron-app/issues/39)) ([3a0fa04](https://github.com/dotoritos-kim/bms-electron-app/commit/3a0fa04fd22fdca3f9dd0cd63eab3def6bada4d8))

## [0.8.2](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.8.1...v0.8.2) (2026-11-12)


### Bug Fixes

* **editor:** keep notes on their grid through edits and saves ([de8646a](https://github.com/dotoritos-kim/bms-electron-app/commit/de8646aa9d098092b916f978d29d69b60939c977))

## [0.8.1](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.8.0...v0.8.1) (2026-11-12)


### Bug Fixes

* **editor:** autosave recovery no longer writes the chart; BGM lanes open as in the file ([2971ac9](https://github.com/dotoritos-kim/bms-electron-app/commit/2971ac99db119d6382dc49700395a519d6854c48))

## [0.8.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.7.0...v0.8.0) (2026-11-11)


### Features

* **editor:** saving keeps the BGM columns (bms-core aa2bb61) ([9863e39](https://github.com/dotoritos-kim/bms-electron-app/commit/9863e39e660c82efdcab894fca06fdacfad03bf8))
* **player:** game key settings on the ready screen ([2318546](https://github.com/dotoritos-kim/bms-electron-app/commit/2318546da9898159132c79561a60a9645b5b63f4))


### Bug Fixes

* **editor:** moved or pasted BGM notes never share a lane ([7890cd5](https://github.com/dotoritos-kim/bms-electron-app/commit/7890cd5e9cff216d6e23a00715ac77cae29595bf))
* **editor:** scrolling, the minimap and note jumps move the playback position ([456612e](https://github.com/dotoritos-kim/bms-electron-app/commit/456612e9ab8466cdd4e3175bb2f7679755c14182))
* **player:** notes stay on the music over a long song; autoplay switches mid-song ([4025ac6](https://github.com/dotoritos-kim/bms-electron-app/commit/4025ac671757143576a32c13b17a2681fd88ae2b))
* **player:** pause keeps the BGM, every key mode is playable, lanes fill the window ([c86eb33](https://github.com/dotoritos-kim/bms-electron-app/commit/c86eb335a2c71e314d1f14b7fb03a70b1d8d00dc))

## [0.7.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.6.0...v0.7.0) (2026-11-07)


### Features

* **editor:** AI chart and pattern placement take over the BGM keysounds ([50bb91b](https://github.com/dotoritos-kim/bms-electron-app/commit/50bb91bf44399636a6e26a6c33388f82916d22f6))

## [0.6.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.8...v0.6.0) (2026-11-05)


### Features

* **editor:** BGM lanes as written in the file, multi-keysound selection, editor options ([b5ce6be](https://github.com/dotoritos-kim/bms-electron-app/commit/b5ce6bef93f405def5d7ba0825d9984047a31ded))


### Bug Fixes

* **renderer:** editor no longer crashes when opened before the locale loads ([000b6c7](https://github.com/dotoritos-kim/bms-electron-app/commit/000b6c73b7968e0fbe6718a2c2297862435c27ff))
* **editor:** tidy the BGM lane / multi-select / editor option texts (ko, en, ja) ([6b6d122](https://github.com/dotoritos-kim/bms-electron-app/commit/6b6d122460db2ab620c779b9c112adccaa40de16))


### Performance Improvements

* **io:** read the sidecar and chart folder once; skip unchanged autosaves ([a877497](https://github.com/dotoritos-kim/bms-electron-app/commit/a8774973dcb269eb7e46ff4718668f829043bc6b))

## [0.5.8](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.7...v0.5.8) (2026-10-28)


### Bug Fixes

* **editor:** lengthen / shorten notes by dragging their end; grab zones follow note thickness ([091b197](https://github.com/dotoritos-kim/bms-electron-app/commit/091b1977bc151071571b8d22bc8f1245d75ff3d9))

## [0.5.7](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.6...v0.5.7) (2026-10-28)


### Bug Fixes

* **editor:** turn placed short notes into long notes and grab notes more easily ([f1cecbf](https://github.com/dotoritos-kim/bms-electron-app/commit/f1cecbfe3444cd4faa6d5d83e93508c23ba1aa9c))

## [0.5.6](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.5...v0.5.6) (2026-10-27)


### Bug Fixes

* **editor:** save and open 4K / 6K / 8K (U_E Yuipack) charts the way Qwilight reads them ([c9065a3](https://github.com/dotoritos-kim/bms-electron-app/commit/c9065a363ee50cc2f2f2794808092f304a26d630))

## [0.5.5](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.4...v0.5.5) (2026-10-26)


### Bug Fixes

* **editor:** keep the chosen key mode (4K/6K/8K) across save and reopen ([90b867f](https://github.com/dotoritos-kim/bms-electron-app/commit/90b867f7cfa520bc2d39749b17a1111a9569da66))

## [0.5.4](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.3...v0.5.4) (2026-10-21)


### Bug Fixes

* **i18n:** replace em dashes in locale strings ([bbcc055](https://github.com/dotoritos-kim/bms-electron-app/commit/bbcc055f9c94f78172949848cb91614b3f501340))

## [0.5.3](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.2...v0.5.3) (2026-10-21)

## [0.5.2](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.1...v0.5.2) (2026-10-21)


### Features

* **release:** add app icon, desktop shortcut, optional code signing ([d77a706](https://github.com/dotoritos-kim/bms-electron-app/commit/d77a706b038f732bd616507a837acdfb9c4129fe))

## [0.5.1](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.5.0...v0.5.1) (2026-10-21)


### Bug Fixes

* **i18n:** fix locale bugs and translate remaining English strings ([b6c8bde](https://github.com/dotoritos-kim/bms-electron-app/commit/b6c8bdea22b3ea86e728650a4d98da30e4d60269))

## [0.5.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.4.0...v0.5.0) (2026-10-21)


### Features

* **editor:** save charts in their source encoding; #EXBPMxx and #LNTYPE 2 ([bc680df](https://github.com/dotoritos-kim/bms-electron-app/commit/bc680df21aecf9fc387f6f5cdfbc914440361204))


### Bug Fixes

* **editor:** keep unmodelled channels and 10K 2P lanes on save; bump vendors ([3f4ccca](https://github.com/dotoritos-kim/bms-electron-app/commit/3f4ccca914a6dafe35af2f7db97cbb2a3734d6f6))
* **editor:** keysound-heavy charts play and place correctly ([1389d1b](https://github.com/dotoritos-kim/bms-electron-app/commit/1389d1b2eb44351745226d0475bbf7c3d3cb3ea3))
* **player:** pass chart judge/gauge headers and follow the BMS spec; bump vendors ([261ef43](https://github.com/dotoritos-kim/bms-electron-app/commit/261ef43084874c9733738972f17813a32a0db9ef))

## [0.4.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.3.2...v0.4.0) (2026-09-02)


### Features

* **app:** confirm before closing with unsaved changes; surface store toasts; guard stale chart loads ([d5e7599](https://github.com/dotoritos-kim/bms-electron-app/commit/d5e7599924f1349048d4ec28a42a7786004cd85d))
* **auto-chart:** honour scratch toggle, keep notes off SC/FZ lanes, seeded regeneration, offset, LN safety ([7551d2a](https://github.com/dotoritos-kim/bms-electron-app/commit/7551d2a113c8ad130ef31b2e3892c7f54194e53f))
* **i18n:** ko/ja/en strings for the player's ready / pause / result screens ([214eb53](https://github.com/dotoritos-kim/bms-electron-app/commit/214eb5326a2e94d25d086e0353a787ddc4225148))
* **slicer:** exact-peak waveform when zoomed, close confirmation, opaque dialog surface ([7573049](https://github.com/dotoritos-kim/bms-electron-app/commit/75730495c67bd281c9f382e8813317a2e01a6d0d))
* **slicer:** sensitivity control, mono detection, marker undo + shortcuts, click-free slices; auto-chart apply via store ([ee97a0d](https://github.com/dotoritos-kim/bms-electron-app/commit/ee97a0d4c7ef331f31e4354d3da8818f0a0c52f4))


### Bug Fixes

* **editor:** keep parsed source positions on notes so untouched notes save bit-exactly; bump bms-core ([9c3ad88](https://github.com/dotoritos-kim/bms-electron-app/commit/9c3ad88fcf2c5f3093928b6163e21524a70a3c47))
* **editor:** paste checks on every entry point, slicer errors surfaced, home worker cleanup ([fd24178](https://github.com/dotoritos-kim/bms-electron-app/commit/fd24178cf3977f22c7eb9617ec8900289000638a))
* **editor:** Save As keeps LN encoding, writes the sidecar and switches to the new file ([3ac0ff5](https://github.com/dotoritos-kim/bms-electron-app/commit/3ac0ff50514d132db3ae8b7462a88c921a73f82b))
* **editor:** write charts with the channel layout of the current key mode; bump bms-core ([264605f](https://github.com/dotoritos-kim/bms-electron-app/commit/264605fa0aae099308a0d15cc8719bb50bc1e7f2))
* **layout:** make Player and Editor follow window resizes ([50f6f2c](https://github.com/dotoritos-kim/bms-electron-app/commit/50f6f2c136b0a4b17a73bb4e67786fa20457575f))
* **menu:** File &gt; Save / Save As no longer depend on the Ctrl+S key binding ([ece52f5](https://github.com/dotoritos-kim/bms-electron-app/commit/ece52f5ec065c1fb8f387511fefdf83b9866f47e))
* **midi:** open the MIDI dialog when recording is enabled without a connected input; disconnect on unmount ([d676e8a](https://github.com/dotoritos-kim/bms-electron-app/commit/d676e8af817b626bfbd6d837d5d0849d067c2766))
* mount lib i18n bridges, harden IPC, fix key-binding loss, surface errors ([7b1e064](https://github.com/dotoritos-kim/bms-electron-app/commit/7b1e0644d69efe6fd6ebc4af718e4e4bce5294f7))
* **player:** keep a tall playfield aspect instead of stretching lanes across the window ([f22809c](https://github.com/dotoritos-kim/bms-electron-app/commit/f22809ce7ff1ceb51c856d5754c02c5ce70ef22b))

## [0.3.2](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.3.1...v0.3.2) (2026-07-29)


### Bug Fixes

* **editor:** window resize bugs — popout 이탈, 패널 압박, viewerHeight 미반응 ([4f20c05](https://github.com/dotoritos-kim/bms-electron-app/commit/4f20c052dd7803e8c4f98bbed3a316a5154c8d24))
* **i18n:** i18n 테스트 수정, 하드코딩 문자열 번역, 누락 locale 파일 추가 ([06aad73](https://github.com/dotoritos-kim/bms-electron-app/commit/06aad73e1e29742e1730c845385328ed50c4325c))

## [0.3.1](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.3.0...v0.3.1) (2026-05-29)


### Bug Fixes

* **e2e:** add __DEV_SET_LOCALE__ helper; use it in ja smoke tests ([d9563cc](https://github.com/dotoritos-kim/bms-electron-app/commit/d9563ccc8982c2bdbcb32057e5b51d33988a82a0))
* **e2e:** add diagnostic logging to ja fixture + __DEV_GET_LOCALE__ helper ([424be25](https://github.com/dotoritos-kim/bms-electron-app/commit/424be2583e042ab74890473bb7a87ea52c8216d7))
* **e2e:** explicitly set ja locale via IPC in window fixture ([3ef2217](https://github.com/dotoritos-kim/bms-electron-app/commit/3ef22178b76e9d369a43e24c145204bc2dac81bc))
* **e2e:** fix waitForFunction arg/options confusion + wait for helper ready ([bbfeb19](https://github.com/dotoritos-kim/bms-electron-app/commit/bbfeb19c42b6d6bbc172ba382bd351913b87e01e))
* **e2e:** guard __DEV_SET_LOCALE__ with waitReady() to prevent race with init ([6c7d4ef](https://github.com/dotoritos-kim/bms-electron-app/commit/6c7d4ef0939966f7a5fc8ab36f99f5d58e3e9cf7))
* **e2e:** navigate to home to clear session-restored error screen ([19fff41](https://github.com/dotoritos-kim/bms-electron-app/commit/19fff4164d640306b0f747c23e4fb45f0a890380))
* **e2e:** use --bms-test-locale CLI arg as primary locale override ([be092fa](https://github.com/dotoritos-kim/bms-electron-app/commit/be092fa2db13de42aa795004dfa3fad974f47994))
* **e2e:** use APP_TEST_LANG env var instead of --lang CLI for ja locale ([9b547f0](https://github.com/dotoritos-kim/bms-electron-app/commit/9b547f0a5b13277e00608606e728cde1adc6d3fb))
* **e2e:** wait for JA button instead of fixed timeout ([b421709](https://github.com/dotoritos-kim/bms-electron-app/commit/b421709394db3052be52794cb3608590d7e55aab))
* **i18n:** notify subscribers after init() completes ([9a360dc](https://github.com/dotoritos-kim/bms-electron-app/commit/9a360dc3d61aaf408c91b70648712b7e8e892bf5))
* **i18n:** parse --lang from process.argv instead of app.commandLine ([bced596](https://github.com/dotoritos-kim/bms-electron-app/commit/bced5962e5ec7acfac9bebca7f4bf799c67df5e1))
* **i18n:** resolve --lang CLI switch in main process locale init ([0b73d99](https://github.com/dotoritos-kim/bms-electron-app/commit/0b73d99e82ebb611c077d3330768dede8dc80ba4))
* **vendor:** update bms-player submodule to rebased fire-12 commit (f7f67cc) ([52c0637](https://github.com/dotoritos-kim/bms-electron-app/commit/52c063760b08a1a6eed358b04ad02a5a08e50179))

## [0.3.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.2.2...v0.3.0) (2026-05-29)


### Features

* **i18n:** fire 14 — Japanese full translation (631 keys) ([6010aaa](https://github.com/dotoritos-kim/bms-electron-app/commit/6010aaa1dd4626a6c532456a460af6c283e58d16))
* **i18n:** fire 17 — de/es/ru/zh draft translations (4 gated locales) ([4680ea3](https://github.com/dotoritos-kim/bms-electron-app/commit/4680ea3af89ff791c7288da7d109c8fc460eb476))


### Bug Fixes

* **editor:** save correct panel width after drag-resize (closure bug) ([d85cf00](https://github.com/dotoritos-kim/bms-electron-app/commit/d85cf007a4deb71f46a4b3969bbf42542d331e23))
* **player:** move containerRef to game canvas div, remove hardcoded -36 header offset ([a4b4644](https://github.com/dotoritos-kim/bms-electron-app/commit/a4b4644f1bf4420d7b3870e4e997251afbd6b495))
* **waveform-overlay:** redraw on canvas resize via ResizeObserver ([521147a](https://github.com/dotoritos-kim/bms-electron-app/commit/521147a4c9bfd3c4aafb2c75f09c2bdaa258d38b))

## [0.2.2](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.2.1...v0.2.2) (2026-05-06)


### Bug Fixes

* **e2e:** scope key-binding locator to dialog to avoid header collision ([418638e](https://github.com/dotoritos-kim/bms-electron-app/commit/418638e0e369faa2c81f2bf342e53e9846a743dd))

## [0.2.1](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.2.0...v0.2.1) (2026-05-06)


### Bug Fixes

* **i18n:** mount language switcher so users can change locale ([b5ef147](https://github.com/dotoritos-kim/bms-electron-app/commit/b5ef147144982a6ccb70160bf67c94a9378f9b18))

## [0.2.0](https://github.com/dotoritos-kim/bms-electron-app/compare/v0.1.2...v0.2.0) (2026-05-06)


### Features

* **i18n:** migrate pattern library names to i18n keys ([9607726](https://github.com/dotoritos-kim/bms-electron-app/commit/9607726d0d95bc210297c058930fded810f96054))
* **i18n:** multi-language support — ko/en phase 1, 7-locale scaffold ([#16](https://github.com/dotoritos-kim/bms-electron-app/issues/16)) ([0e6ff2e](https://github.com/dotoritos-kim/bms-electron-app/commit/0e6ff2e35f16eb5272533ad240a01e6965c085e2))
* **i18n:** Phase 2 — migrate Tier 1-4 components + fix test setup ([#17](https://github.com/dotoritos-kim/bms-electron-app/issues/17)) ([4b910c2](https://github.com/dotoritos-kim/bms-electron-app/commit/4b910c215842a0f446d25755a6745ef5888d95cc))
* **i18n:** Phase 2 Tier 2 — migrate 5 components + 2 hooks + patternTemplates ([#18](https://github.com/dotoritos-kim/bms-electron-app/issues/18)) ([920641d](https://github.com/dotoritos-kim/bms-electron-app/commit/920641d5baf32e6da79a0c95fccd010584f0346d))
* **i18n:** Tier 6 — Editor.tsx (137 keys) + KeyBindings dialog labels ([#20](https://github.com/dotoritos-kim/bms-electron-app/issues/20)) ([d71716d](https://github.com/dotoritos-kim/bms-electron-app/commit/d71716dc14e8869f4ebd6b71a8882130ffc0e21c))


### Bug Fixes

* **i18n:** boot LocaleService before first render ([4426715](https://github.com/dotoritos-kim/bms-electron-app/commit/442671576bb43d0277aa9714c485048b36b0bace))
* **i18n:** disable Suspense so App mounts before namespaces load ([52507ef](https://github.com/dotoritos-kim/bms-electron-app/commit/52507ef28eab44aced32c9d56d96768feaee7608))
* **i18n:** preload all 5 namespaces at boot to avoid raw-key flash ([#19](https://github.com/dotoritos-kim/bms-electron-app/issues/19)) ([73baaf3](https://github.com/dotoritos-kim/bms-electron-app/commit/73baaf3fc4c15b7395ef14ec4633d995b5bc6bbe))
* **i18n:** register locale IPC handlers in main process ([7e0cd35](https://github.com/dotoritos-kim/bms-electron-app/commit/7e0cd357e8986f13df0b20b6fa9596d4a873a122))


### Code Refactoring

* strict-null cleanup (Editor layer narrowing + WorkerShim) ([#22](https://github.com/dotoritos-kim/bms-electron-app/issues/22)) ([680f128](https://github.com/dotoritos-kim/bms-electron-app/commit/680f128b4c36ede3d6c164d8e6f8c7a2fa00b819))

## [0.1.2] - prior to release-please

Initial baseline. See git history for changes prior to 0.1.2.
