# 問卷圖表製作器

依照參考 PDF 製作的 A4 問卷統計報告編輯器。問卷名稱、發放人數、施測人數、題目、選項和值皆可編輯，比例條會即時依「選項值 ÷ 施測人數」計算。

## 使用

```powershell
npm install
npm run dev
```

開啟 `http://localhost:5175/`。

## 功能

- 新增、刪除及排序題目
- 新增、刪除選項並輸入統計值
- 建立、切換、複製及刪除多份獨立問卷（支援 5 份以上）
- 批次匯入多份逐筆 CSV 或包含彙總 CSV 的 ZIP 並合併計算
- 支援複選題拆分累計，以及不同問卷版本的共通題與版本獨有題
- 自動略過非選擇題，並將顯示題號重新連續編排
- 匯入時檢查題目、選項、各題作答人數與施測人數，差異會顯示警告
- A4 即時預覽及自動分頁
- 自動儲存於瀏覽器
- 匯出多頁 PDF
- 匯出所有頁面合併的 PNG 圖片

正式建置：

```powershell
npm run build
```

## GitHub Pages

專案已包含自動部署工作流程。將程式推送至 GitHub 後：

1. 前往儲存庫的 `Settings → Pages`。
2. 將 `Build and deployment → Source` 設為 `GitHub Actions`。
3. 推送至預設分支，網站便會自動建置及部署。

Vite 會在 GitHub Actions 中依儲存庫名稱自動設定資源路徑，因此同時支援
`使用者名稱.github.io` 與 `使用者名稱.github.io/儲存庫名稱/`。
