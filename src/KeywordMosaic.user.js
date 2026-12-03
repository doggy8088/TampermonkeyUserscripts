// ==UserScript==
// @name         網頁關鍵字馬賽克與替換
// @version      0.1.0
// @description  在網頁上遮住或替換指定關鍵字，並透過右鍵選單快速新增規則。
// @license      MIT
// @homepage     https://blog.miniasp.com/
// @homepageURL  https://blog.miniasp.com/
// @website      https://www.facebook.com/will.fans
// @source       https://github.com/doggy8088/TampermonkeyUserscripts/raw/main/src/KeywordMosaic.user.js
// @namespace    https://github.com/doggy8088/TampermonkeyUserscripts/raw/main/src/KeywordMosaic.user.js
// @author       Will Huang
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
    'use strict';

    const RULES_KEY = 'keywordRules';
    const RULE_SEPARATOR = ' → ';
    const SKIP = 'script, style, noscript, template, textarea, input, select, [contenteditable]:not([contenteditable="false" i])';

    // 同一段落中的粗體、連結等行內元素可合在一起比對。段落、表格儲存格和換行
    // 是獨立的文字區段，避免把相鄰欄位的結尾與開頭誤當成一個關鍵字。
    const BLOCK = 'body, address, article, aside, blockquote, caption, dd, details, dialog, div, dl, dt, fieldset, figcaption, figure, footer, form, h1, h2, h3, h4, h5, h6, header, hgroup, li, main, nav, ol, p, pre, section, summary, table, tbody, td, th, thead, tfoot, tr, ul';
    const BREAK = 'br, hr, img, canvas, video, audio, iframe, object, embed';
    const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
    const changes = new WeakMap();
    const pending = new Map();
    let frame = 0;
    let rules = new Map();
    let pattern = null;

    const host = document.createElement('div');
    const ui = host.attachShadow({ mode: 'closed' });

    function normalize(text) {
        return text.trim().replace(/\s+/gu, ' ');
    }

    function applyRules(entries) {
        rules = new Map(entries);
        // 先比對左側最早出現的詞，同一位置有多個規則時優先使用較長的詞。
        // 跳脫正規表示式符號，讓 C++、價格 $ 等詞可以照原樣輸入。
        const terms = Array.from(rules.keys()).sort((a, b) => b.length - a.length);
        pattern = terms.length ? new RegExp(terms.map(term => term.split(' ')
            .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')).join('|'), 'gu') : null;
        enqueue(document.body, true);
    }

    function mosaic(text) {
        // 每個可見字元換成一個方塊，保留詞內的空白。以字素分段可避免一個 emoji
        // 變成數個方塊，舊瀏覽器則以 Unicode 碼點處理。
        const parts = segmenter ? Array.from(segmenter.segment(text), item => item.segment) : Array.from(text);
        return parts.map(part => /^\s+$/u.test(part) ? part : '▧').join('');
    }

    function writeText(node, source, output) {
        // 保留原本的文字節點與父元素，避免重建連結或清除網站的事件監聽器。
        // 只在目前內容仍等於我們上次輸出的值時使用原文，讓網站自己更新的內容優先。
        changes.set(node, { source, output });
        if (node.data !== output) {
            node.data = output;
        }
    }

    function renderRun(nodes) {
        let source = '';
        const pieces = [];
        for (const node of nodes) {
            const previous = changes.get(node);
            const original = previous?.output === node.data ? previous.source : node.data;
            if (original) {
                pieces.push({ node, original, start: source.length, output: '' });
                source += original;
            }
        }

        // 以原文的索引對回各個文字節點。替換文字放在命中的第一個節點，
        // 後續節點只移除命中的部分，因此不會連帶吃掉鏈結或粗體內未命中的文字。
        let pieceIndex = 0;
        let cursor = 0;
        function consume(end, replacement = '') {
            while (cursor < end) {
                const piece = pieces[pieceIndex];
                const limit = Math.min(end, piece.start + piece.original.length);
                piece.output += replacement === null ? source.slice(cursor, limit) : replacement;
                replacement = replacement === null ? null : '';
                cursor = limit;
                if (cursor === piece.start + piece.original.length) {
                    pieceIndex++;
                }
            }
        }

        for (const match of pattern ? source.matchAll(pattern) : []) {
            consume(match.index, null);
            const replacement = rules.get(normalize(match[0]));
            consume(match.index + match[0].length, replacement ?? mosaic(match[0]));
        }
        consume(source.length, null);

        for (const { node, original, output } of pieces) {
            if (node.data !== output || changes.has(node)) {
                writeText(node, original, output);
            }
        }
    }

    function restoreExcluded(root) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        // 變成編輯區或被移進編輯區的文字要先還原，避免表單送出遮蔽結果。
        const first = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
        for (let node = first; node; node = walker.nextNode()) {
            const previous = changes.get(node);
            if (previous?.output === node.data && previous.source !== node.data) {
                writeText(node, previous.source, previous.source);
            }
        }
    }

    function scan(block, deep) {
        if (!block.isConnected || block === host || block.closest(SKIP)) {
            return;
        }

        let run = [];
        // 以迭代方式走訪行內元素，遇到下一個區段就另排一項工作。深層 DOM
        // 不會耗盡呼叫堆疊，大頁面也可以在多個畫面更新週期中分批掃描。
        for (let node = block.firstChild; node && node !== block;) {
            if (node.nodeType === Node.TEXT_NODE) {
                run.push(node);
            } else if (node.nodeType === Node.ELEMENT_NODE) {
                if (node === host) {
                    // 設定介面與右鍵選單不參與比對。
                } else if (node.matches(SKIP) || node.matches(BREAK) || node.matches(BLOCK)) {
                    renderRun(run);
                    run = [];
                    if (deep && node.matches(BLOCK) && !node.matches(SKIP)) {
                        enqueue(node, true);
                    }
                } else if (node.firstChild) {
                    node = node.firstChild;
                    continue;
                }
            }

            while (node !== block && !node.nextSibling) {
                node = node.parentNode;
            }
            if (node !== block) {
                node = node.nextSibling;
            }
        }
        renderRun(run);
    }

    function enqueue(element, deep = false) {
        if (!element) {
            return;
        }
        pending.set(element, deep || pending.get(element) === true);
        if (!frame) {
            frame = requestAnimationFrame(flush);
        }
    }

    function flush() {
        const deadline = performance.now() + 8;
        for (const [element, deep] of pending) {
            pending.delete(element);
            scan(element, deep);
            if (performance.now() >= deadline) {
                break;
            }
        }
        frame = pending.size ? requestAnimationFrame(flush) : 0;
    }

    const observer = new MutationObserver(records => {
        for (const { target, type, addedNodes } of records) {
            if (type === 'characterData' && changes.get(target)?.output === target.data) {
                continue;
            }
            const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
            if (!element || element === host) {
                continue;
            }
            if (element.closest(SKIP)) {
                if (type === 'attributes') {
                    restoreExcluded(element);
                    if (pattern) {
                        enqueue(element.parentElement?.closest(BLOCK));
                    }
                }
                for (const node of addedNodes) {
                    restoreExcluded(node);
                }
                continue;
            }
            if (!pattern && !pending.size) {
                continue;
            }

            // 文字修改也可能改變跨行內元素的命中，因此重掃附近區段。只有新加入
            // 的分支需要往下掃描，避免無限捲動的網站每次更新都重掃整頁。
            enqueue(element.closest(BLOCK));
            if (type === 'attributes') {
                enqueue(element.parentElement?.closest(BLOCK));
                collectBlocks(element);
            }
            for (const node of addedNodes) {
                if (node.nodeType === Node.ELEMENT_NODE && node !== host && !node.matches(SKIP)) {
                    collectBlocks(node);
                }
            }
        }
    });

    function collectBlocks(element) {
        if (element.matches(BLOCK)) {
            enqueue(element, true);
        } else {
            for (const block of element.querySelectorAll(BLOCK)) {
                enqueue(block);
            }
        }
    }

    // 用 Shadow DOM 隔離網頁樣式。以 DOM API 建立介面，可在採用 Trusted Types
    // 的網站上執行，也能讓替換文字中的 HTML 符號保留字面意義。
    function create(parent, tag, attributes = {}, text = '') {
        const element = document.createElement(tag);
        for (const [name, value] of Object.entries(attributes)) {
            element.setAttribute(name, value);
        }
        element.textContent = text;
        parent.append(element);
        return element;
    }

    create(ui, 'style', {}, `
        :host { color-scheme: light dark; }
        dialog, [popover] {
            box-sizing: border-box; color: CanvasText; background: Canvas;
            border: 1px solid GrayText; border-radius: 8px; padding: 12px;
            font: 14px/1.5 system-ui, sans-serif;
        }
        dialog { width: min(32rem, calc(100% - 2rem)); }
        dialog:modal { overscroll-behavior: contain; }
        dialog::backdrop { background: rgb(0 0 0 / 40%); overflow: hidden; overscroll-behavior: contain; }
        h1 { font-size: 1.15rem; margin: 0 0 10px; }
        label { display: block; margin-bottom: 10px; }
        input, textarea { display: block; box-sizing: border-box; width: 100%; font: inherit; }
        textarea { min-height: 12em; resize: vertical; }
        footer { display: flex; justify-content: flex-end; gap: 8px; }
        button { font: inherit; min-height: 30px; cursor: pointer; }
        [hidden] { display: none; }
        [popover] {
            position: fixed; inset: auto; margin: 0;
            max-width: calc(100% - 8px); max-height: calc(100% - 8px); overflow: auto;
        }
        [popover] button { display: block; width: 100%; text-align: start; }
    `);

    const menu = create(ui, 'div', { popover: '', role: 'menu', 'aria-label': '選取文字的關鍵字規則' });
    // 舊瀏覽器保留 Tampermonkey 選單的入口，避免未支援的 popover 顯示在頁面上。
    menu.hidden = typeof menu.showPopover !== 'function';
    const menuButtons = ['新增馬賽克規則', '新增替換規則'].map(label =>
        create(menu, 'button', { type: 'button', role: 'menuitem', tabindex: '-1' }, label));
    const dialog = create(ui, 'dialog', { 'aria-labelledby': 'title' });
    const title = create(dialog, 'h1', { id: 'title' });
    const form = create(dialog, 'form', { method: 'dialog' });
    const singleFields = create(form, 'section');
    const keyword = create(create(singleFields, 'label', {}, '關鍵字'), 'input', { required: '' });
    const replacementLabel = create(singleFields, 'label', {}, '替換成');
    const replacement = create(replacementLabel, 'input', { required: '' });
    const batchLabel = create(form, 'label', {},
        '每行一條。只填關鍵字會顯示馬賽克，填入「關鍵字 → 替換文字」會替換。');
    const list = create(batchLabel, 'textarea', { rows: '9', spellcheck: 'false' });
    const footer = create(form, 'footer');
    // 表單第一個提交按鈕也會接收輸入欄位的 Enter，因此主動作須放在前面。
    create(footer, 'button', { type: 'submit', value: 'save' }, '儲存');
    create(footer, 'button', { type: 'submit', value: 'cancel', formnovalidate: '' }, '取消');
    let selected = '';
    let mode = 'batch';

    function openEditor(nextMode, selection = window.getSelection()?.toString() ?? '') {
        if (!host.isConnected) {
            document.documentElement.append(host);
        }
        if (dialog.open) {
            return;
        }

        mode = nextMode;
        const batch = mode === 'batch';
        const replace = mode === 'replace';
        title.textContent = batch ? '管理關鍵字規則' : menuButtons[Number(replace)].textContent;
        singleFields.hidden = batch;
        batchLabel.hidden = !batch;
        replacementLabel.hidden = !replace;
        keyword.disabled = batch;
        replacement.disabled = !replace;
        keyword.value = normalize(selection);
        replacement.value = '';
        if (batch) {
            list.value = GM_getValue(RULES_KEY, []).map(([term, value]) => {
                const label = term.includes(RULE_SEPARATOR) || term.startsWith('"') ? JSON.stringify(term) : term;
                return value === null ? label : label + RULE_SEPARATOR + value;
            }).join('\n');
        }

        const firstField = batch ? list : keyword;
        firstField.setAttribute('autofocus', '');
        dialog.showModal();
        firstField.removeAttribute('autofocus');
        if (replace && keyword.value) {
            replacement.focus();
        }
    }

    form.addEventListener('submit', event => {
        if (event.submitter?.value === 'cancel') {
            return;
        }
        event.preventDefault();

        // 逐筆新增時重新讀取設定，保留在其他分頁新增的規則。批次編輯的內容
        // 是整份清單，刪掉某一行再儲存即移除那條規則，清空則還原原文。
        const updated = new Map(mode === 'batch' ? [] : GM_getValue(RULES_KEY, []));
        if (mode === 'batch') {
            for (const line of list.value.split('\n')) {
                // 關鍵字本身含有分隔符號時，用 JSON 字串加引號以便來回編輯。
                const quoted = line.match(/^("(?:\\.|[^"\\])*")(?: → (.*))?$/u);
                const separator = line.indexOf(RULE_SEPARATOR);
                let term = separator === -1 ? line : line.slice(0, separator);
                let value = separator === -1 ? null : line.slice(separator + RULE_SEPARATOR.length);
                if (quoted) {
                    try {
                        term = JSON.parse(quoted[1]);
                        value = quoted[2] ?? null;
                    } catch {
                        // 無效的 JSON 跳脫可能是使用者原樣貼上的文字，照原本的格式處理。
                    }
                }
                term = normalize(term);
                if (term) {
                    updated.set(term, value);
                }
            }
        } else {
            const term = normalize(keyword.value);
            if (!term) {
                keyword.value = '';
                keyword.reportValidity();
                return;
            }
            updated.set(term, mode === 'replace' ? replacement.value : null);
        }

        const entries = Array.from(updated);
        GM_setValue(RULES_KEY, entries);
        applyRules(entries);
        dialog.close();
    });

    menuButtons.forEach((button, index) => {
        button.addEventListener('click', () => {
            menu.hidePopover();
            openEditor(index === 0 ? 'mosaic' : 'replace', selected);
        });
    });

    menu.addEventListener('keydown', event => {
        const index = menuButtons.indexOf(ui.activeElement);
        const next = { ArrowDown: (index + 1) % 2, ArrowUp: (index + 1) % 2, Home: 0, End: 1 }[event.key];
        if (typeof next === 'number') {
            event.preventDefault();
            menuButtons[next].focus();
        } else if (event.key === 'Tab') {
            menu.hidePopover();
        }
    });

    document.addEventListener('contextmenu', event => {
        // 只在一般網頁內容有選取文字時接管右鍵，保留輸入欄位的編輯選單。
        // Shift + 右鍵可以照常使用瀏覽器選單，例如複製文字或檢查元素。
        const selection = window.getSelection();
        const text = selection?.toString();
        if (event.defaultPrevented || event.shiftKey || event.target === host ||
            event.target.closest?.(SKIP) || !text?.trim() || menu.hidden) {
            return;
        }

        event.preventDefault();
        selected = text;
        if (!host.isConnected) {
            document.documentElement.append(host);
        }
        menu.showPopover();
        const rect = selection.getRangeAt(0).getBoundingClientRect();
        const x = event.clientX || rect.left;
        const y = event.clientY || rect.bottom;
        // 以滑鼠位置呈現，並把靠近視窗邊緣的選單移回可見範圍。
        menu.style.left = Math.max(0, Math.min(x, document.documentElement.clientWidth - menu.offsetWidth - 4)) + 'px';
        menu.style.top = Math.max(0, Math.min(y, document.documentElement.clientHeight - menu.offsetHeight - 4)) + 'px';
        menuButtons[0].focus({ preventScroll: true });
    });

    if (window === window.top) {
        GM_registerMenuCommand('關鍵字｜新增馬賽克規則', () => openEditor('mosaic'));
        GM_registerMenuCommand('關鍵字｜新增替換規則', () => openEditor('replace'));
        GM_registerMenuCommand('關鍵字｜管理規則', () => openEditor('batch'));
    }
    GM_addValueChangeListener(RULES_KEY, (_key, _oldValue, entries, remote) => {
        if (remote) {
            applyRules(entries ?? []);
        }
    });
    observer.observe(document.documentElement, {
        childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['contenteditable']
    });
    if (document.body) {
        const entries = GM_getValue(RULES_KEY, []);
        if (entries.length) {
            applyRules(entries);
        }
    }
})();
