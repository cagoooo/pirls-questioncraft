# Firebase Studio

🌐 **線上使用：[PIRLS 閱讀理解生成站 PRO](https://cagoooo.github.io/pirls-questioncraft/)**

> 📌 **目前版本：v0.4.9**（依據 `package.json`）

✨ **Gemini 技能「PaGamO 閱讀題組」（免下載、免上傳、免申請金鑰）**：［[✨ 一鍵加入我的 Gemini](https://gemini.google.com/customize/skills/d/13No5p6IcUo7m-9SW-Bw-U5rS6SoT0Z9b?usp=sharing)］［[📥 PaGamO 題組下載器](https://cagoooo.github.io/pagamo-gemini/)］點開分享連結直接跳轉至 Gemini，確認帳號後按一下即可加入成為老師自己的出題技能，電腦、平板、手機都能用。

🧩 **Chrome 擴充套件（v0.5.1，已上架 Chrome 線上應用程式商店）**：［[➕ 加到 Chrome（免費）](https://chromewebstore.google.com/detail/cfbehdinangicblpbnockoofeccmoidp)］［[圖文安裝與使用說明](https://cagoooo.github.io/pirls-questioncraft/extension/)］從商店安裝後 Chrome 會自動更新。在任何網頁框選截圖、讀取整頁全文或反白文字，用老師自己的免費 Gemini 金鑰出題、逐題修改，一鍵送到 PaGamO 批量上傳頁（自動選題型、放好檔案）。安裝與使用說明見 [`extension/README.md`](extension/README.md)，開發規劃見 [`docs/CHROME_EXTENSION_PLAN.md`](docs/CHROME_EXTENSION_PLAN.md)。

This is a NextJS starter in Firebase Studio.

To get started, take a look at src/app/page.tsx.

---

<!-- BEGIN:PROJECT_GUIDE -->
## 專案導覽

PIRLS 閱讀素養題組生成站｜AI 輔助 PIRLS 四層次選擇題自動出題工具

- 專案定位：教育科技／教學支援專案
- Repository：`cagoooo/pirls-questioncraft`
- 可見性：公開
- 主要技術：TypeScript、React、Next.js、Tailwind CSS、Firebase
- 線上入口：<https://cagoooo.github.io/pirls-questioncraft/>

### 可以怎麼應用

- 教師備課、課堂示範與學生自主練習
- 依年級、領域或校本課程替換內容，建立可重複使用的教學版本
- 作為教育科技活動、學習成效觀察或 AI 輔助教學的原型

這些是依目前專案定位整理的延伸方向，不代表所有情境都已內建完成；實作前請先確認現有功能與資料格式。

### 技術與專案結構

- `README.md`
- `docs`
- `firebase.json`
- `functions`
- `package.json`
- `public`
- `src`

檔案結構會隨版本演進；若本節與程式碼不一致，以目前預設分支的原始碼為準。

### 本機執行

```bash
npm install
# dev
npm run dev
# start
npm run start
# build
npm run build
# lint
npm run lint
```
請以 `package.json` 的 `scripts` 為準；若專案需要雲端服務，請先建立自己的環境變數與測試專案。

### 給 AI Agent 的接手指南

1. 先閱讀本 README、`AGENTS.md`（若有）、套件腳本與部署設定。
2. 先辨識教材、題庫、提示詞或設定資料的單一來源，避免只改畫面上的副本。
3. 調整內容時維持適齡、可讀性、無障礙與個資保護。
4. 修改後驗證教師操作流程、學生操作流程，以及桌機、平板、手機的可用性。
5. 不要捏造尚未存在的功能；README 與實作有落差時，應同時更新文件。
6. 提交前只納入本次任務檔案，並記錄實際執行過的驗證。

### 安全與資料注意事項

- 不要提交 `.env`、服務帳號、API 金鑰、token、學生個資或正式環境匯出資料。
- 學生隱私（v0.3.0 起）：交卷通知只帶測驗代號、班級、座號與答對統計，不含學生姓名（v0.3.8 起只在第 1 位交卷與每滿 10 人時通知）；全班成績儀表板需出題老師的「老師專用連結」（網址 `#k=` 後的金鑰，資料庫只存雜湊），學生把作答連結改成 `/dashboard/` 也看不到全班成績。
- 使用 Firebase、Supabase、Google API 或其他雲端服務時，請建立自己的測試專案並套用最小權限。
- 若要公開衍生作品，請先確認程式碼、圖片、音訊、字型與教材內容的授權。

### 貢獻與客製化

歡迎依教學現場、活動或工作流程需求進行 fork／客製化。建議在變更說明中交代使用情境、主要修改、測試方式，以及是否影響資料格式或部署設定。
<!-- END:PROJECT_GUIDE -->

<!-- akai-edu-tools:backlink -->

---

## 🔗 阿凱老師教育工具集

這個專案是[阿凱老師教育工具集](https://cagoooo.github.io/Akai/)的 **#87 PIRLS 閱讀理解生成站 PRO**，由桃園市龍潭區石門國民小學阿凱老師開發。

- 工具介紹頁：[https://cagoooo.github.io/Akai/tool/87/](https://cagoooo.github.io/Akai/tool/87/)
- 線上使用：[https://cagoooo.github.io/pirls-questioncraft/](https://cagoooo.github.io/pirls-questioncraft/)
- 教學情境文章：[https://cagoooo.github.io/Akai/blog/pirls-87-questioncraft-rewrite/](https://cagoooo.github.io/Akai/blog/pirls-87-questioncraft-rewrite/)
- 全部工具（上百個教育工具與原始碼）：[https://cagoooo.github.io/Akai/](https://cagoooo.github.io/Akai/)

想改造成自己的版本？到上面的教學情境文章，按左下角「複製 AI 開發提示詞」，貼給 ChatGPT、Claude、Gemini 等 AI 助手，就能參考這份原始碼開始規劃。
