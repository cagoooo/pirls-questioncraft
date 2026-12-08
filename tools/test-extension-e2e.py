# 擴充套件端對端測試：Playwright 載入未封裝擴充套件，模擬老師操作（Gemini 以模擬回應代替，另含一次「無效金鑰」真連線）。
# 需求：pip install playwright openpyxl pillow ＆ python -m playwright install chromium
# 執行：python -X utf8 tools/test-extension-e2e.py （截圖與下載檔會放在暫存資料夾，結尾會印出位置）
import json, re, shutil, sys, tempfile, time, base64, pathlib, zipfile, io
from playwright.sync_api import sync_playwright
import openpyxl
from PIL import Image

SRC = pathlib.Path(__file__).resolve().parent.parent / "extension"
HERE = pathlib.Path(tempfile.mkdtemp(prefix="pirls-ext-e2e-"))
OUT = HERE / "out"
OUT.mkdir(exist_ok=True)

# 測試版：多給 <all_urls>，讓測試程式能代替「點工具列圖示」觸發截圖（正式版只用 activeTab）
EXT = HERE / "ext-test"
if EXT.exists():
    shutil.rmtree(EXT)
shutil.copytree(SRC, EXT)
man = json.loads((EXT / "manifest.json").read_text(encoding="utf-8"))
man["host_permissions"].append("<all_urls>")
(EXT / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=2), encoding="utf-8")

ARTICLE_HTML = """<!doctype html><html lang=zh-Hant><meta charset=utf-8><title>測試文章頁</title>
<body style="margin:0;font:20px/1.8 'Microsoft JhengHei';background:#fafafa">
<div style="padding:40px"><h1>小水滴的旅行</h1>
<p id=p1>清晨，小水滴躺在荷葉上，看著太陽慢慢升起。陽光越來越熱，小水滴覺得身體變輕了，飄呀飄，飄到了天空，和許多夥伴擠成一朵白雲。</p>
<p>雲越來越重，小水滴又變成雨，落回小河裡。小河帶著它流向大海，旅行又重新開始。</p>
<div style="height:1200px"></div></div></body></html>"""

BLOG_HTML = """<!doctype html><html lang=zh-Hant><meta charset=utf-8><title>小河邊的觀察日記｜阿水的部落格</title>
<body style="margin:0;font:18px/1.8 'Microsoft JhengHei'">
<header><nav><a href=/>首頁</a> <a href=/about>關於我</a> <a href=/shop>好物推薦</a> <a href=/contact>聯絡我們</a></nav></header>
<div style="display:flex;gap:24px;padding:24px">
<article class=post style="flex:3">
<h1>小河邊的觀察日記</h1>
<p>星期六早上，我和爸爸帶著放大鏡和筆記本，來到家附近的小河邊。河水清清的，可以看到河底的小石頭和游來游去的小魚。</p>
<p>我們先觀察岸邊的植物。爸爸說，長在水邊的水芹菜喜歡潮濕的地方，所以葉子特別翠綠。我把它的樣子畫在筆記本上，還量了葉子的長度，大約有五公分。</p>
<p>接著，我們發現一隻白鷺鷥站在淺水裡，一動也不動。過了好一會兒，牠突然把嘴巴伸進水裡，叼起一條小魚。爸爸告訴我，白鷺鷥很有耐心，會等魚游到身邊才出手。</p>
<p>回家的路上，我想著今天看到的一切：清澈的河水讓魚兒有地方住，魚兒又成為白鷺鷥的食物。原來小河裡的每一種生物，都和別的生物有關係。我決定下次還要再來，看看不同季節的小河有什麼變化。</p>
</article>
<aside style="flex:1"><h3>熱門文章</h3><ul><li><a href=/a>十大必買文具開箱</a></li><li><a href=/b>週末親子景點懶人包</a></li></ul><p>訂閱電子報，好康不漏接！</p></aside>
</div>
<section id=comments><h3>留言（2）</h3><p>小美：寫得好棒，我也想去！</p><p>路人甲：請問這條河在哪裡？</p></section>
<footer>© 阿水的部落格 版權所有</footer></body></html>"""

# 模擬 PaGamO 批量上傳頁（結構依 2026-11-07 實地偵察：Ant Design 題型單選、input[type=file]、「上 傳」按鈕；選檔時不上傳）
FAKE_PAGAMO_BATCH = """<!doctype html><html><meta charset=utf-8><title>PaGamO</title><body>
<div id=types>
<label class="ant-radio-wrapper ant-radio-wrapper-checked"><input type=radio name=t class=ant-radio-input>選擇題</label>
<label class="ant-radio-wrapper"><input type=radio name=t class=ant-radio-input>是非題</label>
<label class="ant-radio-wrapper"><input type=radio name=t class=ant-radio-input>填充題</label>
<label class="ant-radio-wrapper"><input type=radio name=t class=ant-radio-input>題組</label>
</div>
<a id=tpl href="https://cdn.pagamo.org/dyna_questions/templates/v5/PaGamO_批量上傳範例_選擇題.xlsx">範例檔</a>
<span><input type=file accept=".xlsx,.png,.jpg,.jpeg,.mp3,.zip" multiple></span>
<div class=ant-upload-list></div>
<div style="height:1500px"></div>
<button type=submit class="ant-btn">上 傳</button>
<script>
document.querySelectorAll('label.ant-radio-wrapper').forEach(l => l.addEventListener('click', () => {
  document.querySelectorAll('label.ant-radio-wrapper').forEach(o => o.classList.remove('ant-radio-wrapper-checked'));
  setTimeout(() => { l.classList.add('ant-radio-wrapper-checked');
    document.getElementById('tpl').href = 'https://cdn.pagamo.org/dyna_questions/templates/v5/PaGamO_批量上傳範例_' + l.textContent.trim() + '.xlsx'; }, 150);
}));
document.querySelector('input[type=file]').addEventListener('change', e => {
  const list = document.querySelector('.ant-upload-list');
  list.innerHTML = [...e.target.files].map(f => '<div class=ant-upload-list-item><span class=ant-upload-list-item-name>' + f.name + '</span></div>').join('');
});
document.querySelector('button[type=submit]').addEventListener('click', () => {
  window.__submitted = (window.__submitted || 0) + 1;
  const d = document.createElement('div'); d.textContent = '正在檢查檔案'; document.body.prepend(d);
  setTimeout(() => {
    if (window.__fail) { d.className = 'ant-message-error'; d.textContent = '檔案格式錯誤，請下載範例檔重新填寫'; }
    else d.textContent = '檔案檢查通過，共 9 列，系統正在處理中，預計於 10 分鐘後上傳完畢';
  }, 800);
});
</script></body></html>"""
pagamo_state = {"logged_in": True, "overview_title": "", "old_title": "", "fail": False, "no_permission": False}
# 模擬「題目總覽」（2026-11-15 偵察：每題一張 .ant-card，含「ID 數字」與標題）
def fake_overview():
    cards = "".join(f'<div class="ant-card"><div class="ant-card-body"><div>ID {i}</div><div>{t}</div><span>題組</span></div></div>'
                    for i, t in [(7790001, pagamo_state["overview_title"]), (7788837, "鑰匙不會分身"), (7780000, pagamo_state["old_title"])] if t)
    return f"<!doctype html><html><meta charset=utf-8><title>PaGamO</title><body><p>共 2 題</p>{cards}</body></html>"
DRIVE_PDF_HTML = """<!doctype html><meta charset="utf-8"><title>測試規定.pdf - Google 雲端硬碟</title>
<style>body{margin:0}#sc{height:600px;overflow-y:auto}.pg{height:1100px;border-bottom:1px solid #ccc}</style>
<div id="sc">""" + "".join(f'<div class="pg" data-n="{i}"></div>' for i in range(1, 6)) + """</div>
<script>
const sc = document.getElementById('sc');
const body = (n) => `第 ${n} 頁，共 5 頁
測試小學閱讀資料
第${n}段開頭，這一句話很長很長，被PDF檔案的版面切成
兩行，後面還有。
第 ${n} 頁，共 5 頁`;
function load() {
  document.querySelectorAll('.pg:not(.ok)').forEach((p) => {
    if (p.getBoundingClientRect().top < innerHeight + 100) { p.classList.add('ok'); p.innerText = body(p.dataset.n); }
  });
}
sc.addEventListener('scroll', () => setTimeout(load, 150));
load();
</script>"""

def pagamo_route(route):
    url = route.request.url
    if "questions/overview" in url:
        return route.fulfill(body=fake_overview(), content_type="text/html; charset=utf-8")
    if "add_questions/batch" in url:
        if not pagamo_state["logged_in"]:
            return route.fulfill(status=302, headers={"Location": "https://www.pagamo.org/sign_in"})
        body = FAKE_PAGAMO_BATCH.replace("<body>", "<body><script>window.__fail = true</script>") if pagamo_state["fail"] else FAKE_PAGAMO_BATCH
        if pagamo_state["no_permission"]:
            body = "<!doctype html><meta charset=utf-8><title>PaGamO</title><body><h1>沒有權限</h1>"
        return route.fulfill(body=body, content_type="text/html; charset=utf-8")
    if "sign_in" in url:
        return route.fulfill(body="<!doctype html><meta charset=utf-8><title>登入</title><h1>請登入</h1>", content_type="text/html; charset=utf-8")
    return route.fulfill(body="<!doctype html><meta charset=utf-8><title>PaGamO 首頁</title><h1>首頁</h1>", content_type="text/html; charset=utf-8")

