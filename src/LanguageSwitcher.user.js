// ==UserScript==
// @name         中、英文網頁切換器
// @version      1.21.1
// @description  按下 alt+s 快速鍵就會自動將目前網頁切換至中文版或英文版
// @license      MIT
// @homepage     https://blog.miniasp.com/
// @homepageURL  https://blog.miniasp.com/
// @website      https://www.facebook.com/will.fans
// @source       https://github.com/doggy8088/TampermonkeyUserscripts/raw/main/src/LanguageSwitcher.user.js
// @namespace    https://github.com/doggy8088/TampermonkeyUserscripts/raw/main/src/LanguageSwitcher.user.js
// @author       Will Huang
// @match        *://*/*
// @grant        none
// ==/UserScript==

// 整體架構（由上而下閱讀即可）：
//   1. 快捷鍵判斷：什麼情況下的 Alt+S 才算數
//   2. 共用小工具：取網址、改路徑、判斷語系代碼
//   3. 網址對應表 URL_MAPPINGS：「官網 <-> 中文鏡像站」這類純網址改寫，新增網站通常只要在這裡加一行
//   4. 需要特殊邏輯的規則：操作頁面 DOM（Wikipedia、Antigravity 子網域、Gmail）或依路徑語系切換（Mozilla、Microsoft…）
//   5. RULES：所有規則的執行順序，第一個回傳 true 的規則勝出
//   6. keydown 事件掛載
//
// 規則的共同約定：每條規則都是「無參數、回傳 boolean」的函式。
//   - 回傳 true：這條規則已經接手（已導向或已點擊），後面的規則不再執行，並取消瀏覽器的預設行為
//   - 回傳 false：這頁不歸我管，交給下一條規則；全部都是 false 時維持瀏覽器原本的 Alt+S 行為

