// ==UserScript==
// @name         為什麼你們就是不能加個空格呢？
// @version      0.4.0
// @description  如果你跟我一樣，每次看到網頁上的中文字和英文、數字、符號擠在一塊，就會坐立難安，忍不住想在它們之間加個空格。
// @license      MIT
// @homepage     https://blog.miniasp.com/
// @homepageURL  https://blog.miniasp.com/
// @website      https://www.facebook.com/will.fans
// @source       https://github.com/doggy8088/TampermonkeyUserscripts/raw/main/src/AddSpaceBetweenChineseAndEnglish.user.js
// @namespace    https://github.com/doggy8088/TampermonkeyUserscripts/raw/main/src/AddSpaceBetweenChineseAndEnglish.user.js
// @author       Will Huang
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// ==/UserScript==

(async function () {
    'use strict';

    // CJK is an acronym for Chinese, Japanese, and Korean.
    //
    // CJK includes the following Unicode blocks:
    // \u2e80-\u2eff CJK Radicals Supplement
    // \u2f00-\u2fdf Kangxi Radicals
    // \u3040-\u309f Hiragana
    // \u30a0-\u30ff Katakana
    // \u3100-\u312f Bopomofo
    // \u3200-\u32ff Enclosed CJK Letters and Months
    // \u3400-\u4dbf CJK Unified Ideographs Extension A
    // \u4e00-\u9fff CJK Unified Ideographs
    // \uf900-\ufaff CJK Compatibility Ideographs
    //
    // For more information about Unicode blocks, see
    // http://unicode-table.com/en/
    // https://github.com/vinta/pangu
    //
    // all J below does not include \u30fb
    const CJK = '\u2e80-\u2eff\u2f00-\u2fdf\u3040-\u309f\u30a0-\u30fa\u30fc-\u30ff\u3100-\u312f\u3200-\u32ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff';
    // ANS is short for Alphabets, Numbers, and Symbols.
    //
    // A includes A-Za-z\u0370-\u03ff
    // N includes 0-9
    // S includes `~!@#$%^&*()-_=+[]{}\|;:'",<.>/?
    //
    // some S below does not include all symbols
    const ANY_CJK = new RegExp(`[${CJK}]`);
    // 下面 20 多條規則的「非 CJK 那一側」全部落在這個集合裡：ASCII 可見字元、
    // Latin-1 補充、希臘字母、希伯來雙引號、彎引號、破折號、省略號、項目符號（·、•、‧）、
    // 數字形式與 Dingbats。純中文（只有漢字與全形標點、空白）的段落不可能命中任何規則，
    // 先用一次掃描跳過，就不必再跑 20 多條 replace。
    const MAY_CHANGE = /[\x21-\x7e\u00a1-\u00ff\u0370-\u03ff\u05f4\u2014\u201c\u201d\u2022\u2026\u2027\u2150-\u218f\u2700-\u27bf]/;
    // the symbol part only includes ~ ! ; : , . ? but . only matches one character
    const CONVERT_TO_FULLWIDTH_CJK_SYMBOLS_CJK = new RegExp(`([${CJK}])[ ]*([\\:]+|\\.)[ ]*([${CJK}])`, 'g');
    const CONVERT_TO_FULLWIDTH_CJK_SYMBOLS = new RegExp(`([${CJK}])[ ]*([~\\!;,\\?]+)[ ]*`, 'g');
    const DOTS_CJK = new RegExp(`([\\.]{2,}|\u2026)([${CJK}])`, 'g');
    const FIX_CJK_COLON_ANS = new RegExp(`([${CJK}])\\:([A-Z0-9\\(\\)])`, 'g');
    // the symbol part does not include '
    const CJK_QUOTE = new RegExp(`([${CJK}])([\`"\u05f4])`, 'g');
    const QUOTE_CJK = new RegExp(`([\`"\u05f4])([${CJK}])`, 'g');
    const FIX_QUOTE_ANY_QUOTE = /([`"\u05f4]+)[ ]*(.+?)[ ]*([`"\u05f4]+)/g;
    const CJK_SINGLE_QUOTE_BUT_POSSESSIVE = new RegExp(`([${CJK}])('[^s])`, 'g');
    const SINGLE_QUOTE_CJK = new RegExp(`(')([${CJK}])`, 'g');
    const FIX_POSSESSIVE_SINGLE_QUOTE = new RegExp(`([A-Za-z0-9${CJK}])( )('s)`, 'g');
    const HASH_ANS_CJK_HASH = new RegExp(`([${CJK}])(#)([${CJK}]+)(#)([${CJK}])`, 'g');
    const CJK_HASH = new RegExp(`([${CJK}])(#([^ ]))`, 'g');
    const HASH_CJK = new RegExp(`(([^ ])#)([${CJK}])`, 'g');
    // the symbol part only includes + - * / = & | < >
    const CJK_OPERATOR_ANS = new RegExp(`([${CJK}])([\\+\\-\\*\\/=&\\|<>])([A-Za-z0-9])`, 'g');
    const ANS_OPERATOR_CJK = new RegExp(`([A-Za-z0-9])([\\+\\-\\*\\/=&\\|<>])([${CJK}])`, 'g');
    const FIX_SLASH_AS = /([/]) ([a-z\-_\./]+)/g;
    const FIX_SLASH_AS_SLASH = /([/\.])([A-Za-z\-_\./]+) ([/])/g;
    // the bracket part only includes ( ) [ ] { } < > “ ”
    const CJK_LEFT_BRACKET = new RegExp(`([${CJK}])([\\(\\[\\{<>\u201c])`, 'g');
    const RIGHT_BRACKET_CJK = new RegExp(`([\\)\\]\\}<>\u201d])([${CJK}])`, 'g');
    const FIX_LEFT_BRACKET_ANY_RIGHT_BRACKET = /([\(\[\{<\u201c]+)[ ]*(.+?)[ ]*([\)\]\}>\u201d]+)/;
    const ANS_CJK_LEFT_BRACKET_ANY_RIGHT_BRACKET = new RegExp(`([A-Za-z0-9${CJK}])[ ]*([\u201c])([A-Za-z0-9${CJK}\\-_ ]+)([\u201d])`, 'g');
    const LEFT_BRACKET_ANY_RIGHT_BRACKET_ANS_CJK = new RegExp(`([\u201c])([A-Za-z0-9${CJK}\\-_ ]+)([\u201d])[ ]*([A-Za-z0-9${CJK}])`, 'g');
    const AN_LEFT_BRACKET = /([A-Za-z0-9])([\(\[\{])/g;
    const RIGHT_BRACKET_AN = /([\)\]\}])([A-Za-z0-9])/g;
    const CJK_ANS = new RegExp(`([${CJK}])([A-Za-z\u0370-\u03ff0-9@\\$%\\^&\\*\\-\\+\\\\=\\|/\u00a1-\u00ff\u2150-\u218f\u2700—\u27bf])`, 'g');
    const ANS_CJK = new RegExp(`([A-Za-z\u0370-\u03ff0-9~\\$%\\^&\\*\\-\\+\\\\=\\|/!;:,\\.\\?\u00a1-\u00ff\u2150-\u218f\u2700—\u27bf])([${CJK}])`, 'g');
    const S_A = /(%)([A-Za-z])/g;
    const MIDDLE_DOT = /([ ]*)([\u00b7\u2022\u2027])([ ]*)/g;
    // Pattern source: https://uibakery.io/regex-library/url
    const URL = /https?:\/\/(?:www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b(?:[-a-zA-Z0-9()@:%_\+.~#?&\/=\u2e80-\u2eff\u2f00-\u2fdf\u3040-\u309f\u30a0-\u30fa\u30fc-\u30ff\u3100-\u312f\u3200-\u32ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]*)/ig;
    // \u7db2\u5740\u4f54\u4f4d\u7b26\u7684\u8fa8\u8b58\u5b57\u5143\u8207\u9084\u539f\u7528\u7684\u6b63\u898f\u8868\u793a\u5f0f\uff08\u7528\u9014\u8207\u8a2d\u8a08\u7406\u7531\u898b spacing() \u4e2d\u7684\u8a3b\u89e3\uff09
    // U+E000 \u662f Unicode \u79c1\u6709\u4f7f\u7528\u5340\uff08Private Use Area\uff09\u7684\u7b2c\u4e00\u500b\u5b57\u5143\uff0c\u6b63\u5e38\u7db2\u9801\u6587\u5b57\u4e0d\u6703\u4f7f\u7528
    const URL_PLACEHOLDER_MARK = '\ue000';
    const URL_PLACEHOLDER_REGEX = /\{\ue000(\d+)\}/g;
    class Pangu {
        constructor() {
            this.version = '4.0.7';
        }
        convertToFullwidth(symbols) {
            return symbols
                .replace(/~/g, '～')
                .replace(/!/g, '！')
                .replace(/;/g, '；')
                .replace(/:/g, '：')
                .replace(/,/g, '，')
                .replace(/\./g, '。')
                .replace(/\?/g, '？');
        }
        spacing(text) {
            if (typeof text !== 'string') {
                console.warn(`spacing(text) only accepts string but got ${typeof text}`); // eslint-disable-line no-console
                return text;
            }
            // 如果沒有任何中文，就不處理了
            if (text.length <= 1 || !ANY_CJK.test(text)) {
                return text;
            }
            // 沒有任何可能觸發規則的字元時直接回傳，省下後面整串 replace。
            if (!MAY_CHANGE.test(text)) {
                return text;
            }
            const self = this;
            // DEBUG
            // String.prototype.rawReplace = String.prototype.replace;
            // String.prototype.replace = function(regexp, newSubstr) {
            //   const oldText = this;
            //   const newText = this.rawReplace(regexp, newSubstr);
            //   if (oldText !== newText) {
            //     console.log(`regexp: ${regexp}`);
            //     console.log(`oldText: ${oldText}`);
            //     console.log(`newText: ${newText}`);
            //   }
            //   return newText;
            // };
            let newText = text;
            // 將特定符號轉換為全形
            // https://stackoverflow.com/questions/4285472/multiple-regex-replace
            // newText = newText.replace(
            //   CONVERT_TO_FULLWIDTH_CJK_SYMBOLS_CJK,
            //   (match, leftCjk, symbols, rightCjk) => {
            //     const fullwidthSymbols = self.convertToFullwidth(symbols);
            //     return `${leftCjk}${fullwidthSymbols}${rightCjk}`;
            //   }
            // );
            // newText = newText.replace(
            //   CONVERT_TO_FULLWIDTH_CJK_SYMBOLS,
            //   (match, cjk, symbols) => {
            //     const fullwidthSymbols = self.convertToFullwidth(symbols);
            //     return `${cjk}${fullwidthSymbols}`;
            //   }
            // );
            // 為了避免「網址」被加入了盤古之白，所以要從轉換名單中剔除
            // 設計意圖：網址先換成佔位符，所有規則跑完後再換回來。
            // 佔位符刻意保留前後的大括號：CJK_LEFT_BRACKET、RIGHT_BRACKET_CJK、AN_LEFT_BRACKET、
            // RIGHT_BRACKET_AN 這幾條規則會在「{」「}」與中英文之間補空白，網址前後因此也會被加上空白，
            // 這是原本就有的效果，必須維持。
            // 但舊版的佔位符是單純的 {0}、{1}，與網頁原文中的 {0}、{1}（例如程式文件、樣板字串的說明）
            // 長得一模一樣，還原時會把原文的 {0} 換成網址；頁面上沒有任何網址時更會換成字串 "undefined"。
            // 因此在大括號內加上一個私有區字元 URL_PLACEHOLDER_MARK（U+E000，一般文字不會出現），
            // 讓佔位符與原文可以區分；這個字元不屬於任何一條規則的字元類別，所以不影響任何空白判斷。
            let index = 0;
            const matchUrls = []; // 存储原始网址
            // 只有字串裡真的出現 "://" 時，才有可能命中 URL 規則。這個檢查讓絕大多數
            // 文字節點直接跳過成本最高的網址正規表示式（很長的 alternation、又含 CJK
            // 字元類別），大型頁面上省下的時間很可觀。
            if (newText.includes('://')) {
                newText = newText.replace(URL, (match) => {
                    matchUrls.push(match); // 将匹配的网址存入数组
                    return `{${URL_PLACEHOLDER_MARK}${index++}}`;
                });
            }
            newText = newText.replace(DOTS_CJK, '$1 $2');
            newText = newText.replace(FIX_CJK_COLON_ANS, '$1：$2');
            newText = newText.replace(CJK_QUOTE, '$1 $2');
            newText = newText.replace(QUOTE_CJK, '$1 $2');
            newText = newText.replace(FIX_QUOTE_ANY_QUOTE, '$1$2$3');
            newText = newText.replace(CJK_SINGLE_QUOTE_BUT_POSSESSIVE, '$1 $2');
            newText = newText.replace(SINGLE_QUOTE_CJK, '$1 $2');
            newText = newText.replace(FIX_POSSESSIVE_SINGLE_QUOTE, "$1's"); // eslint-disable-line quotes
            newText = newText.replace(HASH_ANS_CJK_HASH, '$1 $2$3$4 $5');
            newText = newText.replace(CJK_HASH, '$1 $2');
            newText = newText.replace(HASH_CJK, '$1 $3');
            newText = newText.replace(CJK_OPERATOR_ANS, '$1 $2 $3');
            newText = newText.replace(ANS_OPERATOR_CJK, '$1 $2 $3');
            newText = newText.replace(FIX_SLASH_AS, '$1$2');
            newText = newText.replace(FIX_SLASH_AS_SLASH, '$1$2$3');
            newText = newText.replace(CJK_LEFT_BRACKET, '$1 $2');
            newText = newText.replace(RIGHT_BRACKET_CJK, '$1 $2');
            newText = newText.replace(FIX_LEFT_BRACKET_ANY_RIGHT_BRACKET, '$1$2$3');
            newText = newText.replace(ANS_CJK_LEFT_BRACKET_ANY_RIGHT_BRACKET, '$1 $2$3$4');
            newText = newText.replace(LEFT_BRACKET_ANY_RIGHT_BRACKET_ANS_CJK, '$1$2$3 $4');
            newText = newText.replace(AN_LEFT_BRACKET, '$1 $2');
            newText = newText.replace(RIGHT_BRACKET_AN, '$1 $2');
            newText = newText.replace(CJK_ANS, '$1 $2');
            newText = newText.replace(ANS_CJK, '$1 $2');
            // 完全看不懂這行在幹嘛
            // newText = newText.replace(S_A, '$1 $2');
            newText = newText.replace(MIDDLE_DOT, '・');
            // 還原網址：只還原帶有 URL_PLACEHOLDER_MARK 的佔位符，原文中的 {0} 之類文字維持原樣。
            // 萬一找不到對應的網址（理論上不會發生），就保留佔位符原文，絕不輸出 "undefined"。
            newText = newText.replace(URL_PLACEHOLDER_REGEX, (match, number) => {
                const url = matchUrls[Number(number)];
                return url === undefined ? match : url;
            });
            // DEBUG
            // String.prototype.replace = String.prototype.rawReplace;
            return newText;
        }
        spacingText(text, callback) {
            let newText;
            try {
                newText = this.spacing(text);
            }
            catch (err) {
                if (callback) {
                    callback(err);
                }
                else {
                    console.error(err);
                }
                return;
            }
            if (callback) {
                callback(null, newText);
            }
            else {
                return newText;
            }
        }
    }

    const pangu = new Pangu();

    // ---- 不處理的區域 ----
    // 與 0.2.1 的差異與理由：
    // 1. 改用小寫標籤名集合（element.localName）判斷。HTML、SVG、MathML 的 localName
    //    都是小寫，同一份清單可以通吃，也不必讓瀏覽器解析 CSS 選擇器。
    // 2. 新增 svg、math：<text>、<mi> 這類節點的文字會左右圖形座標與版面，補上空白
    //    會讓圖表內容位移，因此整棵子樹都不處理。
    // 3. 新增 noscript、template：前者是停用 JavaScript 時的替代內容，後者是尚未插入
    //    文件的樣板；改寫它們對目前畫面沒有好處，只會多花時間。
    // 4. 新增 contenteditable 可編輯區：直接改寫 nodeValue 會讓游標跳到文字開頭、
    //    破壞瀏覽器的 undo 記錄，也可能打斷輸入法組字。編輯框的文字交給輸入端處理，
    //    這個腳本只負責「閱讀」用的頁面內容。
    const EXCLUDED_TAG_NAMES = new Set([
        'script', 'style', 'pre', 'code', 'textarea', 'noscript', 'template', 'svg', 'math'
    ]);

    // 瀏覽器都有 isContentEditable；少數環境（例如 jsdom）沒有實作，退回屬性檢查，
    // 讓兩邊行為一致。這個判斷只在載入時做一次，不是每個節點都查。
    const HAS_CONTENT_EDITABLE = typeof HTMLElement !== 'undefined' && 'isContentEditable' in HTMLElement.prototype;

    // 判斷元素本身是否為排除區。
    // 瀏覽器走 isContentEditable，它會把「祖先可編輯」也算進來，所以可編輯區裡的子孫
    // 元素會直接回傳 true，不必再往上找。注意 designMode === 'on' 時整個 body 都是
    // 可編輯的，isContentEditable 會回傳 true，於是整頁都不處理 —— 這是刻意接受的結果：
    // 設計模式下的頁面本身就是一個大型編輯框，改寫文字同樣會破壞游標與 undo。
    // 沒有 isContentEditable 的環境（例如 jsdom）只檢查元素自己的屬性：走訪時可編輯區
    // 會被整棵拒絕，子孫根本不會被問到；MutationObserver 的路徑則由
    // isInsideExcludedRegion 負責往上找。這樣就不會對每個元素都做一次祖先搜尋。
    function isExcludedElement(element) {
        if (EXCLUDED_TAG_NAMES.has(element.localName)) {
            return true;
        }
        // <option> 在沒有 value 屬性時，「送出的值」就是它的文字內容，補空白等於偷偷
        // 改寫表單送出的資料（中文English → 中文 English）。有明確 value 屬性時，
        // 選項文字只是畫面顯示，補空白沒有副作用，照常處理。
        if (element.localName === 'option') {
            return !element.hasAttribute('value');
        }
        if (HAS_CONTENT_EDITABLE) {
            return element.isContentEditable === true;
        }
        // 退路要與瀏覽器語意一致。contenteditable 的合法可編輯值是空字串、"true"、
        // "plaintext-only"；其他任何值（包含 "inherit"、拼錯的字、" true " 這種帶空白
        // 的字串）在規格上都屬於 inherit 狀態，也就是「看父元素」。
        // 這裡沒有 isContentEditable 可以免費取得繼承結果，只能近似：非合法值一律視為
        // 不可編輯（等同父元素不可編輯的常見情形）。實測 jsdom 與 Chrome 在這些值上
        // 的行為因此一致；真正需要精確繼承判斷時，瀏覽器一律走 isContentEditable。
        // 舊寫法 hasAttribute() 會把 contenteditable="false" 也當成可編輯區而跳過，與
        // Chrome 的實際行為不同。
        const value = element.getAttribute('contenteditable');
        if (value === null) {
            return false;
        }
        const normalized = value.toLowerCase();
        return normalized === '' || normalized === 'true' || normalized === 'plaintext-only';
    }

    // 判斷節點是否位在排除區內（節點本身是排除元素時也算）。
    // 設計意圖：MutationObserver 回報的新增節點常常是排除區裡的子孫節點，例如
    // Prism.js、highlight.js 在 <code> 裡插入大量 <span>；舊版只檢查節點本身，
    // 這些子孫節點會被加上空白，把程式碼改壞。
    function isInsideExcludedRegion(node) {
        let element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
        while (element) {
            if (isExcludedElement(element)) {
                return true;
            }
            element = element.parentElement;
        }
        return false;
    }

    // 同一個訊息只在第一次記錄。某些頁面會讓每次走訪都失敗，逐次 console.warn
    // 會把主控台洗掉，反而看不到真正的問題。
    // 用訊息字串當鍵（而不是單一 flag），才不會「第一種錯誤出現後，其他類別的真問題
    // 全被吞掉」；另外設上限，避免異常頁面把 Set 養大。
    const warnedMessages = new Set();
    function warnOnce(message, err) {
        if (warnedMessages.size >= 8 || warnedMessages.has(message)) {
            return;
        }
        warnedMessages.add(message);
        try {
            console.warn(`[AddSpaceBetweenChineseAndEnglish] ${message}`, err); // eslint-disable-line no-console
        }
        catch (ignored) {
            // 連 console 都被停用的環境也不能讓腳本掛掉。
        }
    }

    // 每個文字節點上次的輸入與輸出。快取掛在 document 上（用 Symbol.for 產生的鍵，
    // 不會和網頁自己的屬性衝突），同一個頁面重複從右鍵選單執行時，已經處理過的文字
    // 不必再跑 20 多條正規表示式；節點被移除後 WeakMap 會自動釋放，不會漏記憶體。
    const SPACING_CACHE_KEY = Symbol.for('AddSpaceBetweenChineseAndEnglish.spacingCache');
    const spacingCache = document[SPACING_CACHE_KEY] || (document[SPACING_CACHE_KEY] = new WeakMap());

    // ---- 寫回防護（震盪／無限迴圈）----
    // 有些頁面會把文字節點改寫回自己的狀態（雙向綁定框架、setInterval 輪詢重繪、
    // 客製化的「原文/顯示」切換），於是形成：
    //   腳本寫入空白 → 頁面還原 → characterData 觀察器再排隊 → 腳本又寫入 → …
    // 這個迴圈完全在 microtask 裡打轉，實測會把事件迴圈餓死、整個分頁卡住。
    //
    // 兩道判準，任何一道觸發就冷卻 REWRITE_COOLDOWN_MS：
    // 1. 還原次數（主要判準）：只有「頁面把我們剛寫入的結果改回原本的輸入」才算一次對拉。
    //    同一個「輸入 → 輸出」配對在 REWRITE_WINDOW_MS 內被還原達 REWRITE_LIMIT 次，
    //    就判定頁面在跟我們對拉（門檻用 >=，連「每 334ms 還原一次」這種慢速對拉也攔得住；
    //    用 > 的話慢速對拉會一直停在 2～3 次，永遠不會收斂）。
    //    之所以只算還原、不算「所有寫入」，是因為頁面重繪時常常把同一個字串再寫一次
    //    （同值寫入仍會產生 characterData 記錄）——那種情況寫回的內容與我們的輸出相同，
    //    會在快取那一關就被跳過，本來就不會計數；反過來說，若頁面把文字寫成「我們的輸入」，
    //    那確實是把我們的效果抹掉了。
    // 2. 突發寫入次數（保險）：任何形式的無限迴圈都會在極短時間內大量寫入同一節點。
    //    BURST_WINDOW_MS 內寫超過 BURST_LIMIT 次就冷卻，用來接住「每次還原成不同字串」
    //    這種配對一直在變的變形對拉（正常頁面要每秒寫 160 次以上才會誤觸）。
    //
    // 冷卻不是永久放棄：到期後會用 setTimeout 重試一次（最多 REWRITE_RETRY_LIMIT 次）。
    // 沒有這個重試，一旦頁面在我們停手後也不再寫入，那個節點就會永遠停在沒有空白的狀態。
    // 用 setTimeout 而不是 microtask，是因為重試必須離開事件迴圈目前的 microtask 佇列，
    // 否則就失去「讓瀏覽器喘息」的意義。
    // 重試額度用盡後（約 4 次封鎖、20 秒左右）就對這個「輸入 → 輸出」配對徹底放手：
    // 之後除非頁面真的換上新內容，否則不再寫回。少了這一步，一個持續還原的頁面會變成
    // 每 5 秒一次的永久低度對拉——不會卡住，但文字會週期性閃動且永遠不收斂。
    const REWRITE_WINDOW_MS = 1000;
    const REWRITE_LIMIT = 3;
    const BURST_WINDOW_MS = 250;
    const BURST_LIMIT = 40;
    const REWRITE_COOLDOWN_MS = 5000;
    const REWRITE_RETRY_LIMIT = 3;

    // 與 spacingCache 一樣掛在 document 上：重新從右鍵選單執行時，防護狀態要延續，
    // 否則同一個節點會被新的狀態物件重新放行，行為就不可預期。
    const REWRITE_STATE_KEY = Symbol.for('AddSpaceBetweenChineseAndEnglish.rewriteState');
    const rewriteState = document[REWRITE_STATE_KEY] || (document[REWRITE_STATE_KEY] = new WeakMap());

    function scheduleRewriteRetry(node, state) {
        if (state.retryTimer !== 0 || state.retries >= REWRITE_RETRY_LIMIT) {
            return;
        }
        state.retries += 1;
        state.retryTimer = setTimeout(() => {
            state.retryTimer = 0;
            // 冷卻期間節點可能已被移除，也可能被搬進程式碼區或變成可編輯區，
            // 這裡必須重跑一次排除判斷，否則重試會把空白寫進不該改的地方。
            if (node.isConnected && !isInsideExcludedRegion(node)) {
                processTextNode(node);
            }
        }, REWRITE_COOLDOWN_MS + 16);
    }

    // 所有寫回 DOM 的地方都必須經過這裡，才會受到震盪防護。
    // isReversion 表示「這次寫入是把頁面還原掉的結果再補回去」，只有這種情況才算對拉。
    function writeSpacedText(node, input, output, isReversion) {
        const now = Date.now();
        let state = rewriteState.get(node);
        if (!state) {
            state = {
                input,
                output,
                reversions: 0,
                reversionStart: now,
                burstCount: 0,
                burstStart: now,
                blockedUntil: 0,
                retryTimer: 0,
                retries: 0,
                giveUp: false
            };
            rewriteState.set(node, state);
        }
        else if (state.blockedUntil) {
            // 冷卻期間：完全不去動這個節點，讓頁面自己維持原狀。
            if (state.blockedUntil > now) {
                // 但若頁面在這段期間換上了新內容，就不是對拉而是正常更新：
                // 更新配對、還它重試額度，並確保冷卻結束後還有人來叫醒這個節點。
                // 少這一段的話，重試次數用盡 + 冷卻期間換內容 = 該節點永遠停在沒有空白。
                if (state.input !== input || state.output !== output) {
                    state.input = input;
                    state.output = output;
                    state.reversions = 0;
                    state.reversionStart = now;
                    state.retries = 0;
                    state.giveUp = false;
                    scheduleRewriteRetry(node, state);
                }
                return;
            }
            // 冷卻結束：清掉封鎖並重新計數（不能沿用先前的計數，否則會立刻又被封鎖）。
            // 這裡刻意不覆寫 input/output，讓下面那段「配對改變」的判斷仍然有效。
            state.blockedUntil = 0;
            state.reversions = 0;
            state.reversionStart = now;
            state.burstCount = 0;
            state.burstStart = now;
        }
        // 重試額度用盡、且頁面一直在同一個配對上還原：徹底放手，不再寫這個內容。
        // 沒有這道判斷，頁面每還原一次我們就會在冷卻結束後再寫一輪，變成每 5 秒
        // 一次的永久低度對拉（不會卡住，但文字會週期性閃動，而且永遠不收斂）。
        if (state.giveUp && state.input === input && state.output === output) {
            return;
        }
        // 配對改變代表頁面給了新內容，是正常更新而不是對拉，計數重新開始。
        if (state.input !== input || state.output !== output) {
            state.input = input;
            state.output = output;
            state.reversions = 0;
            state.reversionStart = now;
            // 內容真的換了，是一個全新的局面：重試額度與「放手」狀態都重新開始。
            state.retries = 0;
            state.giveUp = false;
        }
        if (now - state.burstStart > BURST_WINDOW_MS) {
            state.burstCount = 0;
            state.burstStart = now;
        }
        state.burstCount += 1;
        if (isReversion) {
            if (now - state.reversionStart > REWRITE_WINDOW_MS) {
                state.reversions = 0;
                state.reversionStart = now;
            }
            state.reversions += 1;
        }
        if (state.reversions >= REWRITE_LIMIT || state.burstCount > BURST_LIMIT) {
            state.blockedUntil = now + REWRITE_COOLDOWN_MS;
            if (state.retries >= REWRITE_RETRY_LIMIT) {
                // 重試額度用完了：這個內容不再嘗試，等頁面換新內容再說。
                state.giveUp = true;
            }
            scheduleRewriteRetry(node, state);
            return;
        }
        // 單一寫回入口也自己檢查連線狀態，不依賴呼叫端在同步區間做的檢查。
        if (node.isConnected) {
            node.nodeValue = output;
        }
    }

    // 處理單一文字節點（實際套用）。
    // 設計意圖：
    // - 快取命中時直接跳過，包含「自己剛剛寫回去的結果」。characterData 觀察器會收到
    //   自己造成的變更，靠這個判斷避免重算。
    // - 注意：不能宣稱「spacing() 是冪等的，所以重跑也無害」。pangu 的規則彼此有先後
    //   依賴，並非嚴格冪等，例如 `中#文#」` 第一次變成 `中 #文#」`、第二次再變成
    //   `中 #文 #」`（30 萬筆 fuzz 約有 13 筆這類情形）。因此這裡的語意是
    //   「同一個節點只套用一次」：文字節點只要還在快取裡，就不會再被加工第二次。
    //   這與 0.2.1 每次都整頁重跑、可能二次加工的行為不同，是刻意的分歧。
    // - 文字真的改變才寫回，避免多餘的 DOM 變動與版面重算。
    function applySpacing(node) {
        const originalText = node.nodeValue;
        if (!originalText || originalText.length < 2) {
            return;
        }
        const cached = spacingCache.get(node);
        if (cached) {
            if (cached.output === originalText) {
                return;
            }
            // 網站把文字改回處理前的內容時，直接套用上次的結果，不必重算。
            // 這正是「頁面抹掉了我們的效果」，所以要標記成 reversion 交給防護計數。
            if (cached.input === originalText) {
                writeSpacedText(node, originalText, cached.output, true);
                return;
            }
        }
        const spacedText = pangu.spacing(originalText);
        spacingCache.set(node, { input: originalText, output: spacedText });
        if (spacedText !== originalText) {
            writeSpacedText(node, originalText, spacedText, false);
        }
    }

    // 單一節點出錯不影響其他節點：舊版只要 pangu.spacing 丟出例外，整個走訪就中斷。
    // 這裡把 try 放在最外層，涵蓋取值、快取、正規表示式與寫回，粒度是「一個節點」，
    // 不會像只包住 pangu.spacing 那樣漏掉寫回階段丟出的例外。
    function processTextNode(node) {
        try {
            applySpacing(node);
        }
        catch (err) {
            warnOnce('處理文字節點時發生錯誤，已略過該節點', err);
        }
    }

    // TreeWalker 過濾器：
    // - 排除元素回傳 FILTER_REJECT，瀏覽器會連同整棵子樹一起跳過。
    // - 其他元素回傳 FILTER_SKIP：元素本身不回傳，但繼續走訪子節點。
    // - 只回傳文字節點，走訪迴圈因此不必再判斷節點型別。
    const walkerFilter = {
        acceptNode(node) {
            if (node.nodeType === Node.TEXT_NODE) {
                return NodeFilter.FILTER_ACCEPT;
            }
            if (node.nodeType === Node.ELEMENT_NODE) {
                return isExcludedElement(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
            }
            return NodeFilter.FILTER_SKIP;
        }
    };

    // 走訪並處理一個子樹（元素或文字節點）。
    // 設計意圖：以原生 TreeWalker 走訪，範圍與排除規則和舊版一致，但沒有遞迴深度限制，
    // 大型頁面上也比自行遞迴 childNodes 快。
    function traverseNode(node) {
        if (node.nodeType === Node.TEXT_NODE) {
            processTextNode(node);
            return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE || isExcludedElement(node)) {
            return;
        }
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, walkerFilter);
        while (walker.nextNode()) {
            processTextNode(walker.currentNode);
        }
    }

    // ---- 動態內容：批次處理 ----
    // 舊版每收到一筆 mutation 就同步走訪一次，頁面一次插入數百個節點時會中斷成數百次
    // 走訪；而且只監聽 childList，像 React 這類直接改寫文字節點內容（characterData）
    // 的更新完全收不到。
    // 現在把待處理的節點放進佇列，同一個 microtask 內只走訪一次，並用 Set 去重。
    const pendingNodes = new Set();
    let flushScheduled = false;

    // queueMicrotask 在大部分瀏覽器都有；舊環境退回 Promise。
    const scheduleMicrotask = typeof queueMicrotask === 'function'
        ? queueMicrotask
        : (callback) => Promise.resolve().then(callback);

    function scheduleNode(node) {
        if (!node.isConnected || pendingNodes.has(node)) {
            return;
        }
        if (isInsideExcludedRegion(node)) {
            return;
        }
        // 祖先已經在佇列裡時，處理祖先就會包含這個節點，不必重複排隊。
        for (let ancestor = node.parentNode; ancestor; ancestor = ancestor.parentNode) {
            if (pendingNodes.has(ancestor)) {
                return;
            }
        }
        pendingNodes.add(node);
        if (!flushScheduled) {
            flushScheduled = true;
            scheduleMicrotask(flushPendingNodes);
        }
    }

    function flushPendingNodes() {
        flushScheduled = false;
        const nodes = Array.from(pendingNodes);
        pendingNodes.clear();
        for (const node of nodes) {
            // 排隊到實際處理之間，節點可能已被移除或搬進排除區。
            if (node.isConnected && !isInsideExcludedRegion(node)) {
                try {
                    traverseNode(node);
                }
                catch (err) {
                    // 單一子樹失敗不影響其他排隊中的節點。
                    warnOnce('處理動態節點時發生錯誤，已略過該子樹', err);
                }
            }
        }
    }

    // 初始處理：整頁走訪一次
    function processDocument() {
        traverseNode(document.body);
    }

    // ---- 啟動方式：載入時自動套用 / 只在選單手動執行 ----
    // 為什麼是這樣做：
    // Tampermonkey 的「頁面載入時自動執行」由 metadata 的 @run-at 決定，那是靜態宣告，
    // 腳本執行期無法改寫自己已經生效的 @run-at。因此 @run-at 固定為 document-idle
    // （每次載入都會被叫起來，但不一定做事），真正「要不要套用」交給一個存起來的偏好決定。
    //
    // 關於「選單上的開關」：Tampermonkey 的右鍵選單是瀏覽器原生選單，使用者腳本只能用
    // GM_registerMenuCommand 加上純文字項目，無法插入真正的開關元件。所以這裡用一個
    // 會顯示目前狀態、點一下就切換的項目來代替，效果等同 toggle。
    const MODE_AUTO = 'auto';
    const MODE_MANUAL = 'manual';
    const MODE_STORAGE_KEY = 'autoApplyOnLoad';

    // 跨環境安全的設定讀寫：Tampermonkey 用 GM_* 儲存（設定跨網站共用），
    // 沒有 GM_* 的環境（例如腳本被直接嵌進頁面）退回 localStorage。
    function readSetting(key, defaultValue) {
        try {
            if (typeof GM_getValue === 'function') {
                return GM_getValue(key, defaultValue);
            }
            const raw = localStorage.getItem(key);
            return raw === null ? defaultValue : JSON.parse(raw);
        }
        catch (err) {
            return defaultValue;
        }
    }

    function writeSetting(key, value) {
        try {
            if (typeof GM_setValue === 'function') {
                GM_setValue(key, value);
                return;
            }
            localStorage.setItem(key, JSON.stringify(value));
        }
        catch (err) {
            warnOnce('無法儲存設定（儲存空間可能被停用）', err);
        }
    }

    // 沒有選單 API 時（不是 Tampermonkey，例如測試環境或直接嵌在頁面裡）退回「自動」：
    // 那種環境下「手動」等於永遠不會執行，看起來就像腳本壞掉。
    const CAN_USE_MENU = typeof GM_registerMenuCommand === 'function';

    function getMode() {
        const stored = readSetting(MODE_STORAGE_KEY, null);
        if (stored === MODE_AUTO || stored === MODE_MANUAL) {
            return stored;
        }
        // 在 Tampermonkey 裡預設「手動」，與 0.3.0 以前的行為一致：
        // 使用者沒有主動切換之前，不會有任何頁面被自動改寫。
        return CAN_USE_MENU ? MODE_MANUAL : MODE_AUTO;
    }

    // 觀察器與「上次看到的可編輯狀態」都是整個頁面共用一份，放在 start() 外面。
    // 觀察器記在 document 上（Symbol.for 產生的鍵），重複呼叫 start() 也不會多掛一個。
    const OBSERVER_KEY = Symbol.for('AddSpaceBetweenChineseAndEnglish.observer');
    const editableStateCache = new WeakMap();

    // 套用一次：整頁整理 + 掛上動態觀察器。
    // 會被三種情況呼叫：載入時（自動模式）、選單的「立即套用一次」、
    // 使用者把模式切成自動的當下。重複呼叫是安全的：已處理過的文字靠快取跳過。
    function start() {
        // 特殊文件（例如直接開啟的 SVG、XML）沒有 body，沒有東西可處理。
        if (!document.body) {
            return;
        }
        try {
            processDocument();
        }
        catch (err) {
            // 頁面可能正處於不穩定的狀態（例如載入中就被改寫）。記錄一次，但不中斷。
            warnOnce('初始整理失敗，將只處理之後的動態內容', err);
        }
        if (document[OBSERVER_KEY]) {
            return;
        }

        // 監聽 DOM 變化。
        // 設計意圖：
        // - childList：新增的內容。
        // - characterData：文字節點被就地改寫（React、Vue 等框架常見）。自己寫回文字也會
        //   觸發這個事件，但快取已記錄輸出值，會直接跳過，不會形成迴圈。
        //   只接受 TEXT_NODE：註解節點（Comment，例如 Knockout 的 <!--ko if:…-->）與
        //   processing instruction 也會產生 characterData 記錄，但它們不是畫面文字，
        //   補空白只會弄壞別人的標記。
        // - attributes（只限 contenteditable）：元素可能原本在可編輯區裡而被跳過，之後
        //   使用者才把 contenteditable 拿掉（例如點「完成編輯」）。不監聽這個屬性就永遠
        //   不會補處理。
        //   這裡用一個 WeakMap 記住「上次看到的可編輯狀態」，狀態沒變就不重掃子樹：
        //   有些框架每次 render 都會重設 contenteditable 屬性，不擋掉會變成每幀全掃。
        //   已知限制：designMode 是 document 層級的狀態，不是屬性，把 designMode 由 'on'
        //   改成 'off' 不會產生任何 mutation，因此這種頁面在重新執行腳本前都不會被處理。
        const observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type === 'characterData') {
                    if (mutation.target.nodeType !== Node.TEXT_NODE) {
                        continue;
                    }
                    const cached = spacingCache.get(mutation.target);
                    // 這次變更就是自己剛寫回的結果（或文字已經是處理後的樣子），不必再排隊。
                    if (cached && cached.output === mutation.target.nodeValue) {
                        continue;
                    }
                    scheduleNode(mutation.target);
                    continue;
                }
                if (mutation.type === 'attributes') {
                    // 只知道「可編輯狀態可能變了」，實際與否交給 scheduleNode 內部的
                    // isInsideExcludedRegion 重新判斷；若仍在可編輯區內就會被丟棄。
                    const excludedNow = isExcludedElement(mutation.target);
                    if (editableStateCache.has(mutation.target)
                        && editableStateCache.get(mutation.target) === excludedNow) {
                        continue;
                    }
                    editableStateCache.set(mutation.target, excludedNow);
                    if (!excludedNow) {
                        scheduleNode(mutation.target);
                    }
                    continue;
                }
                for (const node of mutation.addedNodes) {
                    scheduleNode(node);
                }
            }
        });

        // 設定監聽整個文件內容的變化
        observer.observe(document.body, {
            childList: true,
            characterData: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['contenteditable']
        });
        document[OBSERVER_KEY] = observer;
    }

    // ---- 選單項目 ----
    // 註冊順序就是選單顯示順序：模式切換在上面，「立即套用一次」在下面。
    let menuCommandIds = [];

    function registerMenus() {
        if (!CAN_USE_MENU) {
            return;
        }
        menuCommandIds = [];
        const isAuto = getMode() === MODE_AUTO;
        // 標題同時寫出目前狀態與點下去會變成什麼，選單萬一來不及更新也不會誤導。
        menuCommandIds.push(GM_registerMenuCommand(
            isAuto
                ? '⚙️ 載入時自動套用：目前開啟（點此改為手動）'
                : '⚙️ 載入時自動套用：目前關閉（點此改為自動）',
            toggleMode
        ));
        menuCommandIds.push(GM_registerMenuCommand('▶️ 立即套用一次', start));
    }

    // 切換後想讓選單標題立刻更新，必須先移除舊項目再重新註冊。
    // 舊版 Tampermonkey 沒有 GM_unregisterMenuCommand，那就等下次頁面載入時更新標題；
    // 絕不直接重複註冊，否則選單會出現兩個一模一樣的項目。
    function refreshMenus() {
        if (!CAN_USE_MENU || typeof GM_unregisterMenuCommand !== 'function') {
            return;
        }
        if (menuCommandIds.length === 0
            || menuCommandIds.some((id) => id === undefined || id === null)) {
            return;
        }
        try {
            for (const id of menuCommandIds) {
                GM_unregisterMenuCommand(id);
            }
        }
        catch (err) {
            // 移除失敗就不要重新註冊，避免選單出現重複項目。
            return;
        }
        registerMenus();
    }

    function toggleMode() {
        const next = getMode() === MODE_AUTO ? MODE_MANUAL : MODE_AUTO;
        writeSetting(MODE_STORAGE_KEY, next);
        // 切成自動時立刻套用一次，不必等重新載入。
        // 切回手動時保留已經加好的空白（不還原頁面），要恢復原狀請重新載入頁面。
        if (next === MODE_AUTO) {
            start();
        }
        refreshMenus();
    }

    registerMenus();
    if (getMode() === MODE_AUTO) {
        start();
    }

})();