LEVELS = ["locate & retrieve", "make straightforward inferences", "interpret & integrate", "evaluate & critique"]
FIVE_LEVELS = [LEVELS[0], LEVELS[0], LEVELS[1], LEVELS[2], LEVELS[3]]  # 5 題：提取 2・推論 1・詮釋 1・評估 1
def fake_questions(n=8):
    levels = FIVE_LEVELS if n == 5 else [LEVELS[i // 2] for i in range(n)]
    return {"title": "小水滴的旅行", "articleContent": "清晨，小水滴躺在荷葉上。\n雲越來越重，小水滴又變成雨。",
            "questions": [{"question": f"模擬第{i+1}題：小水滴在哪裡？", "options": ["荷葉上", "石頭上", "樹枝上", "屋頂上"],
                           "correctAnswerIndex": i % 4, "explanation": f"請回到第一段找線索 {i+1}", "answerEvidence": f"依據測試{i+1}：第 1 段「清晨，小水滴躺在荷葉上。」", "pirlsLevel": levels[i]} for i in range(n)]}

YT_ID = "9hE5-98ZeCg"
def youtube_route(route):
    if "/oembed" in route.request.url:
        return route.fulfill(json={"title": "水循環小旅行", "author_name": "自然科學頻道"}, headers={"Access-Control-Allow-Origin": "*"})
    return route.fulfill(body="<html><head><title>水循環小旅行 - YouTube</title></head><body><video></video></body></html>", content_type="text/html; charset=utf-8")
def thumb_route(route):
    buf = io.BytesIO(); Image.new("RGB", (480, 360), (30, 120, 200)).save(buf, "JPEG")
    return route.fulfill(body=buf.getvalue(), content_type="image/jpeg", headers={"Access-Control-Allow-Origin": "*"})

REWRITTEN = "早上，小水滴在荷葉上。\n\n太陽出來了，小水滴飛到天上。"
calls = []
reject = {"on": False}
errors = []
results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("PASS " if cond else "FAIL ") + name + (f" — {detail}" if detail and not cond else ""))

def gemini_mock(route):
    req = route.request
    url = req.url
    calls.append({"url": url.split("?")[0], "key": req.headers.get("x-goog-api-key", ""), "body": req.post_data or ""})
    if req.method == "GET" and "/models" in url:
        return route.fulfill(json={"models": [
            {"name": "models/gemini-2.0-flash-lite", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/gemini-2.5-flash", "supportedGenerationMethods": ["generateContent"]},
            {"name": "models/text-embedding-004", "supportedGenerationMethods": ["embedContent"]},
        ]})
    body = json.loads(req.post_data or "{}")
    if reject["on"] and "responseSchema" in body.get("generationConfig", {}):
        return route.fulfill(status=400, json={"error": {"code": 400, "message": "Invalid JSON payload received. Unknown name \"minItems\""}})
    if "改寫成適合" in json.dumps(body, ensure_ascii=False) and "題數與層次" not in json.dumps(body, ensure_ascii=False):
        text = json.dumps({"title": "小水滴的旅行", "articleContent": REWRITTEN}, ensure_ascii=False)
    elif "responseMimeType" in body.get("generationConfig", {}):
        text = json.dumps(fake_questions(5 if "共 5 題" in json.dumps(body, ensure_ascii=False) else 8), ensure_ascii=False)
    else:
        text = "OK"
    return route.fulfill(json={"candidates": [{"content": {"parts": [{"text": text}]}, "finishReason": "STOP"}]})

with sync_playwright() as p:
    udd = tempfile.mkdtemp(prefix="pirls-e2e-")
    ctx = p.chromium.launch_persistent_context(udd, channel="chromium", headless=True, accept_downloads=True,
        viewport={"width": 1440, "height": 900},
        args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"])
    ctx.on("weberror", lambda e: errors.append(f"weberror: {e.error}"))
    def watch(page):
        page.on("console", lambda m: errors.append(f"{page.url[-40:]} console.{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(f"{page.url[-40:]} pageerror: {e}"))
    ctx.on("page", watch)
    remote = {"version": "9.9.9"}
    ctx.route("https://cagoooo.github.io/pirls-questioncraft/extension/version.json*", lambda r: r.fulfill(json={
        "version": remote["version"], "notes": remote.get("notes", ["測試用新功能"]), "date": "2026-11-07",
        "download": remote.get("download", "https://cagoooo.github.io/pirls-questioncraft/extension/pirls-helper-extension.zip"),
        "install": remote.get("install", "https://cagoooo.github.io/pirls-questioncraft/extension/")}))
    ctx.route("https://www.pagamo.org/**", pagamo_route)
    # 雲端硬碟 PDF 預覽：5 頁，捲到才載入文字；每頁有頁碼標籤與重複頁首，句子被 PDF 切成兩行
    ctx.route("https://drive.google.com/file/d/**", lambda r: r.fulfill(body=DRIVE_PDF_HTML, content_type="text/html; charset=utf-8"))
    # LoiLoNote：下載測驗卡後會自動開分頁，換成模擬頁面，不連到真的網站
    #（擴充功能用 chrome.tabs.create 開的第一個網址可能在攔截生效前就載入真站；真站之後的程式檔一律擋掉，避免跑真站程式）
    ctx.route(re.compile(r"^https://([a-z0-9-]+\.)?loilonote\.app/.*"), lambda r: r.fulfill(body="<!doctype html><title>LoiLoNote 模擬</title><p>LoiLoNote</p>", content_type="text/html; charset=utf-8") if r.request.resource_type == "document" else r.abort())
    ctx.route("https://www.youtube.com/**", youtube_route)
    ctx.route("https://i.ytimg.com/**", thumb_route)
    ctx.route("https://pirls-test.example/**", lambda r: r.fulfill(body=BLOG_HTML if "blog" in r.request.url else ARTICLE_HTML, content_type="text/html; charset=utf-8"))

    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
    sw_logs = []
    sw.on("console", lambda m: sw_logs.append(f"{m.type}: {m.text}"))
    ext_id = sw.url.split("/")[2]
    print("extension id:", ext_id)
    base = f"chrome-extension://{ext_id}"

    # 1. 安裝後自動打開設定頁
    time.sleep(3)
    print("pages:", [pg.url for pg in ctx.pages])
    opts = next((pg for pg in ctx.pages if "options.html" in pg.url), None)
    print("NOTE 安裝後自動開設定頁：Playwright 在瀏覽器啟動瞬間載入擴充套件，onInstalled 已呼叫 openOptionsPage 但分頁不可見，留待實機驗證")
    if not opts:
        opts = ctx.new_page(); opts.goto(f"{base}/options/options.html")
    watch(opts)
    opts.wait_for_selector("#keyStatus")
    check("設定頁提示尚未設定金鑰", "還沒設定金鑰" in opts.inner_text("#keyStatus"))
    check("設定頁頁尾署名連結到教育科技創新專區", opts.get_attribute(".site-credit__author", "href") == "https://cagoooo.github.io/Akai/")
    check("設定頁頁尾有教育科技創新專區宣傳卡", opts.get_attribute(".akai-promo", "href") == "https://cagoooo.github.io/Akai/")
    check("冊次預設學期", "115上" in opts.inner_text("#catPreview"), opts.inner_text("#catPreview"))

    # 2. 真的打 Google：無效金鑰要顯示中文錯誤
    opts.fill("#key", "TEST_INVALID_KEY_0000000000000000000000")
    opts.click("#save")
    opts.wait_for_selector("#keyStatus.error", timeout=30000)
    msg = opts.inner_text("#keyStatus")
    check("無效金鑰顯示中文說明（實際連 Google）", "金鑰" in msg, msg)

    # 3. 模擬 Gemini：測試金鑰成功並自動選模型
    ctx.route("https://generativelanguage.googleapis.com/**", gemini_mock)
    opts.fill("#key", "FAKE_KEY_FOR_MOCK_ONLY_000000000000000")
    opts.click("#save")
    opts.wait_for_selector("#keyStatus.ok", timeout=30000)
    check("測試金鑰成功並預設選最快的 Flash-Lite", opts.input_value("#model") == "gemini-2.0-flash-lite", opts.inner_text("#keyStatus"))
    check("排除非出題模型", "text-embedding-004" not in opts.inner_html("#model"))
    check("金鑰放在 header 不放網址", all("key=" not in c["url"] for c in calls) and calls[-1]["key"].startswith("FAKE_KEY"))
    opts.fill("#subject", "國語")
    opts.wait_for_timeout(700)
    opts.screenshot(path=str(OUT / "options-desktop.png"), full_page=True)
    opts.set_viewport_size({"width": 375, "height": 800})
    check("設定頁手機版沒有水平捲動", opts.evaluate("document.scrollingElement.scrollWidth <= innerWidth + 1"))
    opts.screenshot(path=str(OUT / "options-mobile.png"), full_page=True)

    # 4. 截取畫面（v0.4.0 新流程）：小視窗按「截取這個畫面」→ 截圖 → 跳到工作台分頁 → 自動打開裁切視窗
    art = ctx.new_page()
    art.goto("https://pirls-test.example/article.html")
    def open_popup_for(url_pattern):
        pg = ctx.new_page()
        pg.goto(f"{base}/popup/popup.html")
        pg.wait_for_selector("#capture")
        pg.evaluate("""async (pat) => {
          const [t] = await chrome.tabs.query({ url: pat });
          // 模擬「小視窗屬於這個分頁」：把 query 指到測試網頁
          chrome.tabs.query = async () => [t];
        }""", url_pattern)
        return pg
    pg = open_popup_for("https://pirls-test.example/article*")
    art.bring_to_front()
    with ctx.expect_page() as newbench:
        pg.click("#capture", no_wait_after=True)
    bench = newbench.value
    check("截取後自動開新分頁到工作台", "workbench.html" in bench.url, bench.url)
    bench.wait_for_selector("#cropModal:not(.hidden)", timeout=8000)
    check("工作台自動打開裁切視窗", True)
    check("工作台分頁在最前面", bench.evaluate("document.visibilityState") == "visible")
    full_w = bench.evaluate("chrome.storage.local.get('shots').then(r => r.shots[0].width || 0)")
    def drag_canvas(fx0, fy0, fx1, fy1):
        b = bench.locator("#cropCanvas").bounding_box()
        bench.mouse.move(b["x"] + b["width"] * fx0, b["y"] + b["height"] * fy0); bench.mouse.down()
        bench.mouse.move(b["x"] + b["width"] * fx1, b["y"] + b["height"] * fy1, steps=8); bench.mouse.up()
    drag_canvas(0.02, 0.04, 0.5, 0.4)
    bench.screenshot(path=str(OUT / "crop-modal.png"))
    check("拖曳後才能按裁切", not bench.is_disabled("#cropOk") and not bench.is_disabled("#cropGo"))
    bench.click("#cropOk")
    bench.wait_for_selector("#cropModal.hidden", state="attached", timeout=5000)
    shots = bench.evaluate("chrome.storage.local.get('shots').then(r => r.shots || [])")
    dpr = art.evaluate("devicePixelRatio")
    check("裁切後有 1 張截圖、寬度約為畫面的 48%", len(shots) == 1 and not shots[0]["needsCrop"] and abs(shots[0]["width"] - 1440 * dpr * 0.48) <= 20 * dpr,
          f"{[ (s['width'], s['needsCrop']) for s in shots]} dpr={dpr}")
    check("裁切後提示「還要截下一段？」", "下一段" in bench.inner_text("#genStatus"), bench.inner_text("#genStatus"))
    pathlib.Path(OUT / "shot1.jpg").write_bytes(base64.b64decode(shots[0]["dataUrl"].split(",")[1]))

    def start_capture():
        art.bring_to_front()
        bench.evaluate("""async () => {
          const [t] = await chrome.tabs.query({ url: 'https://pirls-test.example/article*' });
          return chrome.runtime.sendMessage({ type: 'START_CAPTURE', tab: t });
        }""")
    # 第二張：使用整張
    start_capture()
    bench.wait_for_selector("#cropModal:not(.hidden)", timeout=8000)
    check("再截一次會跳回同一個工作台分頁", len([p for p in ctx.pages if "workbench.html" in p.url]) == 1 and bench.evaluate("document.visibilityState") == "visible")
    bench.click("#cropFull")
    bench.wait_for_timeout(600)
    shots = bench.evaluate("chrome.storage.local.get('shots').then(r => r.shots || [])")
    check("「使用整張」保留整個畫面", len(shots) == 2 and shots[1]["width"] == min(2000, round(1440 * dpr)), str([s.get("width") for s in shots]))
    # 第三張：稍後再裁 → 留在清單、不會一直跳出 → 刪掉
    start_capture()
    bench.wait_for_selector("#cropModal:not(.hidden)", timeout=8000)
    bench.click("#cropCancel")
    bench.wait_for_timeout(500)
    bench.reload(); bench.wait_for_selector("#shotCount"); bench.wait_for_timeout(800)
    check("稍後再裁：留在清單，重新整理也不會再自動跳出", bench.is_hidden("#cropModal") and bench.locator(".needs-crop").count() == 1)
    bench.once("dialog", lambda d: d.accept())
    bench.click(".shot:nth-child(3) [data-act=del]")
    bench.wait_for_timeout(400)
    shots = bench.evaluate("chrome.storage.local.get('shots').then(r => r.shots || [])")
    check("刪除截圖", len(shots) == 2)
    # 裁切並開始出題：直接觸發出題
    start_capture()
    bench.wait_for_selector("#cropModal:not(.hidden)", timeout=8000)
    drag_canvas(0.02, 0.04, 0.6, 0.3)
    n_before_go = len(calls)
    bench.click("#cropGo")
    bench.wait_for_selector("#genStatus.gen-status", timeout=5000)
    bench.wait_for_timeout(1500)
    check("「裁切並開始出題」會直接出題", any(":generateContent" in c["url"] for c in calls[n_before_go:]) or "金鑰" in bench.inner_text("#genStatus"),
          bench.inner_text("#genStatus")[:60])
    # 收回到 2 張，讓後面的測試不變
    bench.evaluate("chrome.storage.local.get('shots').then(r => chrome.storage.local.set({ shots: r.shots.slice(0, 2) }))")
    shots = bench.evaluate("chrome.storage.local.get('shots').then(r => r.shots || [])")

    # 5. 工作台：截圖清單、排序
    bench.bring_to_front()
    bench.wait_for_selector("#shotCount:text-is('2')", timeout=5000)
    check("工作台即時顯示 2 張截圖", True)
    first_id = shots[0]["id"]
    bench.click(".shot:nth-child(1) [data-act=down]")
    bench.wait_for_timeout(300)
    order = bench.evaluate("chrome.storage.local.get('shots').then(r => r.shots.map(s => s.id))")
    check("往後移排序", order[1] == first_id)

    # 6. 出題（模擬 Gemini）
    n_before = len(calls)
    # 記錄出題中右側進度面板有沒有出現（模擬的 Gemini 回得很快，用 MutationObserver 抓）
    bench.evaluate("""() => { window.__gp = { shown: false, steps: '', bar: '' };
      const box = document.getElementById('genProgress');
      new MutationObserver(() => { if (!box.classList.contains('hidden')) {
        window.__gp.shown = true; window.__gp.steps = document.getElementById('gpSteps').textContent;
        window.__gp.bar = document.getElementById('gpFill').style.width; } })
        .observe(box, { attributes: true, subtree: true, childList: true }); }""")
    bench.click("#generate")
    bench.wait_for_selector("#questions .q", timeout=20000)
    gp = bench.evaluate("window.__gp")
    check("出題時右側出現進度面板與步驟", gp["shown"] and "讀取截圖" in gp["steps"] and "PIRLS 四層次" in gp["steps"], str(gp))
    check("出好後進度面板收起來、題目出現", bench.evaluate("document.getElementById('genProgress').classList.contains('hidden')"))
    gen = [c for c in calls[n_before:] if ":generateContent" in c["url"]]
    body = json.loads(gen[-1]["body"]) if gen else {}
    parts = body.get("contents", [{}])[0].get("parts", [])
    check("出題請求附上 2 張圖片＋提示詞", sum(1 for x in parts if "inline_data" in x) == 2 and "PIRLS" in parts[2].get("text", ""))
    check("提醒 AI 講解不要用 ABCD 代稱選項", "不要用 A、B、C、D" in parts[-1].get("text", ""))
    check("出題要求 JSON schema", body.get("generationConfig", {}).get("responseMimeType") == "application/json")
    check("顯示 8 題", bench.locator("#questions .q").count() == 8)
    ev = bench.locator("#questions .q").first.locator("[data-f=answerEvidence]")
    check("每題顯示「答案依據（只有老師看得到）」", bench.locator("#questions .q [data-f=answerEvidence]").count() == 8 and ev.input_value().startswith("依據測試1") and "只有老師看得到" in bench.locator("#questions .q .exp.evid").first.inner_text(), ev.input_value())
    check("分類預設：科目改成國語、冊次 115上、章節＝標題",
          [bench.input_value("#catSubject"), bench.input_value("#catBook"), bench.input_value("#catChapter")] == ["國語", "115上", "小水滴的旅行"],
          str([bench.input_value("#catSubject"), bench.input_value("#catBook"), bench.input_value("#catChapter")]))

    # 7. 修改並確認自動儲存
    q1 = bench.locator("#questions .q").first
    q1.locator("[data-f=question]").fill("老師改過的第一題：小水滴一開始在哪裡？")
    q1.locator("input[type=radio][value='2']").check()
    bench.fill("#title", "小水滴的旅行（修訂）")
    bench.wait_for_timeout(800)
    bench.reload()
    bench.wait_for_selector("#questions .q")
    q1 = bench.locator("#questions .q").first
    check("重新整理後保留修改", q1.locator("[data-f=question]").input_value().startswith("老師改過") and q1.locator("input[type=radio][value='2']").is_checked())
    check("章節跟著標題改", bench.input_value("#catChapter") == "小水滴的旅行（修訂）")

    # 8a. 題組附圖（v0.7.0）：用截圖出題 → 題組版附上出題時的 2 張截圖
    check("截圖出題時顯示「附上原始截圖」且預設打勾", bench.is_visible("#attachRow") and bench.is_checked("#attachShots") and bench.inner_text("#attachCount") == "2",
          bench.inner_text("#attachRow")[:60])
    with bench.expect_download() as dlz:
        bench.click("#dlGroup")
    check("有附圖時只下載檔案＝壓縮檔", dlz.value.suggested_filename == "PIRLS_PaGamO_題組_小水滴的旅行（修訂）.zip", dlz.value.suggested_filename)
    pz = OUT / dlz.value.suggested_filename
    dlz.value.save_as(str(pz))
    with zipfile.ZipFile(pz) as z:
        zn = z.namelist()
        jpgs = [n for n in zn if n.endswith(".jpg")]
        wsz = openpyxl.load_workbook(io.BytesIO(z.read("PIRLS_PaGamO_題組_小水滴的旅行（修訂）.xlsx"))).active
        jpg_ok = all(z.read(n)[:3] == b"\xff\xd8\xff" for n in jpgs)
    check("壓縮檔＝Excel＋2 張 JPG", len(zn) == 3 and len(jpgs) == 2 and jpg_ok, str(zn))
    check("文章列「內容多媒體檔名」寫上 2 張圖（& 分隔、與壓縮檔內檔名一致）",
          wsz.cell(row=11, column=8).value == "&".join(sorted(jpgs)), str(wsz.cell(row=11, column=8).value))
    # 送到 PaGamO（附圖版）：Excel＋2 張圖一起放進上傳欄位
    pg_img = ctx.new_page()
    pg_img.goto("https://www.pagamo.org/api/teacher_console/questions/add_questions/batch")
    with bench.expect_download():
        bench.click("#sendGroup")
    pg_img.wait_for_function("document.querySelectorAll('.ant-upload-list-item-name').length >= 3", timeout=15000)
    placed = pg_img.evaluate("[...document.querySelector('input[type=file]').files].map(f => [f.name, f.type, f.size])")
    check("PaGamO 上傳欄位放入 Excel＋2 張附圖", len(placed) == 3 and placed[0][0].endswith(".xlsx") and [p[1] for p in placed[1:]] == ["image/jpeg", "image/jpeg"],
          str([p[:2] for p in placed]))
    b64x = pg_img.evaluate("""async () => { const f = document.querySelector('input[type=file]').files[0];
      const u = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); }""")
    wsp = openpyxl.load_workbook(io.BytesIO(base64.b64decode(b64x))).active
    check("放進 PaGamO 的 Excel 文章列寫的檔名＝放進去的圖片檔名", wsp.cell(row=11, column=8).value == "&".join(p[0] for p in placed[1:]), str(wsp.cell(row=11, column=8).value))
    banner_img = pg_img.evaluate("document.querySelector('[data-pirls-pagamo]')?.shadowRoot?.textContent || ''")
    check("PaGamO 頁面提示有 2 張文章附圖", "2 張文章附圖" in banner_img, banner_img[:90])
    check("放好後顯示倒數自動上傳", "秒後自動按下" in banner_img, banner_img[:120])
    pg_img.evaluate("document.querySelector('[data-pirls-pagamo]').shadowRoot.querySelector('[data-act=cancel]').click()")
    pg_img.wait_for_timeout(6500)
    check("按「先不要」就不會自動按上傳", pg_img.evaluate("window.__submitted === undefined"))
    check("取消後改成框出上傳按鈕", "4px" in pg_img.evaluate("document.querySelector('button[type=submit]').style.outline"))
    pg_img.close()
    bench.bring_to_front()
    # 取消勾選 → 回到原本的 xlsx（以下沿用原本的檢查）
    bench.uncheck("#attachShots")
    bench.wait_for_timeout(300)

    # 8. 下載 PaGamO 題組版並驗證內容
    with bench.expect_download() as dl:
        bench.click("#dlGroup")
    path = OUT / dl.value.suggested_filename
    dl.value.save_as(str(path))
    wb = openpyxl.load_workbook(path)
    ws = wb[wb.sheetnames[0]]
    r11 = [c.value for c in ws[11]]
    r12 = [c.value for c in ws[12]]
    check("題組檔第 11 列是文章列", r11[0] == 1 and r11[1:4] == ["國語", "115上", "小水滴的旅行（修訂）"] and r11[5] == "小水滴的旅行（修訂）", str(r11[:7]))
    check("第 12 列是改過的第 1 題、正解 C", r12[0] == "1_1" and str(r12[8]).startswith("老師改過") and r12[20] == "C", str([r12[0], r12[8], r12[20]]))
    check("題組檔預設選項隨機排列（v）", all(ws.cell(row=i, column=24).value == "v" for i in range(12, 20)), str([ws.cell(row=i, column=24).value for i in range(12, 20)]))
    check("題組檔共 10+1+8 列", ws.max_row == 19, str(ws.max_row))
    check("檔名", dl.value.suggested_filename == "PIRLS_PaGamO_題組_小水滴的旅行（修訂）.xlsx", dl.value.suggested_filename)
    with bench.expect_download() as dl2:
        bench.click("#dlChoice")
    path2 = OUT / dl2.value.suggested_filename
    dl2.value.save_as(str(path2))
    ws2 = openpyxl.load_workbook(path2).active
    r = [c.value for c in ws2[11]]
    check("選擇題版第 11 列是第 1 題", r[0] == 1 and r[1:4] == ["國語", "115上", "小水滴的旅行（修訂）"] and r[17] == "C", str(r[:6]))
    check("選擇題檔預設選項隨機排列（v）", r[20] == "v", str(r[20]))
    # LoiLoNote 題組檔（與網站相同的九欄）：第 1 列欄名、第 2 列起題目
    loilo_pages = lambda: [p for p in ctx.pages if p.url.startswith("https://loilonote.app")]
    with bench.expect_download() as dl_l9:
        bench.click("#dlLoilo")
    for _ in range(30):
        if loilo_pages(): break
        bench.wait_for_timeout(200)
    check("LoiLoNote 下載後自動開 loilonote.app 新分頁", len(loilo_pages()) == 1, str([p.url for p in ctx.pages]))
    p9 = OUT / ("loilo9_" + dl_l9.value.suggested_filename); dl_l9.value.save_as(str(p9))
    ws9 = openpyxl.load_workbook(p9).active
    h9, q9 = [c.value for c in ws9[1]], [c.value for c in ws9[2]]
    check("LoiLoNote 九欄：欄名與網站相同", h9[0] == "問題（請勿編輯標題）" and h9[5:9] == ["選項1", "選項2", "選項3", "選項4"] and len([v for v in h9 if v]) == 9, str(h9[:2]))
    check("LoiLoNote 九欄：第 2 列是改過的第 1 題、正解 3", str(q9[0]).startswith("老師改過") and q9[1:4] == [1, 1, 3], str(q9[:4])[:80])
    check("LoiLoNote 九欄：共 1+8 列", ws9.max_row == 9, str(ws9.max_row))
    # LoiLoNote 含文章版（v1.2.0）：A1 版本、第 3 列文章 questionOnly、第 4 列起單選題
    with bench.expect_download() as dl_loilo:
        bench.click("#dlLoiloArticle")
    bench.wait_for_timeout(1500)
    pl = OUT / ("loilo_" + dl_loilo.value.suggested_filename); dl_loilo.value.save_as(str(pl))
    wl = openpyxl.load_workbook(pl)
    wsl = wl["Import"] if "Import" in wl.sheetnames else wl.active
    l1, l3, l4 = [c.value for c in wsl[1]], [c.value for c in wsl[3]], [c.value for c in wsl[4]]
    check("LoiLoNote 檔名＝文章標題", dl_loilo.value.suggested_filename == "小水滴的旅行（修訂）.xlsx", dl_loilo.value.suggested_filename)
    check("LoiLoNote A1 是 v1.2.0、工作表 Import", l1[0] == "v1.2.0" and wsl.title == "Import", str([l1[0], wsl.title]))
    check("LoiLoNote 第 3 列是文章（questionOnly）", l3[0] == "questionOnly" and "小水滴的旅行（修訂）" in str(l3[1]), str(l3[:2])[:80])
    check("LoiLoNote 第 4 列是改過的第 1 題、正解 3", l4[0] == "radio" and str(l4[1]).startswith("老師改過") and l4[2:5] == [1, 1, 3], str(l4[:5])[:80])
    check("LoiLoNote 共 2+1+8 列", wsl.max_row == 11, str(wsl.max_row))
    check("LoiLoNote 下載後在按鈕下方顯示匯入說明", bench.is_visible("#loiloMsg") and "文件匯入" in bench.inner_text("#loiloMsg"), bench.inner_text("#loiloMsg"))
    check("再下載含文章版不會重複開 LoiLoNote 分頁", len(loilo_pages()) == 1, str([p.url for p in ctx.pages]))
    for p_ in loilo_pages(): p_.close()
    bench.bring_to_front()
    # 切到「固定」再下載：要寫 x
    bench.click("label:has(input[name=optorder][value=fixed])")
    bench.wait_for_timeout(300)
    with bench.expect_download() as dl_fixed:
        bench.click("#dlChoice")
    pf = OUT / ("fixed_" + dl_fixed.value.suggested_filename); dl_fixed.value.save_as(str(pf))
    check("切換「固定」後寫 x", openpyxl.load_workbook(pf).active.cell(row=11, column=21).value == "x")
    bench.click("label:has(input[name=optorder][value=random])")
    bench.wait_for_timeout(300)
    check("取消附圖後題組檔沒有寫附圖檔名", ws.cell(row=11, column=8).value is None, str(ws.cell(row=11, column=8).value))
    bench.check("#attachShots")
    bench.wait_for_timeout(300)

    # 9. 匯出前檢查：清空一個選項要被擋
    q1.locator("[data-opt='1']").fill("")
    bench.wait_for_timeout(500)
    bench.click("#dlGroup")
    bench.wait_for_timeout(300)
    check("選項空白時擋下匯出", "選項 2 不可空白" in bench.inner_text("#exportErr"), bench.inner_text("#exportErr"))
    q1.locator("[data-opt='1']").fill("石頭上")

    bench.screenshot(path=str(OUT / "workbench-desktop.png"), full_page=True)
    bench.set_viewport_size({"width": 375, "height": 800})
    bench.wait_for_timeout(300)
    check("工作台手機版沒有水平捲動", bench.evaluate("document.scrollingElement.scrollWidth <= innerWidth + 1"),
          str(bench.evaluate("[document.scrollingElement.scrollWidth, innerWidth]")))
    bench.screenshot(path=str(OUT / "workbench-mobile.png"), full_page=True)
    bench.set_viewport_size({"width": 1440, "height": 900})

    # 10. 文字模式（模擬右鍵帶入）
    article = "清晨，小水滴躺在荷葉上，看著太陽慢慢升起。" * 6
    bench.evaluate("""(t) => chrome.storage.local.set({ sourceText: { text: t, title: '測試文章頁' }, sourceMode: 'text' })""", article)
    bench.wait_for_timeout(500)
    check("右鍵帶入的文字出現在文字分頁", bench.input_value("#sourceText") == article and bench.is_visible("#panel-text"))
    # 按下出題就捲到進度區：先把頁面捲到最下面（結果區標題跑到畫面上方），記錄進度面板出現時有沒有捲過去
    bench.evaluate("""() => {
      window.__sc = []; window.__pg = null;
      const orig = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (...a) { window.__sc.push([this.id, performance.now()]); return orig.apply(this, a); };
      const box = document.getElementById('genProgress');
      new MutationObserver(() => { if (!box.classList.contains('hidden') && window.__pg === null) window.__pg = performance.now(); }).observe(box, { attributes: true });
      scrollTo(0, document.documentElement.scrollHeight);
    }""")
    bench.wait_for_timeout(300)
    top_before = bench.evaluate("document.getElementById('resultCard').getBoundingClientRect().top")
    bench.once("dialog", lambda d: d.accept())
    n_before = len(calls)
    bench.click("#generate")
    bench.wait_for_selector("#genStatus:has-text('完成')", timeout=20000)
    gen = [c for c in calls[n_before:] if ":generateContent" in c["url"]]
    body = json.loads(gen[-1]["body"]) if gen else {}
    sc = bench.evaluate("[window.__pg, window.__sc]")
    check("按下出題後馬上捲到「檢查與修改題目」進度區", top_before < 0 and sc[0] is not None and any(i == "resultCard" and abs(t - sc[0]) < 300 for i, t in sc[1]), str([top_before, sc]))
    parts = body.get("contents", [{}])[0].get("parts", [])
    check("文字出題用 <ARTICLE> 提示詞、沒有圖片", len(parts) == 3 and "<ARTICLE>" in parts[0]["text"] and article in parts[0]["text"] and "不需要輸出 articleContent" in parts[1]["text"])
    sch = body.get("generationConfig", {}).get("responseSchema", {})
    check("文字模式不讓 AI 抄回原文（格式不含 articleContent）", "articleContent" not in sch.get("properties", {}) and "questions" in sch.get("properties", {}))
    check("文字模式保留原文", bench.input_value("#article") == article)

    # 10b. Google 不接受格式規定時，自動改用一般 JSON 模式
    reject["on"] = True
    bench.once("dialog", lambda d: d.accept())
    n_before = len(calls)
    bench.evaluate("document.querySelector('#genStatus').textContent = ''")
    bench.click("#generate")
    bench.wait_for_selector("#genStatus:has-text('完成')", timeout=20000)
    gen = [json.loads(c["body"]) for c in calls[n_before:] if ":generateContent" in c["url"]]
    check("格式規定被拒時自動退回 JSON 模式", len(gen) == 2 and "responseSchema" in gen[0]["generationConfig"]
          and "responseSchema" not in gen[1]["generationConfig"] and "JSON 格式" in json.dumps(gen[1], ensure_ascii=False), str(len(gen)))
    reject["on"] = False

    # 10b2. 快速 5 題：提示詞帶 5 題分配、結果標示 5 題、分配正確不跳警告；之後切回 8 題
    check("題數有 5／8／10 三個選項", bench.locator("input[name=qmode]").count() == 3 and bench.locator("input[name=qmode][value='5-questions']").count() == 1)
    bench.click("label:has(input[name=qmode][value='5-questions'])")
    bench.wait_for_timeout(300)
    check("5 題設定會記住", bench.evaluate("chrome.storage.local.get('settings').then(r => r.settings.questionMode)") == "5-questions")
    bench.once("dialog", lambda d: d.accept())
    n_before = len(calls)
    bench.click("#generate")
    bench.wait_for_selector("#genStatus:has-text('完成')", timeout=20000)
    gen = [json.loads(c["body"]) for c in calls[n_before:] if ":generateContent" in c["url"]]
    p5 = json.dumps(gen[-1], ensure_ascii=False) if gen else ""
    check("5 題提示詞：提取 2、推論 1、詮釋 1、評估 1", "共 5 題" in p5 and "直接推論）：**1 題**" in p5 and "訊息提取）：**2 題**" in p5)
    check("結果標示 5 題", "5 題" in bench.inner_text("#resultMeta"), bench.inner_text("#resultMeta"))
    check("5 題分配正確時不跳題數警告", not bench.is_visible("#resultWarn") or "預期" not in bench.inner_text("#resultWarn"), bench.inner_text("#resultWarn"))
    bench.screenshot(path=str(HERE / "five-questions.png"))
    bench.click("label:has(input[name=qmode][value='8-questions'])")
    bench.wait_for_timeout(300)

    # 10c. 依年級改寫（文字）：先改寫、再用改寫後的文章依年級出題
    check("年級預設「原文」", bench.input_value("#gradeSel") == "" and "照原文出題" in bench.inner_text("#gradeHint"))
    bench.select_option("#gradeSel", "2")
    bench.wait_for_timeout(300)
    check("選二年級後顯示改寫說明", "二年級" in bench.inner_text("#gradeHint"))
    check("年級設定會記住", bench.evaluate("chrome.storage.local.get('settings').then(r => r.settings.grade)") == "2")
    bench.once("dialog", lambda d: d.accept())
    n_before = len(calls)
    bench.click("#generate")
    bench.wait_for_selector("#genStatus:has-text('完成')", timeout=20000)
    gen = [json.loads(c["body"]) for c in calls[n_before:] if ":generateContent" in c["url"]]
    p0 = json.dumps(gen[0], ensure_ascii=False) if gen else ""
    p1 = json.dumps(gen[1], ensure_ascii=False) if len(gen) > 1 else ""
    check("年級改寫：先送改寫、再送出題（共 2 次）", len(gen) == 2, str(len(gen)))
    check("改寫提示詞帶原文與二年級標準", "改寫成適合「二年級」" in p0 and article in p0 and "每句盡量在 20 字以內" in p0 and "題數與層次" not in p0)
    check("出題用改寫後的文章與二年級出題標準", json.dumps(REWRITTEN, ensure_ascii=False)[1:-1] in p1 and "適讀年級：二年級" in p1 and article not in p1)
    check("工作台文章換成改寫版", bench.input_value("#article") == REWRITTEN)
    check("顯示改寫提醒與年級標記", bench.is_visible("#gradeNote") and "二年級" in bench.inner_text("#gradeNote") and "改寫成二年級" in bench.inner_text("#resultMeta"))
    check("草稿記住年級", bench.evaluate("chrome.storage.local.get('draft').then(r => r.draft.grade)") == "2")

    # 10d. 依年級改寫（截圖）：圖片直接送去改寫，改寫版不附原始截圖
    bench.evaluate("chrome.storage.local.set({ sourceMode: 'image' })")
    bench.wait_for_timeout(500)
    bench.once("dialog", lambda d: d.accept())
    n_before = len(calls)
    bench.click("#generate")
    bench.wait_for_selector("#genStatus:has-text('完成')", timeout=20000)
    gen = [json.loads(c["body"]) for c in calls[n_before:] if ":generateContent" in c["url"]]
    parts0 = gen[0]["contents"][0]["parts"] if gen else []
    parts1 = gen[1]["contents"][0]["parts"] if len(gen) > 1 else []
    check("截圖改寫：第 1 次帶圖片與辨識指示", any("inline_data" in x for x in parts0) and "辨識上方圖片" in json.dumps(parts0, ensure_ascii=False))
    check("截圖改寫：第 2 次只送改寫後的文字", parts1 and not any("inline_data" in x for x in parts1) and "<ARTICLE>" in parts1[0].get("text", ""))
    check("改寫版不附原始截圖", bench.is_disabled("#attachShots") and not bench.is_checked("#attachShots") and "不附上原圖" in bench.inner_text("#attachMissing"))
    bench.select_option("#gradeSel", "")
    bench.wait_for_timeout(300)
    check("切回「原文」", bench.evaluate("chrome.storage.local.get('settings').then(r => r.settings.grade)") == "")

    # 10e. YouTube 影片出題（v0.9.0）：影片頁小視窗 → 工作台「影片」分頁 → 出題 → 題組放連結與封面圖
    saved_state = bench.evaluate("chrome.storage.local.get(['draft', 'prevDraft']).then(r => r)")
    yt = ctx.new_page()
    yt.goto(f"https://www.youtube.com/watch?v={YT_ID}&t=90")
    def open_popup_early(url_pattern):
        # 小視窗一打開就會查「目前分頁」：要在它的程式執行前就把查詢指到測試網頁
        pg = ctx.new_page()
        pg.add_init_script("""(() => { const pat = %s; const orig = chrome.tabs.query.bind(chrome.tabs);
          chrome.tabs.query = async () => { const [t] = await orig({ url: pat }); return [t]; }; })();""" % json.dumps(url_pattern))
        pg.goto(f"{base}/popup/popup.html")
        pg.wait_for_selector("#capture")
        return pg
    pgv = open_popup_early("https://www.youtube.com/watch*")
    pgv.wait_for_timeout(600)
    check("YouTube 影片頁的小視窗出現「用這部影片出題」", pgv.is_visible("#video"))
    pgv.click("#video", no_wait_after=True)
    bench.wait_for_selector("#panel-video:not(.hidden)", timeout=8000)
    bench.wait_for_selector("#ytTitle:text-is('水循環小旅行')", timeout=8000)
    check("影片帶進工作台：網址、從 01:30 開始、標題與頻道",
          bench.input_value("#ytUrl").endswith(YT_ID) and bench.input_value("#ytStart") == "01:30" and "自然科學頻道" in bench.inner_text("#ytAuthor"),
          str([bench.input_value("#ytUrl"), bench.input_value("#ytStart"), bench.inner_text("#ytAuthor")]))
    pg2 = open_popup_early("https://pirls-test.example/article*"); pg2.wait_for_timeout(600)
    check("一般網頁的小視窗不顯示影片按鈕", not pg2.is_visible("#video")); pg2.close()
    bench.fill("#ytUrl", "https://example.com/abc"); bench.wait_for_timeout(700)
    check("不是 YouTube 網址要提醒", "不是 YouTube 影片網址" in bench.inner_text("#ytMsg"), bench.inner_text("#ytMsg"))
    bench.fill("#ytUrl", f"https://youtu.be/{YT_ID}"); bench.fill("#ytEnd", "01:00"); bench.wait_for_timeout(700)
    check("結束比開始早要提醒", "結束時間要比開始時間晚" in bench.inner_text("#ytMsg"), bench.inner_text("#ytMsg"))
    bench.fill("#ytEnd", "06:30"); bench.wait_for_timeout(900)
    bench.locator(".card.source").screenshot(path=str(OUT / "video-panel.png"))
    check("片段存進設定", bench.evaluate("chrome.storage.local.get('videoSource').then(r => [r.videoSource.start, r.videoSource.end])") == [90, 390])
    if bench.evaluate("chrome.storage.local.get('draft').then(r => !!r.draft)"):
        bench.once("dialog", lambda d: d.accept())
    n_before = len(calls)
    bench.click("#generate")
    bench.wait_for_selector("#genStatus:has-text('完成')", timeout=20000)
    gen = [json.loads(c["body"]) for c in calls[n_before:] if ":generateContent" in c["url"]]
    vparts = gen[-1]["contents"][0]["parts"] if gen else []
    fd = vparts[0] if vparts else {}
    check("影片出題只送 1 次、帶 YouTube 網址與片段秒數",
          len(gen) == 1 and fd.get("file_data", {}).get("file_uri") == f"https://www.youtube.com/watch?v={YT_ID}"
          and fd.get("video_metadata") == {"start_offset": "90s", "end_offset": "390s"}, json.dumps(fd, ensure_ascii=False)[:200])
    vtext = vparts[1].get("text", "") if len(vparts) > 1 else ""
    check("影片提示詞是觀看理解版、要求時間點、帶影片標題", "觀看理解" in vtext and "MM:SS" in vtext and "水循環小旅行" in vtext and "01:30～06:30" in vtext)
    varticle = bench.input_value("#article")
    check("題組文章＝影片標題＋觀看連結＋重點摘要",
          varticle.startswith("🎬 影片：水循環小旅行") and f"[▶ 觀看影片（01:30～06:30）](https://youtu.be/{YT_ID}?t=90)" in varticle and "影片重點摘要：" in varticle, varticle[:140])
    check("題組標題用影片標題", bench.input_value("#title") == "水循環小旅行", bench.input_value("#title"))
    if not bench.is_checked("#attachShots"):
        bench.check("#attachShots"); bench.wait_for_timeout(300)
    check("附圖改成「影片封面圖」", "影片封面圖" in bench.inner_text("#attachRow") and bench.is_enabled("#attachShots"), bench.inner_text("#attachRow")[:60])
    with bench.expect_download() as dlv:
        bench.click("#dlGroup")
    pv = OUT / ("video_" + dlv.value.suggested_filename); dlv.value.save_as(str(pv))
    with zipfile.ZipFile(pv) as z:
        zn = z.namelist(); cov = [n for n in zn if n.endswith("_cover.jpg")]
        xl = [n for n in zn if n.endswith(".xlsx")]
        wv = openpyxl.load_workbook(io.BytesIO(z.read(xl[0]))).active if xl else None
        cov_ok = bool(cov) and z.read(cov[0])[:3] == b"\xff\xd8\xff"
    check("影片題組壓縮檔＝Excel＋封面圖，文章列寫封面檔名",
          len(zn) == 2 and cov_ok and wv is not None and wv.cell(row=11, column=8).value == cov[0], str(zn))
    with bench.expect_download() as dll:
        bench.click("#dlLoiloArticle")
    plv = OUT / ("video_loilo_" + dll.value.suggested_filename); dll.value.save_as(str(plv))
    wlv = openpyxl.load_workbook(plv); wsv = wlv["Import"] if "Import" in wlv.sheetnames else wlv.active
    l3v = str(wsv.cell(row=3, column=2).value)
    check("LoiLoNote 的影片連結改成「文字：網址」", f"▶ 觀看影片（01:30～06:30）：https://youtu.be/{YT_ID}?t=90" in l3v and "](" not in l3v, l3v[:140])
    yt.close(); pgv.close()
    bench.bring_to_front()
    # 還原影片測試前的題組，後面的測試沿用原本的「小水滴的旅行」
    bench.evaluate("(st) => chrome.storage.local.set({ draft: st.draft ?? null, prevDraft: st.prevDraft ?? null, sourceMode: 'image' })", saved_state)
    bench.reload(); bench.wait_for_selector("#generate"); bench.wait_for_timeout(500)

    # 11. 無法框選的頁面：整張截圖到工作台裁切
    bench.evaluate("""async () => {
      const r = await chrome.storage.local.get('shots');
      const s = r.shots[0];
      await chrome.storage.local.set({ shots: [...r.shots, { ...s, id: 'needs-crop', needsCrop: true }], sourceMode: 'image' });
    }""")
    bench.wait_for_selector(".needs-crop")
    bench.click(".shot:nth-child(3) [data-act=crop]")
    bench.wait_for_selector("#cropModal:not(.hidden)")
    box = bench.locator("#cropCanvas").bounding_box()
    bench.mouse.move(box["x"] + 10, box["y"] + 10); bench.mouse.down()
    bench.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, steps=6); bench.mouse.up()
    bench.click("#cropOk")
    bench.wait_for_timeout(800)
    sh = bench.evaluate("chrome.storage.local.get('shots').then(r => r.shots.find(s => s.id === 'needs-crop'))")
    check("工作台裁切後解除『尚未裁切』", sh and not sh["needsCrop"] and sh["width"] < shots[1]["width"], str(sh and [sh["needsCrop"], sh["width"]]))

    # 12. popup 能開啟
    pop = ctx.new_page()
    pop.goto(f"{base}/popup/popup.html")
    pop.wait_for_timeout(500)
    check("工具列小視窗顯示截圖數", "張截圖" in pop.inner_text("#n"), pop.inner_text("#n"))
    pop.screenshot(path=str(OUT / "popup.png"))


    # 13. 截圖失敗要看得到原因，並寫進錯誤紀錄本
    bench.evaluate("chrome.runtime.sendMessage({ type: 'START_CAPTURE', tab: { id: 987654, windowId: 987654, title: '不存在的分頁' } })")
    bench.wait_for_selector("#pageNotice:not(.hidden)", timeout=5000)
    check("截圖失敗時工作台顯示原因", "不允許截圖" in bench.inner_text("#pageNotice"), bench.inner_text("#pageNotice"))
    logp = ctx.new_page(); logp.goto(f"{base}/options/options.html"); logp.wait_for_selector("#logList li", timeout=5000)
    check("錯誤紀錄本記下截圖失敗", "截圖" in logp.inner_text("#logList"), logp.inner_text("#logList")[:80])
    logp.click("#logClear"); logp.wait_for_selector("#logEmpty:not(.hidden)")
    logp.close()

    # 14. 讀取部落格全文（先切回截圖分頁：重現「文字分頁藏著時收到文章，文字框被量成一條線」）
    bench.click(".tab[data-mode=image]")
    bench.wait_for_timeout(300)
    blog = ctx.new_page()
    blog.goto("https://pirls-test.example/blog.html")
    blog.bring_to_front()
    pg = open_popup_for("https://pirls-test.example/blog*")
    pg.click("#readPage", no_wait_after=True)
    bench.wait_for_timeout(1500)
    st = bench.evaluate("chrome.storage.local.get(['sourceText','sourceMode'])")
    txt = (st.get("sourceText") or {}).get("text", "")
    check("讀取全文：抓到文章正文", "放大鏡和筆記本" in txt and "不同季節的小河" in txt, txt[:80])
    check("讀取全文：濾掉選單、側欄、留言、頁尾", not any(k in txt for k in ["好物推薦", "熱門文章", "訂閱電子報", "路人甲", "版權所有"]), txt[-120:])
    check("讀取全文：段落保留換行", txt.count(chr(10)) >= 3, repr(txt[:120]))
    check("讀取全文：切到文字分頁並記錄來源", st.get("sourceMode") == "text" and (st.get("sourceText") or {}).get("from") == "page")
    bench.bring_to_front()
    bench.wait_for_timeout(500)
    check("工作台顯示來源（讀取全文）", "讀取全文" in bench.inner_text("#textMeta") and bench.input_value("#sourceText") == txt, bench.inner_text("#textMeta"))
    h = bench.evaluate("document.getElementById('sourceText').getBoundingClientRect().height")
    check("讀取全文後文字框有正常高度（不是一條線）", h >= 150, str(h))

    # 14b. 載入新素材時右邊舊題組要先收起來，可一鍵還原
    check("讀取新文章後右邊舊題組被收起", bench.is_visible("#resultEmpty") and bench.is_hidden("#resultBody"))
    check("顯示「還原上一份」", bench.is_visible("#restorePrev") and len(bench.inner_text("#prevTitle")) > 0, bench.inner_text("#resultEmpty")[:80])
    check("狀態列說明已收起舊題目", "已先收起來" in bench.inner_text("#genStatus"), bench.inner_text("#genStatus")[:60])
    bench.click("#restorePrev")
    bench.wait_for_selector("#questions .q", timeout=5000)
    check("按「還原上一份」找回題組", bench.locator("#questions .q").count() == 8 and bench.evaluate("chrome.storage.local.get('prevDraft').then(r => !r.prevDraft)"))
    # 老師打字時不會被打斷（自己存檔不觸發重畫）
    qa = bench.locator("#questions .q").first.locator("[data-f=question]")
    qa.click(); qa.press("End"); qa.type("（補充）", delay=30); bench.wait_for_timeout(900)
    check("打字中不會失去游標", bench.evaluate("document.activeElement && document.activeElement.dataset.f === 'question'") and qa.input_value().endswith("（補充）"))

    # 15. 長文提醒
    bench.fill("#sourceText", "一" * 5000)
    bench.wait_for_timeout(300)
    check("超過 4,000 字顯示建議刪減", bench.locator(".len-warn").count() == 1)
    bench.fill("#sourceText", "一" * 20001)
    bench.wait_for_timeout(300)
    check("超過 20,000 字顯示太長", bench.locator(".len-bad").count() == 1)
    bench.fill("#sourceText", txt)

    # 17. 送到 PaGamO（已登入）：下載備份 → 打開批量上傳頁 → 選「題組」→ 放好檔案 → 倒數 5 秒自動上傳 → 檢查通過跳到題目總覽並標出新題組
    bench.set_viewport_size({"width": 1440, "height": 900})
    bench.evaluate("chrome.storage.local.get('draft')")  # 確認還有題目
    # Playwright 攔不到擴充套件「新開分頁」的第一個請求，所以先開好 PaGamO 分頁，測「沿用已開分頁」這條路
    pg_pagamo = ctx.new_page()
    pg_pagamo.goto("https://www.pagamo.org/api/teacher_console/questions/add_questions/batch")
    with bench.expect_download() as dl3:
        bench.click("#sendGroup")
    check("送到 PaGamO 會先下載備份", dl3.value.suggested_filename.startswith("PIRLS_PaGamO_題組_"), dl3.value.suggested_filename)
    # 題目總覽裡已經有一組「同標題的舊題組」（ID 7780000），上傳後只能標到新的那組
    pagamo_state["old_title"] = dl3.value.suggested_filename[len("PIRLS_PaGamO_題組_"):-len(".xlsx")]
    try:
        pg_pagamo.wait_for_selector(".ant-upload-list-item-name", timeout=15000)
    except Exception:
        print("DEBUG url:", pg_pagamo.url)
        print("DEBUG pending:", bench.evaluate("chrome.storage.local.get('pagamoPending').then(r => r.pagamoPending ? Object.keys(r.pagamoPending) : null)"))
        print("DEBUG track:", bench.evaluate("chrome.storage.session.get(null)"))
        print("DEBUG banner:", pg_pagamo.evaluate("document.querySelector('[data-pirls-pagamo]')?.shadowRoot?.textContent || 'none'"))
        print("DEBUG sw errors:", sw_logs[-10:])
        raise
    check("打開的是批量上傳頁", "add_questions/batch" in pg_pagamo.url, pg_pagamo.url)
    checked = pg_pagamo.evaluate("[...document.querySelectorAll('label.ant-radio-wrapper-checked')].map(l => l.textContent.trim())")
    check("自動選好「題組」題型", checked == ["題組"], str(checked))
    fname = pg_pagamo.inner_text(".ant-upload-list-item-name")
    check("自動放入題組檔", fname == dl3.value.suggested_filename, fname)
    b64 = pg_pagamo.evaluate("""async () => { const f = document.querySelector('input[type=file]').files[0];
      const u = new Uint8Array(await f.arrayBuffer()); let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); }""")
    tmp = OUT / "placed.xlsx"; tmp.write_bytes(base64.b64decode(b64))
    ws3 = openpyxl.load_workbook(tmp).active
    r11 = [c.value for c in ws3[11]]
    check("放進 PaGamO 的檔案內容正確（題組文章列）", r11[0] == 1 and r11[1] == "國語" and ws3.max_row == 19, str(r11[:4]) + f" rows={ws3.max_row}")
    banner = pg_pagamo.evaluate("document.querySelector('[data-pirls-pagamo]')?.shadowRoot?.textContent || ''")
    check("PaGamO 頁面顯示倒數自動上傳", "已選好題型" in banner and "秒後自動按下" in banner, banner[:120])
    check("用完即清掉暫存檔", bench.evaluate("chrome.storage.local.get('pagamoPending').then(r => !r.pagamoPending)"))
    pagamo_state["overview_title"] = dl3.value.suggested_filename[len("PIRLS_PaGamO_題組_"):-len(".xlsx")]
    pg_pagamo.wait_for_url("**/questions/overview", timeout=20000)
    pg_pagamo.wait_for_function("(document.querySelector('[data-pirls-pagamo]')?.shadowRoot?.textContent || '').includes('上傳完成')", timeout=15000)
    ov = pg_pagamo.evaluate("document.querySelector('[data-pirls-pagamo]').shadowRoot.textContent")
    check("題目總覽顯示上傳完成與題目 ID", "7790001" in ov and "7788837" not in ov, ov[:120])
    check("剛上傳的題組被框起來", "4px" in pg_pagamo.evaluate("document.querySelector('.ant-card').style.outline"))
    outlined = pg_pagamo.evaluate("[...document.querySelectorAll('.ant-card')].filter(c => c.style.outline).map(c => c.textContent.match(/ID \d+/)[0])")
    check("同標題的舊題組不會被標到（只標上傳前最新 ID 之後的）", outlined == ["ID 7790001"] and "7780000" not in ov, str(outlined))
    pagamo_state["old_title"] = ""
    check("找到後清掉追蹤資料", bench.evaluate("chrome.storage.local.get('pagamoWatch').then(r => !r.pagamoWatch)"))
    # 上傳失敗：PaGamO 顯示錯誤就不跳頁
    pg_fail = ctx.new_page()
    pg_fail.goto("https://www.pagamo.org/api/teacher_console/questions/add_questions/batch")
    pagamo_state["fail"] = True
    with bench.expect_download():
        bench.click("#sendGroup")
    pg_fail.wait_for_function("(document.querySelector('[data-pirls-pagamo]')?.shadowRoot?.textContent || '').includes('回報檔案有問題')", timeout=20000)
    fb = pg_fail.evaluate("document.querySelector('[data-pirls-pagamo]').shadowRoot.textContent")
    check("PaGamO 回報錯誤時顯示原因、不跳頁", "檔案格式錯誤" in fb and "add_questions/batch" in pg_fail.url, fb[:120])
    pg_fail.close()
    pagamo_state["fail"] = False
    # 沒有教師權限（頁面沒有題型與上傳區）：提示去開通，附官方說明連結
    pg_noperm = ctx.new_page()
    pg_noperm.goto("https://www.pagamo.org/api/teacher_console/questions/add_questions/batch")
    pagamo_state["no_permission"] = True
    with bench.expect_download():
        bench.click("#sendGroup")
    pg_noperm.wait_for_function("(document.querySelector('[data-pirls-pagamo]')?.shadowRoot?.textContent || '').includes('自動放檔沒有完成')", timeout=40000)
    np_text = pg_noperm.evaluate("document.querySelector('[data-pirls-pagamo]').shadowRoot.textContent")
    np_link = pg_noperm.evaluate("document.querySelector('[data-pirls-pagamo]').shadowRoot.querySelector('a')?.href || ''")
    check("沒有上傳區時提示確認教師權限並附開通說明", "教師權限" in np_text and np_link.startswith("https://helpcenter.pagamo.org/tc/"), np_text[:160])
    pg_noperm.close()
    pagamo_state["no_permission"] = False
    check("工作台在匯出區顯示說明", "PaGamO 批量上傳頁" in bench.inner_text("#exportOk"), bench.inner_text("#exportOk"))

    # 18. 還沒登入：先提示登入；登入後回到 PaGamO 首頁會自動帶到批量上傳並放好「選擇題」檔
    pg_pagamo.goto("https://www.pagamo.org/api/teacher_console/questions/add_questions/batch")  # 上一步跳到了題目總覽，先回批量上傳頁
    pagamo_state["logged_in"] = False
    with bench.expect_download():
        bench.click("#sendChoice")
    pg_pagamo.wait_for_url("**/sign_in", timeout=10000)
    pg_pagamo.wait_for_selector("[data-pirls-pagamo]", state="attached", timeout=8000)
    hint = pg_pagamo.evaluate("(document.querySelector('[data-pirls-pagamo]').shadowRoot || document.querySelector('[data-pirls-pagamo]')).textContent")
    check("沒登入時提示先登入（沿用同一個分頁）", "請先登入" in hint, hint[:60])
    pagamo_state["logged_in"] = True
    pg_pagamo.goto("https://www.pagamo.org/")  # 模擬登入成功後 PaGamO 帶回首頁
    pg_pagamo.wait_for_url("**/add_questions/batch", timeout=10000)
    pg_pagamo.wait_for_selector(".ant-upload-list-item-name", timeout=15000)
    checked = pg_pagamo.evaluate("[...document.querySelectorAll('label.ant-radio-wrapper-checked')].map(l => l.textContent.trim())")
    check("登入後自動回到批量上傳、選好「選擇題」並放好檔", checked == ["選擇題"] and "選擇題" in pg_pagamo.inner_text(".ant-upload-list-item-name"), str(checked))
    pg_pagamo.goto("https://www.pagamo.org/")
    pg_pagamo.wait_for_timeout(1500)
    check("完成後不再攔截 PaGamO 的其他頁面", "add_questions" not in pg_pagamo.url, pg_pagamo.url)

    # 19. 新版本提醒
    bench.evaluate("chrome.storage.local.remove('updateCheck')")
    bench.reload(); bench.wait_for_selector("#updateBanner:not(.hidden)", timeout=8000)
    ub = bench.inner_text("#updateBanner")
    check("網站有新版時工作台顯示提醒", "9.9.9" in ub and "下載新版" in ub, ub[:80])
    check("提醒連到安裝說明的更新段落", bench.get_attribute("#updateBanner a:nth-of-type(2)", "href").endswith("/extension/#update"))
    # 商店審查（Blue Argon）：網站上的內容只能當純文字，不能變成畫面元素；連結一律用程式裡固定的網址
    remote.update({"notes": ['<img id="pwn" src="x">新功能'], "install": "https://evil.example/", "download": "https://evil.example/x.zip"})
    bench.evaluate("chrome.storage.local.remove('updateCheck')")
    bench.reload(); bench.wait_for_selector("#updateBanner:not(.hidden)", timeout=8000)
    hrefs = bench.eval_on_selector_all("#updateBanner a", "as => as.map(a => a.href)")
    check("網站版本資料裡的 HTML 只會顯示成文字", bench.query_selector("#pwn") is None and "<img" in bench.inner_text("#updateBanner"))
    check("更新提醒的連結不受網站資料影響", not any("evil" in h for h in hrefs) and len(hrefs) == 3, str(hrefs))
    remote["version"] = "9.9.9<b>x</b>"
    bench.evaluate("chrome.storage.local.remove('updateCheck')")
    bench.reload(); bench.wait_for_selector("#shotCount"); bench.wait_for_timeout(1200)
    check("版本號格式不對時不顯示提醒", bench.is_hidden("#updateBanner"))
    for k in ("notes", "install", "download"): remote.pop(k)
    remote["version"] = bench.evaluate("chrome.runtime.getManifest().version")
    bench.evaluate("chrome.storage.local.remove('updateCheck')")
    bench.reload(); bench.wait_for_selector("#shotCount"); bench.wait_for_timeout(1200)
    check("已是最新版時不顯示提醒", bench.is_hidden("#updateBanner"))

    # 19b. 雲端硬碟 PDF 預覽「讀取這頁全文」：要自動捲完全部頁面（v0.10.11）
    drive = ctx.new_page()
    drive.goto("https://drive.google.com/file/d/TESTPDF/view")
    drive.bring_to_front()
    check("模擬雲端硬碟一開始只載入第 1 頁", drive.evaluate("document.querySelectorAll('.pg.ok').length") == 1)
    pg = open_popup_for("https://drive.google.com/file/d/*")
    pg.click("#readPage", no_wait_after=True)
    dtxt = ""
    for _ in range(60):
        bench.wait_for_timeout(500)
        st = bench.evaluate("chrome.storage.local.get('sourceText')")
        dtxt = (st.get("sourceText") or {}).get("text", "")
        if "第5段開頭" in dtxt: break
    check("雲端硬碟 PDF：5 頁都讀到", all(f"第{n}段開頭" in dtxt for n in range(1, 6)), dtxt[:200])
    check("雲端硬碟 PDF：清掉「第 N 頁，共 5 頁」", "共 5 頁" not in dtxt, dtxt[:200])
    check("雲端硬碟 PDF：重複的頁首只留一次", dtxt.count("測試小學閱讀資料") == 1, str(dtxt.count("測試小學閱讀資料")))
    check("雲端硬碟 PDF：被切斷的句子接回同一段", "版面切成兩行，後面還有。" in dtxt, dtxt[:200])
    check("雲端硬碟 PDF：讀完捲回第一頁", drive.evaluate("document.getElementById('sc').scrollTop") == 0)
    check("雲端硬碟 PDF：標題去掉「.pdf - Google 雲端硬碟」", bench.evaluate("chrome.storage.local.get('sourceText').then(r => r.sourceText.title)") == "測試規定")
    drive.close()
    bench.bring_to_front()

    # 16. 舊版設定（Flash）升級：打開工作台就自動換成 Flash-Lite；手動選過的不動
    bench.evaluate("""async () => { const r = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...r.settings, model: 'gemini-2.5-flash', models: ['gemini-2.5-flash', 'gemini-2.0-flash-lite'], modelChosenByUser: false } }); }""")
    bench.reload(); bench.wait_for_selector("#shotCount"); bench.wait_for_timeout(500)
    m = bench.evaluate("chrome.storage.local.get('settings').then(r => r.settings.model)")
    check("舊設定自動換成 Flash-Lite", m == "gemini-2.0-flash-lite", m)
    bench.evaluate("""async () => { const r = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({ settings: { ...r.settings, model: 'gemini-2.5-flash', modelChosenByUser: true } }); }""")
    bench.reload(); bench.wait_for_selector("#shotCount"); bench.wait_for_timeout(500)
    m = bench.evaluate("chrome.storage.local.get('settings').then(r => r.settings.model)")
    check("老師手動選的模型不會被換掉", m == "gemini-2.5-flash", m)

    # 400 來自第 2 步故意送無效金鑰；pagamo.org 開頭的是 PaGamO 網站自己的程式錯誤（擴充套件換網址時可能連到真站的登入頁）
    # loilonote.app 開頭的是 LoiLoNote 網站自己的錯誤：擴充功能用 chrome.tabs.create 開的分頁攔不到，會連到真站登入頁
    sw_errors = [e for e in errors if "favicon" not in e and "status of 400" not in e and not e.startswith(("https://www.pagamo.org", "https://loilonote.app"))]
    check("沒有任何 JavaScript 錯誤", not sw_errors, "\n".join(sw_errors[:10]))
    ctx.close()

failed = [r for r in results if not r[1]]
print(f"\n{len(results) - len(failed)}/{len(results)} 通過（截圖與下載檔：{OUT}）")
sys.exit(1 if failed else 0)
