# neg-loupe 專案規則

此為獨立的 GitHub Pages 純靜態實體化 Web App：**底片正像觀片鏡**（`neg-loupe`）。開工前先讀 `../webapp-kit/AGENTS.md`、`../webapp-kit/docs/TASTE.md`、`README.md`、`docs/HANDOFF.md`、`docs/KNOWLEDGE.md`（先完整讀第一、二層且絕不擅改真人原話與憲法）、`docs/RIGHTS.md` 與 Git 工作區。

## 專案定位與特有設計原則

- **用途與裝置**：偏行動裝置暗房觀片工具（後鏡頭對準白螢幕／燈箱上的老底片即時正像檢視），同時兼顧桌面匯入本機底片照片與內建 35mm 範例一鍵預覽。
- **視覺美學**：暗房消光石墨黑灰（`#141514` / `#1e201e` / 柔和暖白字 `#ecebe4` / 暗房琥珀銅 `#d4944c`），低光環境不眩光；等寬數字（`tabular-nums`）不抖動；全線條感 SVG 圖示，零廉價 emoji。
- **零上傳隱私底線**：所有鏡頭影像解碼、C-41 橘色片基遮罩去除、反轉、吸管取樣與 PNG 輸出皆於瀏覽器本機 Canvas 完成，絕不上傳。
- **分享歸類（R053）**：純個人即時暗房工具，分享按鈕收進「？」說明頁頂端，維持主頁 80/20 極簡。
- **Beta 標記**：首版為 `v001 · Beta`（`version.js` 保持 `const RELEASE = 'v001';`，頁首顯示 `v001 · Beta by TaiOne`）。

## 常用指令

- 產生圖示：`node tools/icons.mjs`（僅於需要更新專屬圖示時執行）
- 預覽準備與單檔建置：`node tools/prepare-preview.mjs`
- 單元與規範驗證：`node --test tools/verify.mjs`
- 本機預覽：`node tools/preview.mjs`
- 發布：`node tools/publish.mjs`（依共用規範確認後執行）
