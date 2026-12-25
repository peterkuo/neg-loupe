# neg-loupe 交接紀錄

## 施工前查核與適用條件

- 查核日期：2026-12-25；基準來自本機 `webapp-kit`（`AGENTS.md`、`docs/TASTE.md`、`design.md`、`languages.md`、`legal.md`、`publishing.md`）與 `.webapp-kit` 快照。
- 裝置分類：偏行動裝置暗房工具（後鏡頭手持對準白螢幕／燈箱觀片），同時完整支援桌面滑鼠匯入照片與內建 35mm 範例操作。
- 公開範圍：公開 GitHub Pages（`peterkuo/neg-loupe`，`main` 根目錄，正式網址 `https://peterkuo.github.io/neg-loupe/`）。
- 分享歸類（R053）：純個人即時暗房工具，分享按鈕置於「？」說明頁頂端，維持主頁 80/20 極簡。
- 特殊硬體限制：後鏡頭需要 HTTPS 或 `localhost` 權限；不適用 Siri 捷徑、多份安裝隔離（偏好設定簡潔，不需多份獨立資料庫）或無聲音訊防休眠。

## 預覽編號與 Beta 標記

- 版本標記：`v001 · Beta`（`version.js` 保持 `const RELEASE = 'v001';`，頁首顯示 `v001 · Beta by TaiOne`）。
- 離線單檔：`offline.html` 由 `node tools/offline.mjs` 產生，內含全部 CSS、JS（含 `pipeline.js`）與完整 `LICENSE`。

## 歷史版本

- 首版 `v001`，`history/index.json` 為 `[]`。

## 正式站瀏覽統計

- 使用 `taione` 的 GoatCounter（端點 `https://taione.goatcounter.com/count`），僅於 `https://peterkuo.github.io/neg-loupe/` 及其 `index.html` 頂層可見時送出一次固定路徑與標題請求，排除網址參數與任何影像資料。

## 共用測試清單與公開目錄狀態

- 狀態待發布驗收完成後更新本節（含 Local `catalog.mjs` 登記及 `directory-queue.mjs` 投遞箱 ID）。

## 驗收結果與實機待測項目

- 自動化驗證（2026-12-25，全過）：
  - `node --test tools/verify.mjs`：20/20 PASS（含 18 語系一致性、離線單檔與白名單、Service Worker 快取隔離、GoatCounter 隱私隔離、C-41 橘色遮罩去除與黑白反轉準確度）。
  - `node ../webapp-kit/tools/stability-lint.mjs neg-loupe`：0 error(s), 0 warn(s)。
  - `node ../webapp-kit/tools/stability-smoke.mjs neg-loupe`：5/5 gates PASS。
  - 無頭 Edge CDP 核心互動驗證：0 `console.error` / 0 `pageerror`；桌面 `1280×800` 與手機 `390×844`（`zh-TW`、`de`、`ar` RTL）皆 `0px` 水平溢位；彩負/黑白/原片像素、曝光滑桿、旋轉 90°/重設、定格切換、7×7 吸管取樣、`?` 說明對話框與 `file://` 直開 `offline.html` 均通過。
  - 自動片基偵測驗證：`AUTO_COLOR_BASE = [234, 144, 82]`、`AUTO_BW_BASE = [232, 232, 232]`（成功排除齒孔直射燈箱白光）。
- 實機待測：iPhone Safari／iPadOS Safari／Android Chrome 實機開後鏡頭對準實體燈箱上的彩色負片（Portra / Gold / Superia）與黑白負片，驗證對焦距離、自動白平衡與長按存圖體驗。

## 已知限制與下一步

- 即時鏡頭不支援 HTTP 區網預覽（瀏覽器限制），請於 HTTPS 正式站或 `localhost` 測試鏡頭。
- 未來轉正（移除 `Beta`）前須補跑 5 角色黑盒假人驗貨（Persona QA）並依實機回饋微調片基遮罩曲線。