(function () {
    'use strict';

    // =====================================================================
    // 1. 快捷鍵判斷
    // =====================================================================

    // 真偵測 Alt+S：用 ev.code（實體按鍵位置）而不是 ev.key，
    // 因為 macOS 上 Option+S 的 ev.key 是「ß」，用 ev.key 會永遠比對不到。
    const isAltS = (ev) => ev.altKey && ev.code === 'KeyS';

    // 排除輸入元件與可編輯區域（contenteditable）：macOS 上 Option+S 會輸入「ß」，在 Notion、Gmail 撰寫視窗、
    // 各種富文字編輯器中打字時，舊版會直接把頁面導走，尚未儲存的內容就此遺失。
    // isContentEditable 只在按下 Alt+S 時對單一元素讀取一次，成本可以忽略。
    const isExcludedTarget = (el) =>
        /^(?:input|select|textarea|button)$/i.test(el?.nodeName || '') || el?.isContentEditable === true;

    // 取得事件真正的目標元素
    // 設計意圖：事件從 Shadow DOM 冒泡到 document 時，ev.target 會被「重新指定」為宿主元素，
    // 導致 Web Components 裡的 <input> 看起來不像輸入框；composedPath()[0] 才是實際接收按鍵的元素。
    const getEventTarget = (ev) => (typeof ev.composedPath === 'function' && ev.composedPath()[0]) || ev.target;

    // =====================================================================
    // 2. 共用小工具
    // =====================================================================

    const getHostname = () => location.hostname.toLowerCase();

    // 「基礎網址」＝ 去掉 query string 與 hash 的網址，例如 https://vuejs.org/guide/intro.html
    // 網址對應表只拿基礎網址來比對與改寫，query string 與 hash 之後再原樣接回去，
    // 這樣切換語系後仍會停在同一個段落（#hash），搜尋參數也不會遺失。
    const getBaseUrl = () => location.href.split(/[?#]/)[0];

    // 用 regex 改寫目前的路徑（location.pathname）；沒有命中就回傳 false，方便用 || 串接多個候選改寫。
    // 刻意使用原生的 location.pathname setter（而不是自己組完整網址），query string 與 hash 會由瀏覽器自動保留。
    const replacePath = (regex, replacement) => {
        const path = location.pathname;
        if (!regex.test(path)) return false;
        location.pathname = path.replace(regex, replacement);
        return true;
    };

    // 判斷語系代碼（例如 hl=en-US、data-synced-value=zh-TW）是英文還是中文。
    // 允許 en、en-US、en_US 這幾種寫法；空值或 null 一律視為「不是」。
    const isEnglishCode = (code) => /^en(\b|[-_])/i.test(code || '');
    const isChineseCode = (code) => /^zh(\b|[-_])/i.test(code || '');

    // =====================================================================
    // 3. 網址對應表（官網 <-> 中文鏡像站）
    // =====================================================================
    //
    // 對應表只做一件事：「比對基礎網址 -> 改寫成另一個網址」，再把 query string 與 hash 接回去。
    // 由上往下比對，第一筆命中的就採用，所以「比較特定的規則要放在比較一般的規則前面」。
    //
    // 有三種寫法，依需求由簡到繁選用：
    //   - twoWay(a, b)：雙向鏡像，a <-> b 互換（最常見）
    //   - oneWay(a, b)：只有 a -> b 一個方向（例如舊網域、簡體中文站只導回英文官網，不反向導過去）
    //   - rewrite(regex, to)：前兩者表達不了的特例（強制換協定、改副檔名、只比對首頁…）
    //
    // twoWay / oneWay 的參數是「網域 + 路徑開頭」，不含 http(s):// 也不必加結尾的「/」，
    // 例如 'doc.rust-lang.org/stable/book'。它們產生的 regex 有兩端的邊界：
    //   - 開頭錨定在 http(s):// 之後（並保留原本的 http/https）
    //   - 結尾必須接著「/」或網址結束，所以 'dart.dev' 不會命中 dart.devtools.com，
    //     'openai-agents-python' 也不會命中 openai-agents-python-foo
    // 錨定是刻意的設計，避免兩個在舊版踩過的坑：
    //   - 子字串誤判：舊版用 /vuejs\.org/ 這種沒錨定的 regex，「cn.vuejs.org」本身就包含「vuejs.org」，
    //     規則順序一錯就會被換成「cn.cn.vuejs.org」；現在 'vuejs.org' 只會命中網域剛好是 vuejs.org 的網址，
    //     cn.vuejs.org 不會再誤中，順序不再是地雷。代價是子網域要明確列出（見 Vue 2 的 v2.vuejs.org）。
    //   - 網址其他部分誤判：舊版用 indexOf('//dart.dev/') 檢查「整個網址」，
    //     連 https://www.google.com/url?q=https://dart.dev/x 這種只是在參數裡提到該網域的頁面都會被改掉網域。

    const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const rewrite = (from, to) => ({ from, to });

    const oneWay = (fromPrefix, toPrefix) =>
        rewrite(new RegExp('^(https?://)' + escapeRegExp(fromPrefix) + '(?=/|$)', 'i'), '$1' + toPrefix);

    const twoWay = (a, b) => [oneWay(a, b), oneWay(b, a)];

    // GitHub 上「原始 repo <-> 我翻譯的 fork」的固定模式：
    //   - repo 首頁（或 /tree/<預設分支>）互相導向對方的首頁
    //   - /blob/<分支>/ 底下的檔案頁面互換，路徑保持不變
    // 例如 github.com/github/spec-kit/blob/main/README.md <-> github.com/doggy8088/spec-kit/blob/zh-tw/README.md
    const githubTranslationFork = ({ upstream, upstreamBranch, fork, forkBranch }) => {
        const repoHome = (repo, branch) =>
            new RegExp(`^https?://github\\.com/${escapeRegExp(repo)}(?:/tree/${escapeRegExp(branch)})?/?$`, 'i');
        return [
            rewrite(repoHome(upstream, upstreamBranch), `https://github.com/${fork}/tree/${forkBranch}/`),
            rewrite(repoHome(fork, forkBranch), `https://github.com/${upstream}/tree/${upstreamBranch}/`),
            twoWay(`github.com/${upstream}/blob/${upstreamBranch}`, `github.com/${fork}/blob/${forkBranch}`),
        ];
    };

    const URL_MAPPINGS = [
        // Bootstrap
        // 3.3 版：英文官網 <-> bootcss 中文版（路徑結構相同）
        // 歷史：舊版手寫 regex 時，取代字串漏了開頭的「//」，產生「https:v3.bootcss.com/...」，瀏覽器把它當相對路徑，
        // 導到「https://getbootstrap.com/docs/3.3/v3.bootcss.com/...」這種不存在的頁面。
        // 現在由 oneWay/twoWay 統一組出「協定 + // + 網域」，這類錯誤不會再發生。
        twoWay('getbootstrap.com/docs/3.3', 'v3.bootcss.com'),
        // 官網首頁沒有對應的版本路徑，直接導到 Bootstrap 5 中文版首頁
        rewrite(/^https?:\/\/getbootstrap\.com\/$/i, 'https://bootstrap5.hexschool.com/'),
        // 六角學院的 4.x / 5.x 中文版 -> 英文官網（路徑相同，只換網域）
        oneWay('bootstrap.hexschool.com', 'getbootstrap.com'),
        oneWay('bootstrap5.hexschool.com', 'getbootstrap.com'),
        // 英文官網 4.x / 5.x -> 中文版：任何 4.x / 5.x 都導到中文版的 4.2 / 5.1（中文版對應的版本）。
        // 目標網址固定為 http:// 是沿用舊版行為，原因未記錄。
        rewrite(/^https?:\/\/getbootstrap\.com\/docs\/4\.\d/i, 'http://bootstrap.hexschool.com/docs/4.2'),
        rewrite(/^https?:\/\/getbootstrap\.com\/docs\/5\.\d/i, 'http://bootstrap5.hexschool.com/docs/5.1'),

        // Rust Book
        twoWay('doc.rust-lang.org/stable/book', 'rust-lang.tw/book-tw'),

        // AutoHotkey
        twoWay('www.autohotkey.com/docs', 'wyagd001.github.io/zh-cn/docs'),

        // Angular
        // angular.dev <-> dev.angular.tw 是現行版本的雙向鏡像；
        // 舊網域 angular.io 導到新的中文站 dev.angular.tw，舊中文站 angular.tw 則導回 angular.io（皆為單向）
        twoWay('angular.dev', 'dev.angular.tw'),
        oneWay('angular.io', 'dev.angular.tw'),
        oneWay('angular.tw', 'angular.io'),

        // Angular Material
        twoWay('material.angular.io', 'material.angular.tw'),

        // Playwright
        twoWay('playwright.dev', 'playwright.tw'),

        // jQuery API（往中文站的方向固定為 http://，沿用舊版行為，原因未記錄）
        oneWay('www.jquery123.com', 'api.jquery.com'),
        rewrite(/^https?:\/\/api\.jquery\.com\//i, 'http://www.jquery123.com/'),

        // RxJS（新版文件）
        twoWay('rxjs.dev', 'rxjs.angular.tw'),

        // ReactiveX RxJS 5（舊版文件）
        // 中文站首頁特例導向英文版手冊首頁（manual/index.html）；其餘頁面路徑相同。
        // 往英文站的方向固定為 http://，沿用舊版行為，原因未記錄。
        oneWay('reactivex.io/rxjs', 'cn.rx.js.org'),
        rewrite(/^https?:\/\/cn\.rx\.js\.org\/$/i, 'http://reactivex.io/rxjs/manual/index.html'),
        rewrite(/^https?:\/\/cn\.rx\.js\.org\//i, 'http://reactivex.io/rxjs/'),

        // Vue.js（Vue 3 與 Vue 2 文件各自有中文站）
        // 舊版用沒錨定的 /vuejs\.org/ 比對，曾因為「cn.vuejs.org 包含 vuejs.org」而產生 cn.cn.vuejs.org；
        // 現在 twoWay 會錨定網域，兩個方向的先後順序已經無所謂。
        twoWay('vuejs.org', 'cn.vuejs.org'),
        twoWay('v2.vuejs.org', 'v2.cn.vuejs.org'),

        // Dart：英文官網 <-> 正體中文鏡像站；簡體中文站 dart.cn 只導回英文官網
        twoWay('dart.dev', 'dart.tw.gh.miniasp.com'),
        oneWay('dart.cn', 'dart.dev'),

        // Flutter：英文官網 <-> 正體中文站；簡體中文站 flutter.cn 只導回英文官網
        twoWay('docs.flutter.dev', 'flutter.tw'),
        oneWay('flutter.cn', 'flutter.dev'),

        // JHipster
        twoWay('www.jhipster.tech', 'jhipster.gh.miniasp.com'),

        // VS Code
        // 注意：這筆一定要在 microsoftRule 之前被處理（目前對應表整體就排在它之前），
        // 因為 microsoftRule 也會攔截 *.visualstudio.com，順序反過來 VS Code 文件就不會切到中文鏡像站。
        twoWay('code.visualstudio.com', 'vscode.dev.org.tw'),

        // Google Gemini CLI 文件（GitHub 上的 .md <-> 中文鏡像站的 .html）
        // 例如 https://github.com/google-gemini/gemini-cli/blob/main/docs/Uninstall.md
        //   <-> https://gemini-cli.gh.miniasp.com/Uninstall.html
        rewrite(/^https?:\/\/github\.com\/google-gemini\/gemini-cli\/blob\/main\/docs\/(.+?)\.md$/i, 'https://gemini-cli.gh.miniasp.com/$1.html'),
        rewrite(/^https?:\/\/gemini-cli\.gh\.miniasp\.com\/(.+?)\.html$/i, 'https://github.com/google-gemini/gemini-cli/blob/main/docs/$1.md'),

        // OpenAI Agents Python 文件（英文 <-> 中文鏡像，同樣是 GitHub Pages，只差帳號）
        twoWay('openai.github.io/openai-agents-python', 'doggy8088.github.io/openai-agents-python'),

        // GitHub spec-kit、copilot-cli（原始 repo <-> 翻譯 fork 的 zh-tw 分支）
        githubTranslationFork({ upstream: 'github/spec-kit', upstreamBranch: 'main', fork: 'doggy8088/spec-kit', forkBranch: 'zh-tw' }),
        githubTranslationFork({ upstream: 'github/copilot-cli', upstreamBranch: 'main', fork: 'doggy8088/copilot-cli', forkBranch: 'zh-tw' }),

        // Google Antigravity（英文官網 <-> 正體中文鏡像站）
        // https://antigravity.google/docs/xxx/ <-> https://antigravity.gh.miniasp.com/docs/xxx/
        // 設計意圖：官網自己的語言切換只存在用戶端、URL 不會變，切換後的頁面無法分享；鏡像站則是
        // 整站的正體中文版，路徑結構與官網完全相同（實測 /、/pricing/、/docs/customization-discovery/ 兩邊都存在），
        // 所以只換網域即可，path、query string、hash 都會原樣保留。
        // 因為 twoWay 錨定網域，這筆只會命中主網域本身：
        //   - 不會誤撞 www.antigravity.google（官網載入後會自己導回主網域）
        //   - 也不會誤撞 *.antigravity.google 子網域（那些交給 antigravitySubdomainRule 操作語言選單）
        twoWay('antigravity.google', 'antigravity.gh.miniasp.com'),
    ].flat(Infinity);

    const urlMappingRule = () => {
        const baseUrl = getBaseUrl();
        const mapping = URL_MAPPINGS.find(({ from }) => from.test(baseUrl));
        if (!mapping) return false;
        location.href = baseUrl.replace(mapping.from, mapping.to) + location.search + location.hash;
        return true;
    };

    // =====================================================================
    // 4. 需要特殊邏輯的規則
    // =====================================================================

    // ---------- Wikipedia：點擊頁面上的跨語言連結 ----------
    // 中英文條目的標題不同（不能只換網域），只能使用頁面提供的「其他語言」連結。
    // 優先找側欄 #p-lang 裡的連結；找不到時改為打開語言選單（#p-lang-btn-checkbox），
    // 每 50ms 檢查一次 .uls-language-list 是否出現（最多約 5 秒），出現後關閉選單並點擊目標語言。
    const switchWikipediaLang = (toLang) => {
        const sidebarLink = document.querySelector('#p-lang')?.querySelector(`a[hreflang="${toLang}"]`);
        if (sidebarLink) {
            sidebarLink.click();
            return true;
        }

        const langMenuToggle = document.querySelector('#p-lang-btn-checkbox');
        if (!langMenuToggle) return false;

        langMenuToggle.click();
        let attempts = 0;
        const timer = setInterval(() => {
            if (document.querySelector('.uls-language-list')) {
                clearInterval(timer);
                langMenuToggle.click();
                // 關閉選單後要「重新查詢」清單：若關閉時清單被移出 DOM，留著舊參照去 click() 不會觸發導向
                document.querySelector('.uls-language-list')?.querySelector(`a[hreflang="${toLang}"]`)?.click();
            } else if (attempts++ > 100) {
                clearInterval(timer);
            }
        }, 50);
        return true;
    };

    const wikipediaRule = () => {
        const host = getHostname();
        if (host === 'zh.wikipedia.org') return switchWikipediaLang('en');
        if (host === 'en.wikipedia.org') return switchWikipediaLang('zh');
        return false;
    };

    // ---------- Google Antigravity 文件站的「子網域」（*.antigravity.google）：操作語言選單 ----------
    // 設計意圖：這個站的語言「不在網址裡」（沒有 /zh-tw/ 路徑，也沒有 ?hl= 參數），
    // 切換語言後 URL 完全不變，所以沒辦法像其他站一樣改寫網址，只能操作右上角的語言選單。
    // 選單元件的實作細節（實測 https://antigravity.google/docs/customization-discovery/）：
    //   - 容器：[data-language-selector]，目前語言同步在 data-synced-value（例如 zh-TW、en-US）
    //   - 選項：<button data-custom-select-option="zh-TW">，在選單「關閉」時就已存在於 DOM，
    //     直接 click() 即可切換，不必先展開選單，也就不用處理展開動畫或等待時機
    // 切換規則：目前是中文（zh-*）就切到 en-US，其餘（英文或其他語言）一律切到 zh-TW，
    // 讓 Alt+S 永遠在「繁體中文 <-> 英文」之間來回。
    // 找不到選單（頁面尚未載入完成、或行銷頁沒有選單）就回傳 false，讓後面的規則照常接手，
    // 避免吃掉按鍵卻什麼事都沒發生。
    // 為什麼只處理子網域、刻意放掉主網域 antigravity.google：
    //   主網域現在有一個路徑結構完全相同的正體中文鏡像站（antigravity.gh.miniasp.com），
    //   Alt+S 改為直接在「官網 <-> 鏡像站」之間導向（見 URL_MAPPINGS 的 Antigravity 規則）。
    //   好處是切換後 URL 會跟著變，可以分享、可以加書籤；頁面內選單切換後網址完全不變，辦不到。
    const antigravitySubdomainRule = () => {
        if (!getHostname().endsWith('.antigravity.google')) return false;

        const selector = document.querySelector('[data-language-selector]');
        if (!selector) return false;

        // data-synced-value 是選單自己維護的狀態；萬一改版拿掉，退而求其次看 <html lang>
        const current = selector.dataset.syncedValue || document.documentElement.lang || '';
        const target = isChineseCode(current) ? 'en-US' : 'zh-TW';

        const option = selector.querySelector(`[data-custom-select-option="${target}"]`);
        if (!option) return false;

        option.click();
        return true;
    };

    // ---------- Google 系列網站：切換 ?hl= 參數 ----------
    // 各站接受的語系代碼寫法不同（google.com 要 zh-Hant，其他站要 zh-tw），所以每個站各自設定。
    // 切換邏輯：目前是英文就切中文，其餘情況（沒有 hl、中文、其他語言）一律切回英文。
    // 比對用 includes，因此 www.google.com、news.google.com 等子網域都算在內。
    const GOOGLE_HL_SITES = [
        { host: 'google.com', en: 'en-us', zh: 'zh-Hant' },
        { host: 'developer.chrome.com', en: 'en', zh: 'zh-tw' },
        { host: 'ai.google.dev', en: 'en', zh: 'zh-tw' },
    ];

    const googleHlRule = () => {
        const host = getHostname();
        // Gmail 不走 hl 切換，交給下面的 gmailTranslateRule 處理「翻譯郵件」
        if (host === 'mail.google.com') return false;

        const site = GOOGLE_HL_SITES.find((s) => host.includes(s.host));
        if (!site) return false;

        const url = new URL(location.href);
        url.searchParams.set('hl', isEnglishCode(url.searchParams.get('hl')) ? site.zh : site.en);
        location.href = url.toString();
        return true;
    };

    // ---------- Gmail：點擊「翻譯郵件／檢視原始郵件」 ----------
    // Gmail 沒有中英文版網址可切，這裡把 Alt+S 當成「翻譯郵件」與「檢視原始郵件」之間的切換鍵。
    // 只比對繁體中文介面的按鈕文字；在 Gmail 內不論有沒有找到按鈕都回傳 true，避免 Alt+S 落到其他規則。
    const GMAIL_TRANSLATE_LABELS = new Set(['翻譯郵件', '檢視原始郵件', '檢視經過翻譯的郵件']);

    const gmailTranslateRule = () => {
        if (getHostname() !== 'mail.google.com') return false;
        const button = Array.from(document.querySelectorAll('div')).find((div) => GMAIL_TRANSLATE_LABELS.has(div.innerText));
        button?.click();
        return true;
    };

    // ---------- 語系放在路徑開頭的網站 ----------
    // 這些網站的網址長得像 /en-US/docs/...、/zh-tw/docs/...，切換語系就是改寫路徑第一段。
    // 每條規則都用 replacePath() 依序嘗試候選改寫，第一個命中的生效；全部沒命中就回傳 false，
    // 不攔截 Alt+S（舊版在這種情況會把同一個路徑再設定一次，等於無意義地重新載入頁面）。

    // MDN 等 mozilla.org 網站：/en、/en-US -> /zh-tw；其他語系（/zh-TW、/de…）-> /en-us
    const mozillaRule = () => {
        if (!getHostname().includes('mozilla.org')) return false;
        return replacePath(/^\/en(-\w\w)?\//i, '/zh-tw/')
            || replacePath(/^\/\w\w(-\w\w)?\//i, '/en-us/');
    };

    // Facebook：用 ?locale= 參數切換（會清掉原本的其他 query string）
    // 沒有 locale 或目前是 zh_TW -> en_US；其餘 -> zh_TW
    const facebookRule = () => {
        if (!getHostname().includes('.facebook.com')) return false;
        const isChineseOrDefault = location.search === '' || location.search === '?locale=zh_TW';
        location.search = isChineseOrDefault ? '?locale=en_US' : '?locale=zh_TW';
        return true;
    };

    // Kubernetes：英文版沒有語系前綴，中文版只有簡體（/zh-cn/）
    const kubernetesRule = () => {
        if (!getHostname().includes('kubernetes.io')) return false;
        return replacePath(/^\/zh-cn\//i, '/')
            || replacePath(/^/, '/zh-cn');
    };

    // Microsoft 系列網站（learn.microsoft.com、office.com、*.visualstudio.com…）
    const microsoftRule = () => {
        const host = getHostname();
        const isMicrosoftSite = ['microsoft.com', 'office.com', 'visualstudio.com'].some((d) => host.includes(d));
        if (!isMicrosoftSite) return false;

        // 舊式 KB 文章網址把語系放在「最後」：/kb/123456/en-us
        //   /kb/123456（沒有語系）-> /kb/123456/en-us
        //   /kb/123456/en、/en-xx -> /kb/123456/zh-tw
        //   /kb/123456/xx、/xx-yy -> /kb/123456/en-us
        if (host.includes('support.microsoft.com') && /^\/kb\/\d+/i.test(location.pathname)) {
            return replacePath(/^(\/kb\/\d+)\/?$/i, '$1/en-us')
                || replacePath(/^(\/kb\/\d+\/)en(-\w\w)?$/i, '$1zh-tw')
                || replacePath(/^(\/kb\/\d+\/)\w\w(-\w\w)?$/i, '$1en-us');
        }

        // 其他頁面的語系在路徑開頭：/en-us/... -> /zh-tw/...；其他語系 /xx-yy/... -> /en-us/...
        return replacePath(/^\/en-\w\w/i, '/zh-tw')
            || replacePath(/^\/\w\w-\w\w/i, '/en-us');
    };

    // 通用備援：任何網站只要路徑開頭是 /zh-tw 或 /zh-cn，就換成 /en
    // 只做「中文 -> 英文」單一方向，因為無法得知該站的中文版用的是哪一種路徑寫法。
    const zhPathFallbackRule = () => replacePath(/^\/zh-(?:tw|cn)(?=\/|$)/i, '/en');

    // =====================================================================
    // 5. 規則執行順序（由上而下，第一個回傳 true 的規則勝出）
    // =====================================================================
    // 順序上的限制：
    //   - antigravitySubdomainRule 排在 urlMappingRule 前面，所以它只能處理「沒有鏡像站的子網域」：
    //     若把它放寬到主網域 antigravity.google，主網域會先被它攔下去操作頁面選單，
    //     URL_MAPPINGS 裡「antigravity.google -> 鏡像站」這個方向就永遠不會被觸發
    //   - urlMappingRule 要在 microsoftRule 前面：code.visualstudio.com 要切到中文鏡像站，而不是被當成一般 Microsoft 網站
    //   - zhPathFallbackRule 必須最後：它對所有網站生效，放前面會蓋掉各站專屬的規則
    const RULES = [
        wikipediaRule,
        antigravitySubdomainRule,
        urlMappingRule,
        googleHlRule,
        gmailTranslateRule,
        mozillaRule,
        facebookRule,
        kubernetesRule,
        microsoftRule,
        zhPathFallbackRule,
    ];

    const applyFirstMatch = () => RULES.some((rule) => rule());

    // =====================================================================
    // 6. 掛載快捷鍵
    // =====================================================================

    document.addEventListener('keydown', (ev) => {
        // 輸入法組字中（isComposing）的按鍵屬於輸入法，不當成快捷鍵
        if (!isAltS(ev) || ev.isComposing || isExcludedTarget(getEventTarget(ev))) return;

        // CapsLock 開著時不切換，只跳出提醒（假設是不小心開了 CapsLock）
        if (ev.getModifierState('CapsLock')) {
            alert('你是不是不小心按到了 CAPSLOCK 鍵？');
            return;
        }

        // 有規則命中（代表腳本已接手這次 Alt+S）才取消預設行為，
        // 例如 Windows 版 Firefox 的 Alt+S 會開啟「歷史」選單；沒有命中時維持瀏覽器原本的行為
        if (applyFirstMatch()) {
            ev.preventDefault();
        }
    });
})();
