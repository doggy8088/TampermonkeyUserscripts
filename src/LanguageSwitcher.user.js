// ==UserScript==
// @name         中、英文網頁切換器
// @version      1.21.0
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

(function () {
    'use strict';

    // 小工具：真偵測 Alt+S、避免在輸入元件觸發、執行第一個命中的規則
    // 排除可編輯區域（contenteditable）：macOS 上 Option+S 會輸入「ß」，在 Notion、Gmail 撰寫視窗、
    // 各種富文字編輯器中打字時，舊版會直接把頁面導走，尚未儲存的內容就此遺失。
    // isContentEditable 只在按下 Alt+S 時對單一元素讀取一次，成本可以忽略。
    const isExcludedTarget = (el) => /^(?:input|select|textarea|button)$/i.test(el?.nodeName || '') || el?.isContentEditable === true;
    const isAltS = (ev) => ev.altKey && ev.code === 'KeyS';

    // 取得事件真正的目標元素
    // 設計意圖：事件從 Shadow DOM 冒泡到 document 時，ev.target 會被「重新指定」為宿主元素，
    // 導致 Web Components 裡的 <input> 看起來不像輸入框；composedPath()[0] 才是實際接收按鍵的元素。
    const getEventTarget = (ev) => (typeof ev.composedPath === 'function' && ev.composedPath()[0]) || ev.target;

    // 方便取用目前位址資訊
    const getLowercaseHostname = () => location.hostname.toLowerCase();
    const getCurrentPathname = () => location.pathname;
    const getCurrentUrl = () => location.href;

    const replaceHref = (regex, replacement) => {
        const url = getCurrentUrl();
        // 保留 Query String 和 Hash
        const urlObj = new URL(url);
        const baseUrl = url.split('?')[0].split('#')[0];

        // 只用基礎 URL 來測試 regex
        if (regex.test(baseUrl)) {
            const newBaseUrl = baseUrl.replace(regex, replacement);
            const newUrl = newBaseUrl + urlObj.search + urlObj.hash;
            location.href = newUrl;
            return true;
        }
        return false;
    };

    const setHostIf = (cond, newHost) => {
        if (cond) {
            location.host = newHost;
            return true;
        }
        return false;
    };

    const toggleGoogleHl = () => {
        // 定義不同網址的語言參數配置
        const siteConfigs = {
            'google.com': { en: 'en-us', zh: 'zh-Hant' },
            'developer.chrome.com': { en: 'en', zh: 'zh-tw' },
            'ai.google.dev': { en: 'en', zh: 'zh-tw' }
        };

        const host = getLowercaseHostname();

        // 排除 mail.google.com
        if (host === 'mail.google.com') return false;

        // 找到匹配的網站配置
        const matchedSite = Object.keys(siteConfigs).find(site => host.includes(site));

        console.log('[LanguageSwitcher] toggleGoogleHl: host =', host, 'matchedSite =', matchedSite);

        if (matchedSite) {
            const config = siteConfigs[matchedSite];
            const url = new URL(getCurrentUrl());
            const current = url.searchParams.get('hl');
            console.log('[LanguageSwitcher] toggleGoogleHl: current hl =', current);

            if (!current) {
                url.searchParams.set('hl', config.en);
                console.log('[LanguageSwitcher] toggleGoogleHl: setting hl to', config.en);
            } else if (/^en(\b|[-_])/i.test(current)) {
                url.searchParams.set('hl', config.zh);
                console.log('[LanguageSwitcher] toggleGoogleHl: setting hl to', config.zh);
            } else if (/^zh(\b|[-_])/i.test(current)) {
                url.searchParams.set('hl', config.en);
                console.log('[LanguageSwitcher] toggleGoogleHl: setting hl to', config.en);
            } else {
                url.searchParams.set('hl', config.en);
                console.log('[LanguageSwitcher] toggleGoogleHl: setting hl to', config.en, '(fallback)');
            }
            location.href = url.toString();
            console.log('[LanguageSwitcher] toggleGoogleHl: redirecting to', url.toString());
            return true;
        }
        return false;
    };

    const gmailToggleTranslate = () => {
        if (getLowercaseHostname() === 'mail.google.com') {
            const divs = document.querySelectorAll('div');
            for (let i = 0; i < divs.length; i++) {
                const dom = divs[i];
                if (dom.innerText === '翻譯郵件' || dom.innerText === '檢視原始郵件' || dom.innerText === '檢視經過翻譯的郵件') {
                    dom.click();
                    break;
                }
            }
            return true;
        }
        return false;
    };

    // Wikipedia 語言切換（優先）
    function switchWikipediaLang(toLang) {
        const panel = document.querySelector('#p-lang');
        const link = panel?.querySelector(`a[hreflang="${toLang}"]`);
        if (link) { link.click(); return true; }

        const chkbox = document.querySelector('#p-lang-btn-checkbox');
        if (chkbox) {
            chkbox.click();
            let waitTimer = 0;
            const si = setInterval(() => {
                const langList = document.querySelector('.uls-language-list');
                if (langList) {
                    clearInterval(si);
                    chkbox.click();
                    document.querySelector('.uls-language-list')?.querySelector(`a[hreflang="${toLang}"]`)?.click();
                } else if (waitTimer++ > 100) {
                    clearInterval(si);
                }
            }, 50);
            return true;
        }
        return false;
    }

    const wikipediaRule = () => {
        if (location.hostname === 'zh.wikipedia.org') return switchWikipediaLang('en');
        if (location.hostname === 'en.wikipedia.org') return switchWikipediaLang('zh');
        return false;
    };

    // Google Antigravity 文件站的「子網域」（*.antigravity.google）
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
    //   Alt+S 改為直接在「官網 <-> 鏡像站」之間導向（見下方 mappingRules 的 Antigravity 規則）。
    //   好處是切換後 URL 會跟著變，可以分享、可以加書籤；頁面內選單切換後網址完全不變，辦不到。
    //   這條規則在 applyFirstMatch() 中排在 mappingRules「之前」，若連主網域也攔截，
    //   「antigravity.google -> 鏡像站」這個方向就永遠不會被觸發，所以這裡只保留沒有鏡像站的子網域。
    const antigravityRule = () => {
        const host = getLowercaseHostname();
        if (!host.endsWith('.antigravity.google')) return false;

        const selector = document.querySelector('[data-language-selector]');
        if (!selector) return false;

        // data-synced-value 是選單自己維護的狀態；萬一改版拿掉，退而求其次看 <html lang>
        const current = selector.dataset.syncedValue || document.documentElement.lang || '';
        const target = /^zh(\b|[-_])/i.test(current) ? 'en-US' : 'zh-TW';

        const option = selector.querySelector(`[data-custom-select-option="${target}"]`);
        if (!option) return false;

        option.click();
        return true;
    };

    // Mozilla、Facebook、Kubernetes、Microsoft、Fallback 等規則
    const mozillaRule = () => {
        if (getLowercaseHostname().includes('mozilla.org')) {
            const path = getCurrentPathname();
            if (/^\/(en)(-\w\w)?(\/)?(.*)/i.test(path)) {
                location.pathname = path.replace(/^\/en(-\w\w)?\//i, '/zh-tw/');
            } else {
                location.pathname = path.replace(/^\/\w\w(-\w\w)?\//i, '/en-us/');
            }
            return true;
        }
        return false;
    };

    const facebookRule = () => {
        if (getLowercaseHostname().includes('.facebook.com')) {
            if (location.search === '' || location.search === '?locale=zh_TW') {
                location.search = '?locale=en_US';
            } else {
                location.search = '?locale=zh_TW';
            }
            return true;
        }
        return false;
    };

    const kubernetesRule = () => {
        if (getLowercaseHostname().includes('kubernetes.io')) {
            const path = getCurrentPathname();
            if (/^\/zh-cn\//i.test(path)) {
                location.pathname = path.replace(/\/zh-cn\//i, '/');
            } else {
                location.pathname = '/zh-cn' + path;
            }
            return true;
        }
        return false;
    };

    const microsoftRule = () => {
        const host = getLowercaseHostname();
        if (host.includes('microsoft.com') || host.includes('office.com') || host.includes('visualstudio.com')) {
            const path = getCurrentPathname();
            const isSupportKB = host.includes('support.microsoft.com') && /^\/kb\/\d+/i.test(path);
            if (isSupportKB) {
                if (/^\/kb\/\d+\/?$/i.test(path)) {
                    location.pathname = path.replace(/^(\/kb\/\d+)(\/)?(\w\w-\w\w)?$/i, '$1/en-us');
                } else if (/^\/kb\/\d+\/(\w\w)(-\w\w)?/i.test(path)) {
                    if (/^(\/kb\/\d+\/)en(-\w\w)?$/i.test(path)) {
                        location.pathname = path.replace(/^(\/kb\/\d+\/)en(-\w\w)?$/i, '$1zh-tw');
                    } else {
                        location.pathname = path.replace(/^(\/kb\/\d+\/)\w\w(-\w\w)?$/i, '$1en-us');
                    }
                } else {
                    location.pathname = path.replace(/^(\/kb\/\d+)(\/\w\w-\w\w)?$/i, '$1/en-us');
                }
                return true;
            }

            // 其他 /xx-XX/ 前綴
            if (/^\/(\w\w)(-\w\w)\/?/i.test(path)) {
                if (/^\/(en)(-\w\w)(\/)?(.*)/i.test(path)) {
                    location.pathname = path.replace(/^\/(en)(-\w\w)(\/)?(.*)/i, '/zh-tw$3$4');
                } else {
                    location.pathname = path.replace(/^\/(\w\w)(-\w\w)(\/)?(.*)/i, '/en-us$3$4');
                }
                return true;
            }
        }
        return false;
    };

    const fallbackChinesePathRule = () => {
        const path = getCurrentPathname();
        if (/^\/zh-(tw|cn)(\/|$)/i.test(path)) {
            location.pathname = path.replace(/^\/zh-(tw|cn)(\/)?/i, '/en$2');
            return true;
        }
        return false;
    };

    // 網站映射規則（雙向）
    const mappingRules = [
        // Bootstrap
        // 注意：比對的樣式包含開頭的「//」，取代字串也必須保留「//」。
        // 舊版取代字串少了「//」，產生的是「https:v3.bootcss.com/...」，瀏覽器會把它當成相對路徑，
        // 結果導向「https://getbootstrap.com/docs/3.3/v3.bootcss.com/...」這種不存在的頁面。
        () => replaceHref(/\/\/getbootstrap\.com\/docs\/3\.3\//i, '//v3.bootcss.com/'),
        () => replaceHref(/\/\/v3\.bootcss\.com\//i, '//getbootstrap.com/docs/3.3/'),
        () => getCurrentUrl() === 'https://getbootstrap.com/' ? (location.href = 'https://bootstrap5.hexschool.com', true) : false,
        () => replaceHref(/bootstrap\.hexschool\.com/i, 'getbootstrap.com'),
        () => replaceHref(/bootstrap5\.hexschool\.com/i, 'getbootstrap.com'),
        () => replaceHref(/http(s?)\:\/\/getbootstrap\.com\/docs\/4\.\d/i, 'http://bootstrap.hexschool.com/docs/4.2'),
        () => replaceHref(/http(s?)\:\/\/getbootstrap\.com\/docs\/5\.\d/i, 'http://bootstrap5.hexschool.com/docs/5.1'),

        // Rust Book
        () => replaceHref(/\/\/doc\.rust\-lang\.org\/stable\/book\//i, '//rust-lang.tw/book-tw/'),
        () => replaceHref(/\/\/rust\-lang\.tw\/book\-tw\//i, '//doc.rust-lang.org/stable/book/'),

        // AutoHotkey
        () => replaceHref(/\/\/www\.autohotkey\.com\/docs\//i, '//wyagd001.github.io/zh-cn/docs/'),
        () => replaceHref(/\/\/wyagd001\.github\.io\/zh-cn\/docs\//i, '//www.autohotkey.com/docs/'),

        // Angular
        // angular.io <-> angular.tw
        () => replaceHref(/^(https?:)\/\/(angular\.io)(\/|$)/i, '$1//dev.angular.tw$3'),
        () => replaceHref(/^(https?:)\/\/(angular\.tw)(\/|$)/i, '$1//angular.io$3'),
        // angular.dev <-> dev.angular.tw
        () => replaceHref(/^(https?:)\/\/(angular\.dev)(\/|$)/i, '$1//dev.angular.tw$3'),
        () => replaceHref(/^(https?:)\/\/(dev\.angular\.tw)(\/|$)/i, '$1//angular.dev$3'),

        // Angular Material
        () => replaceHref(/material\.angular\.io/i, 'material.angular.tw'),
        () => replaceHref(/material\.angular\.tw/i, 'material.angular.io'),

        // Playwright
        () => replaceHref(/playwright\.dev/i, 'playwright.tw'),
        () => replaceHref(/playwright\.tw/i, 'playwright.dev'),

        // jQuery API
        () => replaceHref(/www\.jquery123\.com/i, 'api.jquery.com'),
        () => replaceHref(/http(s?)\:\/\/api\.jquery\.com/i, 'http://www.jquery123.com'),

        // RxJS
        () => replaceHref(/rxjs\.dev/i, 'rxjs.angular.tw'),
        () => replaceHref(/rxjs\.angular\.tw/i, 'rxjs.dev'),

        // ReactiveX RxJS (特例：根目錄導向手冊)
        () => replaceHref(/reactivex\.io\/rxjs/i, 'cn.rx.js.org'),
        () => {
            const url = getCurrentUrl();
            if (url.indexOf('//cn.rx.js.org/') >= 0) {
                if (url === 'https://cn.rx.js.org/') {
                    location.href = 'http://reactivex.io/rxjs/manual/index.html';
                    return true;
                }
                location.href = url.replace(/https:\/\/cn\.rx\.js\.org/i, 'http://reactivex.io/rxjs');
                return true;
            }
            return false;
        },

        // Vue.js
        // 注意：cn.vuejs.org → vuejs.org 這條必須排在前面。
        // 舊版的順序是先比對 /vuejs\.org/，而「cn.vuejs.org」本身就包含「vuejs.org」，
        // 在中文版按下 Alt+S 會被換成「cn.cn.vuejs.org」，永遠切不回英文版。
        () => replaceHref(/cn\.vuejs\.org/i, 'vuejs.org'),
        () => replaceHref(/vuejs\.org/i, 'cn.vuejs.org'),

        // Dart
        () => setHostIf(getCurrentUrl().indexOf('//dart.dev/') >= 0, 'dart.tw.gh.miniasp.com'),
        () => setHostIf(getCurrentUrl().indexOf('//dart.cn/') >= 0 || getCurrentUrl().indexOf('//dart.tw.gh.miniasp.com/') >= 0, 'dart.dev'),

        // Flutter
        () => setHostIf(getCurrentUrl().indexOf('//docs.flutter.dev/') >= 0, 'flutter.tw'),
        () => setHostIf(getCurrentUrl().indexOf('//flutter.tw/') >= 0, 'docs.flutter.dev'),
        () => setHostIf(getCurrentUrl().indexOf('//flutter.cn/') >= 0, 'flutter.dev'),

        // JHipster
        () => setHostIf(getCurrentUrl().indexOf('//jhipster.gh.miniasp.com/') >= 0, 'www.jhipster.tech'),
        () => setHostIf(getCurrentUrl().indexOf('//www.jhipster.tech/') >= 0, 'jhipster.gh.miniasp.com'),

        // VS Code
        () => setHostIf(getCurrentUrl().indexOf('//code.visualstudio.com/') >= 0, 'vscode.dev.org.tw'),
        () => setHostIf(getCurrentUrl().indexOf('//vscode.dev.org.tw/') >= 0, 'code.visualstudio.com'),

        // Google Gemini CLI docs (GitHub <-> Chinese mirror)
        // e.g. https://github.com/google-gemini/gemini-cli/blob/main/docs/Uninstall.md
        //   <-> https://gemini-cli.gh.miniasp.com/Uninstall.html
        () => replaceHref(/^https?:\/\/github\.com\/google-gemini\/gemini-cli\/blob\/main\/docs\/(.+?)\.md([?#].*)?$/i, 'https://gemini-cli.gh.miniasp.com/$1.html$2'),
        () => replaceHref(/^https?:\/\/gemini-cli\.gh\.miniasp\.com\/(.+?)\.html([?#].*)?$/i, 'https://github.com/google-gemini/gemini-cli/blob/main/docs/$1.md$2'),

        // OpenAI Agents Python docs (English <-> Chinese mirror)
        // https://openai.github.io/openai-agents-python/ <-> https://doggy8088.github.io/openai-agents-python/
        () => setHostIf(getCurrentUrl().indexOf('//openai.github.io/openai-agents-python') >= 0, 'doggy8088.github.io'),
        () => setHostIf(getCurrentUrl().indexOf('//doggy8088.github.io/openai-agents-python') >= 0, 'openai.github.io'),

        // GitHub spec-kit (English <-> Chinese)
        // Repository home or tree/main pages
        () => replaceHref(/^https?:\/\/github\.com\/github\/spec-kit\/?$/i, 'https://github.com/doggy8088/spec-kit/tree/zh-tw/'),
        () => replaceHref(/^https?:\/\/github\.com\/github\/spec-kit\/tree\/main\/?$/i, 'https://github.com/doggy8088/spec-kit/tree/zh-tw/'),
        () => replaceHref(/^https?:\/\/github\.com\/doggy8088\/spec-kit\/?$/i, 'https://github.com/github/spec-kit/tree/main/'),
        () => replaceHref(/^https?:\/\/github\.com\/doggy8088\/spec-kit\/tree\/zh-tw\/?$/i, 'https://github.com/github/spec-kit/tree/main/'),
        () => replaceHref(/^https?:\/\/github\.com\/github\/spec-kit\/blob\/main\//i, 'https://github.com/doggy8088/spec-kit/blob/zh-tw/'),
        () => replaceHref(/^https?:\/\/github\.com\/doggy8088\/spec-kit\/blob\/zh-tw\//i, 'https://github.com/github/spec-kit/blob/main/'),

        // GitHub https://github.com/github/copilot-cli/blob/main/changelog.md <-> https://github.com/doggy8088/copilot-cli/blob/zh-tw/changelog.md
        () => replaceHref(/^https?:\/\/github\.com\/github\/copilot-cli\/?$/i, 'https://github.com/doggy8088/copilot-cli/tree/zh-tw/'),
        () => replaceHref(/^https?:\/\/github\.com\/github\/copilot-cli\/tree\/main\/?$/i, 'https://github.com/doggy8088/copilot-cli/tree/zh-tw/'),
        () => replaceHref(/^https?:\/\/github\.com\/doggy8088\/copilot-cli\/?$/i, 'https://github.com/github/copilot-cli/tree/main/'),
        () => replaceHref(/^https?:\/\/github\.com\/doggy8088\/copilot-cli\/tree\/zh-tw\/?$/i, 'https://github.com/github/copilot-cli/tree/main/'),
        // Blob pages (file view)
        () => replaceHref(/^https?:\/\/github\.com\/github\/copilot-cli\/blob\/main\//i, 'https://github.com/doggy8088/copilot-cli/blob/zh-tw/'),
        () => replaceHref(/^https?:\/\/github\.com\/doggy8088\/copilot-cli\/blob\/zh-tw\//i, 'https://github.com/github/copilot-cli/blob/main/'),

        // Google Antigravity（英文官網 <-> 正體中文鏡像站）
        // https://antigravity.google/docs/xxx/ <-> https://antigravity.gh.miniasp.com/docs/xxx/
        // 設計意圖：官網自己的語言切換只存在用戶端、URL 不會變，切換後的頁面無法分享；鏡像站則是
        // 整站的正體中文版，路徑結構與官網完全相同（實測 /、/pricing/、/docs/customization-discovery/ 兩邊都存在），
        // 所以直接用 setHostIf 換 host 即可，path、query string、hash 都會原樣保留，不必改寫路徑。
        // 比對字串刻意包含開頭的「//」與結尾的「/」，只命中主網域本身：
        //   - 不會誤撞 www.antigravity.google（官網載入後會自己導回主網域）
        //   - 也不會誤撞 *.antigravity.google 子網域（那些仍交給上方 antigravityRule 處理）
        () => setHostIf(getCurrentUrl().indexOf('//antigravity.google/') >= 0, 'antigravity.gh.miniasp.com'),
        () => setHostIf(getCurrentUrl().indexOf('//antigravity.gh.miniasp.com/') >= 0, 'antigravity.google'),
    ];

    function applyFirstMatch() {
        // 1) Wikipedia 語言切換（若命中直接返回）
        if (wikipediaRule()) return true;

        // 1.1) Google Antigravity 子網域（語言存在用戶端，需操作語言選單；主網域改走下方 2) 的鏡像站映射）
        if (antigravityRule()) return true;

        // 2) 網站映射（成對規則）
        for (const rule of mappingRules) {
            if (rule()) return true;
        }

        // 3) Google hl 參數切換（排除 Gmail）
        if (toggleGoogleHl()) return true;

        // 4) Gmail「翻譯郵件」切換
        if (gmailToggleTranslate()) return true;

        // 5) 其他站點規則
        if (mozillaRule()) return true;
        if (facebookRule()) return true;
        if (kubernetesRule()) return true;
        if (microsoftRule()) return true;

        // 6) Fallback：/zh-(tw|cn)/ -> /en
        if (fallbackChinesePathRule()) return true;

        return false;
    }

    document.addEventListener('keydown', (ev) => {
        // 輸入法組字中（isComposing）的按鍵屬於輸入法，不當成快捷鍵
        if (!isAltS(ev) || ev.isComposing || isExcludedTarget(getEventTarget(ev))) return;

        const isCapsLockOn = ev.getModifierState('CapsLock');
        if (isCapsLockOn) {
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
