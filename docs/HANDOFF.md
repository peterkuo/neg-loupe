# neg-loupe 交接紀錄

## 施工前查核與適用條件

- 查核日期：2026-12-25；基準來自本機 `webapp-kit`（`AGENTS.md`、`docs/TASTE.md`、`design.md`、`languages.md`、`legal.md`、`publishing.md`）與 `.webapp-kit` 快照。
- 裝置分類：偏行動裝置暗房工具（後鏡頭手持對準白螢幕／燈箱觀片），同時完整支援桌面滑鼠匯入照片與內建 35mm 範例操作。
- 公開範圍：公開 GitHub Pages（`peterkuo/neg-loupe`，`main` 根目錄，正式網址 `https://peterkuo.github.io/neg-loupe/`）。
- 分享歸類（R053）：純個人即時暗房工具，分享按鈕置於「？」說明頁頂端，維持主頁 80/20 極簡。
- 特殊硬體限制：後鏡頭需要 HTTPS 或 `localhost` 權限；不適用 Siri 捷徑、多份安裝隔離（偏好設定簡潔，不需多份獨立資料庫）或無聲音訊防休眠。

## 預覽編號與 Beta 標記

- 版本標記：`v002 · Beta`（`version.js` 保持 `const RELEASE = 'v002';`，頁首顯示 `v002 · Beta by TaiOne`）。
- 離線單檔：`offline.html` 由 `node tools/offline.mjs` 產生，內含全部 CSS、JS（含 `pipeline.js`）與完整 `LICENSE`。

## 歷史版本

- 首版 `v001`，`history/index.json` 為 `[]`。

## 正式站瀏覽統計

- 使用 `taione` 的 GoatCounter（端點 `https://taione.goatcounter.com/count`），僅於 `https://peterkuo.github.io/neg-loupe/` 及其 `index.html` 頂層可見時送出一次固定路徑與標題請求，排除網址參數與任何影像資料。

## 共用測試清單與公開目錄狀態

- 狀態待發布驗收完成後更新本節（含 Local `catalog.mjs` 登記及 `directory-queue.mjs` 投遞箱 ID）。

## 驗收結果與實機待測項目

- **v002 依 `docs/REVIEW.md` 修繕摘要（2026-12-26）**：
  - **手動吸管校準與即時平滑**：`pipeline.js` 的 `buildAutoLevels()` 新增 `preserveBaseBalance` 耦合亮度軸色階，手動取片基時不再被分通道拉伸抵銷色彩比例；`processImageData()` 跳過黑白模式冗餘 LUT；新增 `blendBase()` / `blendLevels()` 讓 `cameraLoop` 每 420ms 重算採 EMA 平滑過渡不閃爍。
  - **情境感知主強調鍵**：依來源動態切換 `.is-primary`（範例模式突顯 `#cameraBtn`、即時鏡頭突顯 `#freezeBtn`、定格或匯入照突顯 `#saveBtn`），非鏡頭模式停用 `#freezeBtn` 與空白鍵空轉。
  - **精簡控制列、防誤觸 Undo（R099）、Top Layer Toast（R098）與 2× Loupe**：18 語系 `pickBase` 改為「取片基 / Pick base」消除 `Sample` 撞詞；移除重複 `#autoBaseBtn` 並強化 `#baseChip` 重置圖示與 44px 熱區；雙範例收斂為 `#sampleBtn`，覆蓋匯入照與重設調整皆提供 5 秒復原（Undo）按鈕；`#stageToast` 升級原生 `popover="manual"` Top Layer；依模式停用無效滑桿（B&W 停用 `tint`/`maskStrength`，Raw 停用全部 5 條）；新增 `1× / 2×` 放大檢視與拖曳平移；PNG 匯出檔名附加時間戳。
- 自動化驗證（2026-12-26，全過）：
  - `node --test tools/verify.mjs`：22/22 PASS（含 18 語系一致性、離線單檔、手動吸管色彩比例保留與 EMA 平滑、情境化主 CTA 與 Top Layer Toast）。
  - `node ../webapp-kit/tools/stability-lint.mjs neg-loupe`：0 error(s), 0 warn(s)。
  - `node ../webapp-kit/tools/stability-smoke.mjs neg-loupe`：5/5 gates PASS。
- 實機待測：iPhone Safari／iPadOS Safari／Android Chrome 實機開後鏡頭對準實體燈箱上的彩色負片（Portra / Gold / Superia）與黑白負片，驗證對焦距離、自動白平衡與長按存圖體驗。

## 已知限制與下一步

- 即時鏡頭不支援 HTTP 區網預覽（瀏覽器限制），請於 HTTPS 正式站或 `localhost` 測試鏡頭。
- 未來轉正（移除 `Beta`）前須補跑 5 角色黑盒假人驗貨（Persona QA）並依實機回饋微調片基遮罩曲線。
