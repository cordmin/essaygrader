// 서논술형 채점 화면의 모든 동작.
// 차례: 공통 도구 → 창 틀 → 저장·열기 → 채점 기준 → 답안 영역 → 채점 실행 → 채점 결과 → 통계 → 인쇄·엑셀 → 채점 모델 → 정보·업데이트 → 사용 안내 → 시작

// ── 작업 내용 (자동 저장과 작업 파일에 그대로 담긴다) ─────────────────
let qData = [];        // 문항: {title, max_score, model, rules[], cropData}
let stuList = [];      // 학생: {filename, class, num, name, results: {문항 번호: 결과}}
let baseScore = 0;
let designSettings = { circleSize: 1, triangleSize: 1, slashSize: 1, scoreSize: 1, scoreX: 5, scoreY: 3, markX: 0, markY: 0 };   // scoreX·scoreY: 총점이 종이 오른쪽 끝·위쪽 끝에서 떨어진 거리(%), markX·markY: 동그라미·세모·빗금을 다 함께 옮긴 거리(%)

// ── 공통 도구 ─────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const esc = text => String(text ?? '').replace(/[&<>'"]/g, c => `&#${c.charCodeAt(0)};`);   // 파일·AI 글을 화면에 넣기 전에 꼭 거친다
const sleep = ms => new Promise(r => setTimeout(r, ms));
const winApi = () => window.pywebview?.api;
const pageZoom = () => parseFloat(document.documentElement.style.zoom) || 1;
const icon = name => `<svg><use href="#i-${name}"/></svg>`;
const sum = list => list.reduce((a, b) => a + b, 0);

async function post(url, data) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data ?? {}) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `서버 오류 (${res.status})`);
    return res;
}

let toastTimer;
function toast(message, type = 'success') {
    const el = $('toast');
    el.innerHTML = `<span style="color:${type === 'error' ? '#F87171' : '#4ADE80'}">${icon(type === 'error' ? 'alert' : 'check-circle')}</span><span>${esc(message)}</span>`;
    el.style.borderColor = type === 'error' ? '#F87171' : '#22C55E';
    if (el.matches(':popover-open')) el.hidePopover();   // 다시 띄워야 열려 있는 창보다 위에 온다
    el.showPopover();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.hidePopover(), type === 'error' ? 5000 : 2600);
}

const openModal = id => { if (!$(id).open) $(id).showModal(); };
const closeModal = id => $(id).close();

// 물어보기 창. choices: [버튼 글, 누르면 할 일, 버튼 색]
function ask(title, html, choices, cancel = '취소') {
    $('ask-title').textContent = title;
    $('ask-text').innerHTML = html;
    const button = (label, cls, run) => {
        const b = Object.assign(document.createElement('button'), { className: `btn ${cls}`, textContent: label });
        b.onclick = () => { closeModal('ask'); run?.(); };
        return b;
    };
    $('ask-buttons').replaceChildren(...choices.map(([label, run, cls = 'btn-main']) => button(label, cls, run)), button(cancel, 'btn-line'));
    openModal('ask');
}

// 숫자 칸을 누른 채 마우스 바퀴를 굴리면 점수가 저절로 바뀌므로, 칸에서 빠져나와 화면만 움직이게 한다
window.addEventListener('wheel', e => { if (e.target.type === 'number') e.target.blur(); }, { passive: true, capture: true });

// 저장할 곳을 먼저 고르게 하고, 내용은 그다음에 만든다 (오래 걸리면 고르는 창이 막힌다)
async function saveFile(name, mime, ext, makeBlob) {
    let handle = null;
    try {
        handle = await window.showSaveFilePicker?.({ suggestedName: name + ext, types: [{ accept: { [mime]: [ext] } }] });
    } catch (e) {
        if (e.name === 'AbortError') return false;
        console.error('저장 위치 고르기 실패', e);
    }
    const blob = await makeBlob();
    if (handle) {
        const out = await handle.createWritable();
        await out.write(blob);
        await out.close();
    } else {
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name + ext });
        a.click();
        URL.revokeObjectURL(a.href);
    }
    return true;
}

// 마우스를 올리면 뜨는 말풍선
const tip = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tip', className: 'hidden' }));
document.addEventListener('mouseover', e => {
    const el = e.target.closest?.('[data-tip]');
    tip.classList.toggle('hidden', !el);
    if (!el) return;
    tip.textContent = el.dataset.tip;
    const z = pageZoom(), r = el.getBoundingClientRect();
    tip.style.left = `${Math.max(4, Math.min((r.left + r.width / 2) / z - tip.offsetWidth / 2, innerWidth / z - tip.offsetWidth - 4))}px`;
    tip.style.top = `${r.bottom / z + 6}px`;
});

// ── 창 틀 ─────────────────────────────────────────────────────────────
const NAV = [
    { action: 'reset', label: '전체 초기화', icon: 'reset' },
    { action: 'ai', label: '채점 모델', icon: 'settings' },
    { tab: 'tab-criteria', label: '채점 기준', icon: 'edit-3' },
    { tab: 'tab-crop', label: '답안 영역', icon: 'crop' },
    { tab: 'tab-result', label: '채점 실행', icon: 'play' },
    { tab: 'tab-stats', label: '채점 통계', icon: 'chart' },
];
let activeTab = 'tab-criteria';

function renderSidebar() {
    $('sidebar-nav').innerHTML = NAV.map(n => `
        <button ${n.tab ? `data-tab="${n.tab}"` : `data-action="${n.action}"`} class="${n.tab === activeTab ? 'active' : ''}">
            ${icon(n.icon)}<span class="sidebar-menu-label">${n.label}</span>
        </button>`).join('');
}

function showTab(id) {
    activeTab = id;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('hidden', t.id !== id));
    renderSidebar();
    if (id === 'tab-crop') { setCropQ(curQ); if (!currentPage && stuList.length) loadPage(stuList[0].filename); }
    if (id === 'tab-result') renderResults();
    if (id === 'tab-stats') renderStats();
}

$('sidebar-nav').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tab) { if (activeTab !== 'tab-result' || keepEdits()) showTab(b.dataset.tab); }
    else if (b.dataset.action === 'reset') resetAll();
    else openAi();
});

$('titlebar').addEventListener('dblclick', e => { if (!e.target.closest('button')) winApi()?.toggle_maximize(); });

window.setMaximized = maximized => {
    $('win-max').title = maximized ? '이전 크기로' : '최대화';
    $('win-max').innerHTML = icon(maximized ? 'restore' : 'square');
};

// 화면은 1280x800 기준으로 짜여 있다. 창 크기에 맞춰 전체를 같은 비율로 키우거나 줄인다. MIN 은 app.py 의 MIN_SIZE 와 맞춘다.
const BASE_W = 1280, BASE_H = 800, MIN_W = 1024, MIN_H = 640;
function fitZoom() {
    const z = Math.min(2, Math.max(0.8, Math.min(innerWidth / BASE_W, innerHeight / BASE_H)));
    const root = document.documentElement.style, dz = z * devicePixelRatio;
    root.zoom = z;
    root.setProperty('--zoom', z);
    root.setProperty('--vw', `${innerWidth / z / 100}px`);
    root.setProperty('--vh', `${innerHeight / z / 100}px`);
    root.setProperty('--hair', `${Math.max(1, Math.floor(dz)) / dz}px`);
    $('titlebar').style.zoom = 1 / z;
    if ($('tour').open) placeTour();
}
fitZoom();
let resizeTimer;
window.addEventListener('resize', () => {
    fitZoom();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {   // 답안지 자르기 화면은 크기가 정해진 뒤 다시 그린다
        if (currentPage && activeTab === 'tab-crop') loadPage(currentPage);
    }, 250);
});

// 테두리 없는 창이라 가장자리 8곳에 크기 조절 손잡이를 직접 만든다
function mountResizeHandles() {
    const T = 5, C = T * 2;
    const edges = {
        n: [`top:0;left:${T}px;right:${T}px;height:${T}px`, 'ns'], s: [`bottom:0;left:${T}px;right:${T}px;height:${T}px`, 'ns'],
        w: [`left:0;top:${T}px;bottom:${T}px;width:${T}px`, 'ew'], e: [`right:0;top:${T}px;bottom:${T}px;width:${T}px`, 'ew'],
        nw: [`top:0;left:0;width:${C}px;height:${C}px`, 'nwse'], ne: [`top:0;right:0;width:${C}px;height:${C}px`, 'nesw'],
        sw: [`bottom:0;left:0;width:${C}px;height:${C}px`, 'nesw'], se: [`bottom:0;right:0;width:${C}px;height:${C}px`, 'nwse'],
    };
    for (const [dir, [style, cursor]] of Object.entries(edges)) {
        const el = document.createElement('div');
        el.style.cssText = `position:fixed;z-index:9999;${style};cursor:${cursor}-resize`;
        el.addEventListener('mousedown', e => startResize(dir, e));
        document.body.append(el);
    }
}
async function startResize(dir, e) {
    e.preventDefault();
    const { x, y, w, h } = await winApi().get_bounds(), sx = e.screenX, sy = e.screenY;
    const move = ev => {
        const dx = ev.screenX - sx, dy = ev.screenY - sy;
        const nw = Math.max(MIN_W, w + (dir.includes('e') ? dx : dir.includes('w') ? -dx : 0));
        const nh = Math.max(MIN_H, h + (dir.includes('s') ? dy : dir.includes('n') ? -dy : 0));
        winApi().set_bounds(dir.includes('w') ? x + w - nw : x, dir.includes('n') ? y + h - nh : y, nw, nh);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', () => window.removeEventListener('mousemove', move), { once: true });
}

function openUrl(url) {
    winApi() ? winApi().open_external_url(url) : window.open(url, '_blank');
}

function openExitModal() {
    ask('프로그램 종료', `프로그램을 끝낼까요?<br><span class="text-stone font-medium">${run ? '진행 중인 채점은 멈춥니다. 이미 받은 점수는 저장됩니다.' : '하던 작업은 저장되어 다음에 그대로 열립니다.'}</span>`,
        [['종료', async () => { stopGrading(); await saveNow(); winApi()?.exit_app(); }, 'btn-red']]);
}

// ── 저장·열기 ─────────────────────────────────────────────────────────
let saveTimer, markTimer, saving = Promise.resolve();
function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
}
function saveNow() {   // 앞선 저장이 끝난 뒤 다음 저장을 보내 순서가 뒤바뀌지 않게 한다
    clearTimeout(saveTimer);
    return saving = saving.then(async () => {
        const { status } = await (await post('/api/autosave', { stuList, qData, designSettings, baseScore })).json();
        if (status !== 'success') throw new Error('파일에 쓰지 못했습니다');
        $('save-mark').classList.add('on');   // 제목 줄에 '자동 저장됨'을 잠깐 보여 준다
        clearTimeout(markTimer);
        markTimer = setTimeout(() => $('save-mark').classList.remove('on'), 1500);
    }).catch(e => { console.error('자동 저장 실패', e); toast('작업을 자동으로 저장하지 못했습니다. 왼쪽 위 [저장]으로 파일에 저장해 주세요.', 'error'); });
}

const newQuestion = n => ({ title: `${n}번 문항`, max_score: 10, model: '', rules: [], cropData: null });

// 예전 판에서 저장한 모양까지 받아 지금 모양으로 맞춘다
function setWork(work) {
    const questions = work.qData || work.문항데이터;
    if (questions) {
        qData = questions.map((q, i) => ({
            ...q, title: `${i + 1}번 문항`, max_score: parseInt(q.max_score) || 0, model: q.model || '',
            rules: Array.isArray(q.rules) ? q.rules.map(r => String(r?.text ?? r))
                : String(q.rules || '').split('\n').map(l => l.replace(/^\s*\d+[.)]\s*/, '').trim()).filter(l => l && !l.includes('본 내용은 예시입니다')),
            cropData: q.cropData?.width > 0 ? q.cropData : null,
        }));
        baseScore = parseInt(work.baseScore ?? work.기본점수) || 0;
    }
    if (!qData.length) qData = [newQuestion(1)];
    const students = work.stuList || work.채점결과;
    if (students) {
        stuList = students.map(st => ({ ...st, results: st.results || {} }));
        currentPage = null;
    }
    const design = { markX: 0, markY: 0, ...(work.designSettings || work.마크설정) };   // 옮긴 적 없는 예전 파일은 제자리에 둔다
    for (const key in designSettings) if (!isNaN(parseFloat(design[key]))) designSettings[key] = parseFloat(design[key]);
    for (const [key] of DESIGN) designSettings[key] = SIZES[sizeStep(key)][1];   // 예전에 0.1배씩 정한 크기는 가장 가까운 단계로 바꾼다
    curQ = cropQ = viewQ = viewS = cardAt = 0;
    renderAll();
}

function renderAll() {
    renderQuestions(); renderStudents(); renderClassOptions();
    if (!currentPage) unloadPage();
    showTab(activeTab);
}

async function saveWork() {
    const work = { 문항데이터: qData, 기본점수: baseScore, 마크설정: designSettings, 채점결과: stuList };
    try {
        if (await saveFile('서논술형채점_작업', 'application/json', '.json', async () => (await post('/api/pack', work)).blob())) toast('답안지까지 한 파일에 저장했습니다.');
    } catch (e) { toast(`저장하지 못했습니다. ${e.message}`, 'error'); }
}

const hasResults = () => stuList.some(st => Object.keys(st.results).length);

function openWorkFile(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const open = async () => {
        try {
            const res = await fetch('/api/unpack', { method: 'POST', body: file });
            const work = await res.json();
            if (!res.ok) throw new Error(work.error);
            if (work.채점결과) stopGrading();
            setWork(work);
            autosave();
            toast(!work.채점결과 ? '채점 기준을 열었습니다.' : work.문항데이터 ? '채점 작업을 열었습니다.'
                : '예전 채점 결과를 열었습니다. 그때 쓴 채점 기준 파일도 [열기]로 열어 주세요.');
        } catch (e) { toast(`열지 못했습니다. ${e.message}`, 'error'); }
    };
    if (run) return toast('채점 중에는 파일을 열 수 없습니다. 먼저 [채점 실행]에서 채점을 중단해 주세요.', 'error');
    if (!hasResults()) return open();
    ask('파일 열기', '지금 화면의 내용이 파일의 내용으로 바뀝니다.<br><span class="text-stone font-medium">지금 채점 결과가 필요하면 먼저 왼쪽 위 [저장]을 눌러 주세요.</span>', [['열기', open]]);
}

function resetAll() {
    ask('전체 초기화', '<p class="text-coral text-[14.5px] font-bold mb-2">채점 기준, 답안지, 채점 결과가 모두 지워집니다.</p>저장하지 않은 자료는 되살릴 수 없습니다.', [['전체 초기화', async () => {
        if (!await clearAnswers()) return;
        qData = []; baseScore = 0;
        setWork({});
        showTab('tab-criteria');
        autosave();
        toast('모두 지웠습니다.');
    }, 'btn-red']]);
}

// 답안지를 화면과 컴퓨터에서 모두 지운다
async function clearAnswers() {
    stopGrading();
    try {
        await saving;
        await post('/api/delete_uploads');
    } catch (e) {
        toast(`답안지를 지우지 못했습니다. ${e.message}`, 'error');
        return false;
    }
    stuList = [];
    unloadPage();
    return true;
}

// ── 채점 기준 ─────────────────────────────────────────────────────────
let curQ = 0;

function setBaseScore(value) {
    baseScore = Math.max(0, parseInt(value) || 0);
    autosave();
}

function renderQuestions() {
    $('q-list').innerHTML = qData.map((q, i) => `
        <div class="row scroll-my-10" onclick="selectQ(${i})">${q.title}
            <span class="flex items-center gap-1"><input type="number" min="0" value="${q.max_score}" id="q-score-${i}" onfocus="selectQ(${i})" oninput="setScore(${i}, this.value)" onchange="this.value = qData[${i}].max_score" aria-label="${q.title} 배점" class="fld no-spin w-12 py-0.5 text-center font-bold">점
            <button onclick="event.stopPropagation(); deleteQ(${i})" class="btn-x" aria-label="문항 삭제">✖</button></span>
        </div>`).join('');
    $('base-score').value = baseScore;
    renderRuleForm();
    renderCropTools();
}

// 고른 문항의 채점 기준을 말풍선에 보여 준다. 배점 칸에 쓰던 숫자가 날아가지 않게 목록은 다시 그리지 않는다.
function renderRuleForm() {
    const q = qData[curQ];
    [...$('q-list').children].forEach((row, i) => row.classList.toggle('active', i === curQ));
    fillBox($('q-model'), q.model);
    renderRules();
    $('q-model').scrollTop = $('rule-area').scrollTop = 0;
    drawRuleBubble();
}

function selectQ(i) {
    if (i === curQ) return;
    curQ = i;
    $('q-list').children[i].scrollIntoView({ block: 'nearest' });   // 반쯤 가려진 문항을 누르면 다 보이게 올린다
    renderRuleForm();
}

// 말풍선 테두리와 꼬리를 한 줄로 이어 그린다. 선이 번지지 않게 화면의 실제 점 크기에 맞춘다.
// 꼬리는 목록(list)에서 고른 줄(row)을 가리킨다. 고른 줄이 없거나, 목록을 내려 그 줄이 안 보이면 그리지 않는다.
function drawBubble(bubble, list, row) {
    const box = bubble.getBoundingClientRect(), svg = bubble.querySelector('.bubble-line');
    if (!box.width) return;
    const area = list.getBoundingClientRect(), at = row?.getBoundingClientRect(), middle = at ? at.top + at.height / 2 : -1;
    const s = pageZoom() * devicePixelRatio, line = Math.max(1, Math.floor(s)), o = line / 2, R = 18 * s;
    const W = Math.round(box.width * devicePixelRatio), H = Math.round(box.height * devicePixelRatio);
    const y = (middle - box.top) * devicePixelRatio, n = (...v) => v.map(x => x * s).join(' ');
    const tail = middle > area.top && middle < area.bottom && y > R + 17 * s && y < H - R - 17 * s
        ? `V${y + 17 * s}c${n(0, -8.5, -5.5, -11, -12.5, -14.4)}q${n(-5.35, -2.6, 0, -5.2)}c${n(7, -3.4, 12.5, -5.9, 12.5, -14.4)}` : '';
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.style.strokeWidth = line;
    svg.firstElementChild.setAttribute('d', `M${o + R} ${o}H${W - o - R}a${R} ${R} 0 0 1 ${R} ${R}V${H - o - R}a${R} ${R} 0 0 1 ${-R} ${R}H${o + R}a${R} ${R} 0 0 1 ${-R} ${-R}${tail}V${o + R}a${R} ${R} 0 0 1 ${R} ${-R}Z`);
}
const drawRuleBubble = () => drawBubble($('rule-bubble'), $('score-list'), $('q-list').children[curQ]);
const drawResultBubble = () => drawBubble($('result-bubble'), $('result-list'), $('result-list').querySelector('.active'));
new ResizeObserver(drawRuleBubble).observe($('rule-bubble'));
new ResizeObserver(drawResultBubble).observe($('result-bubble'));

function setScore(i, value) {
    qData[i].max_score = Math.max(0, parseInt(value) || 0);
    autosave();
}

function addQuestion() {
    qData.push(newQuestion(qData.length + 1));
    curQ = qData.length - 1;
    renderQuestions();
    $('score-list').scrollTop = $('score-list').scrollHeight;
    autosave();
}

function deleteQ(i) {
    if (run) return toast('채점 중에는 문항을 지울 수 없습니다. 먼저 채점을 중단해 주세요.', 'error');
    if (qData.length === 1) return toast('문항은 하나 이상 있어야 합니다.', 'error');
    ask('문항 삭제', `${qData[i].title}을 지울까요?${stuList.some(st => st.results[i]) ? '<br><span class="text-coral">이 문항의 채점 결과도 함께 지워집니다.</span>' : ''}`, [['삭제', () => {
        qData.splice(i, 1);
        qData.forEach((q, n) => q.title = `${n + 1}번 문항`);
        stuList.forEach(st => {   // 뒤 문항들의 결과 번호를 하나씩 당긴다
            st.results = Object.fromEntries(Object.entries(st.results).filter(([k]) => +k !== i).map(([k, r]) => [k > i ? k - 1 : k, r]));
        });
        if (curQ >= i) curQ = Math.max(0, curQ - 1);
        cropQ = curQ; viewQ = 0;
        renderQuestions();
        autosave();
        toast('문항을 지웠습니다.');
    }, 'btn-red']]);
}

function renderRules() {
    $('rule-area').innerHTML = qData[curQ].rules.map((_, i) => `
        <div class="relative flex items-center gap-2">
            <span class="flex items-center justify-center w-6 h-6 rounded-full bg-brand-600 text-white font-bold text-[12px] shrink-0">${i + 1}</span>
            <div contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="${i + 1}번째 기준" data-placeholder="예: '주변 압력이 떨어진다'처럼 비슷한 표현도 정답으로 인정" class="math-box fld flex-1 min-w-0 p-2 pr-10"></div>
            <button onclick="deleteRule(${i})" class="btn-x absolute right-2" aria-label="기준 삭제">✖</button>
        </div>`).join('') || '<div class="empty rounded-lg border border-dashed border-line">아직 채점 기준이 없습니다. [+ 기준 추가]를 눌러 주세요.</div>';
    ruleBoxes().forEach((box, i) => fillBox(box, qData[curQ].rules[i]));
}

function deleteRule(i) {
    ask('기준 삭제', `${i + 1}번 채점 기준을 지울까요?`, [['삭제', () => {
        qData[curQ].rules.splice(i, 1);
        renderRules();
        autosave();
    }, 'btn-red']]);
}

function addRule(text) {
    qData[curQ].rules.push(text);
    renderRules();
    $('rule-area').scrollTop = $('rule-area').scrollHeight;
    if (!text) ruleBoxes().at(-1).focus();
    autosave();
}

// ── 수식이 든 글 칸 ─
// 자료에는 수식을 $...$ 글자로 두고(저장 파일과 AI에 그대로 나간다), 칸에는 진짜 모양의 조각으로 보여 준다.
const boxText = node => [...node.childNodes].map(n => n.nodeType === 3 ? n.data : n.tagName === 'BR' ? '\n' : n.dataset.tex != null ? `$${n.dataset.tex}$` : boxText(n)).join('');
const fillBox = (box, text) => box.replaceChildren(...text.split(/(\$[^$]+\$)/).filter(Boolean).map(t => /^\$[^$]+\$$/.test(t) ? mathChip(t.slice(1, -1)) : t));

// MathLive는 한 글자를 괄호 없이 붙여 쓴다. \log_28(밑이 2인 log 8)을 AI가 밑 28로 읽지 않게 괄호를 씌운다.
const addBraces = tex => tex.replace(/([\^_]|\\sqrt)(\w)/g, '$1{$2}').replace(/\\frac(\d)(\d)/g, '\\frac{$1}{$2}');

// 여러 줄 수식: 편집기는 \displaylines{}로 쓰는데 그려 주는 쪽(KaTeX)이 모르는 말이라 저장할 때 바꾸고, 고칠 때 되돌린다.
const saveLines = tex => tex.replace(/^\\displaylines\{([^]*)\}$/, (_, rows) => {
    rows = rows.replace(/(\\\\\s*)+$/, '');   // 끝에 남은 빈 줄
    return rows.includes('\\\\') ? `\\begin{array}{l}${rows}\\end{array}` : rows;
});
const editLines = tex => tex.replace(/^\\begin\{array\}\{l\}([^]*)\\end\{array\}$/, '\\displaylines{$1}');

// 글줄 안에서는 lim·Σ의 범위가 옆으로 붙는다. 그릴 때만 교과서처럼 위아래로 붙인다.
const drawTex = tex => tex.replace(/\\(lim|sum)(?![a-zA-Z])/g, '$&\\limits');

// 수식 편집기 단추: [누르면 들어가는 수식, 이름, 단추 그림(다를 때만)]. #@는 앞에 쓴 것, #0은 골라 둔 것, #?는 채울 빈칸
// \vec·\dot은 MathLive에서 마우스로 안쪽을 고를 수 없어 쓰지 않는다.
const MATH_KEYS = [
    ['\\frac{#@}{#?}', '분수'], ['#@^{#?}', '거듭제곱'], ['#@_{#?}', '아래 첨자'], ['\\sqrt{#0}', '제곱근'], ['\\sqrt[#?]{#0}', 'n제곱근', '\\sqrt[\\scriptstyle n]{\\square}'], ['\\left|#0\\right|', '절댓값'], ['\\left(#0\\right)', '괄호'], ['\\begin{cases}#?\\\\#?\\end{cases}', '연립식'],
    ['\\times', '곱하기'], ['\\div', '나누기'], ['\\pm', '플러스마이너스'], ['\\le', '작거나 같다'], ['\\ge', '크거나 같다'], ['\\ne', '같지 않다'], ['\\fallingdotseq', '거의 같다'], ['\\therefore', '따라서'],
    ['\\pi', '파이'], ['\\theta', '세타'], ['\\alpha', '알파'], ['\\beta', '베타'], ['\\infty', '무한대'], ['\\degree', '도', '\\square\\degree'], ['\\angle', '각'], ['\\triangle', '삼각형'],
    ['\\overline{#0}', '선분'], ['\\overrightarrow{#0}', '벡터', '\\overrightarrow{\\rule{0pt}{.95em}\\square}'], ['\\overset{\\cdot}{#0}', '순환소수 점'], ['\\perp', '수직'], ['\\parallel', '평행'], ['\\equiv', '합동'], ['\\backsim', '닮음'], ['\\to', '화살표'],
    ['\\in', '원소'], ['\\subset', '부분집합'], ['\\cap', '교집합'], ['\\cup', '합집합'], ['\\varnothing', '공집합'], ['\\sin', '사인'], ['\\cos', '코사인'], ['\\tan', '탄젠트'],
    ['\\log_{#?}{#?}', '로그'], ['\\lim_{#?\\to #?}', '극한'], ['\\sum_{#?}^{#?}', '시그마', '\\footnotesize\\sum_{\\square}^{\\square}'], ['\\int_{#?}^{#?}', '적분'], ['{}_{#?}\\mathrm{P}_{#?}', '순열'], ['{}_{#?}\\mathrm{C}_{#?}', '조합'], ['\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}', '행렬'], ["f'\\left(x\\right)", '도함수'],
];
// ── 수식이 든 글 칸 끝

const ruleBoxes = () => [...$('rule-area').querySelectorAll('.math-box')];
let chipNow = null;   // 수식 편집기로 고치는 중인 조각

// 공책 줄(.lined)은 28px 간격이다. 시그마처럼 키 큰 수식은 위아래를 띄워 그 줄의 높이가 28의 배수가 되게 한다.
// 글자 밑선은 화면 배율에 따라 칸 위에서 18px쯤(17~19)이다. 키 큰 수식이 있는 줄은 밑선이 어디든 합이 딱 맞게 17이나 19로 잡는다.
const fitLines = new ResizeObserver(list => {
    for (const { target: chip } of list) {
        const strut = chip.matches('.lined .math-chip') && [...chip.querySelectorAll('.strut')].at(-1);
        if (!strut) continue;
        const z = pageZoom(), box = chip.getBoundingClientRect(), more = px => 28 * Math.ceil(Math.max(0, px) / 28);
        const down = (box.bottom - strut.getBoundingClientRect().bottom) / z - (parseFloat(getComputedStyle(strut).verticalAlign) || 0), up = box.height / z - down;
        const above = more(up - 22), below = more(down - 9), base = below ? 19 : 17;   // 위로 조금 넘치는 것은 윗줄의 빈 곳에 걸쳐도 글자와 닿지 않는다
        chip.style.marginTop = above || below || up > 17 ? `${base + above - up}px` : '';
        chip.style.marginBottom = above || below ? `${28 - base + below - down}px` : '';
    }
});
const fitChips = area => area.querySelectorAll('.math-chip').forEach(chip => fitLines.observe(chip));   // 글자(HTML)로 넣은 수식용

function mathChip(tex) {
    const chip = Object.assign(document.createElement('span'), { className: 'math-chip', contentEditable: 'false' });
    chip.dataset.tex = tex;
    katex.render(drawTex(tex), chip, { throwOnError: false, strict: false });
    fitLines.observe(chip);
    return chip;
}

function saveBox(box) {
    const text = boxText(box).replace(/\n$/, '');   // 마지막 줄바꿈은 브라우저가 커서 자리로 붙인 것이다
    if (!text) box.replaceChildren();
    if (box.id === 'q-model') qData[curQ].model = text;
    else qData[curQ].rules[ruleBoxes().indexOf(box)] = text;
    autosave();
}

// 커서가 있는 곳에, 커서가 이 칸에 없으면 글 끝에 새 수식을 넣는다
function addMath(box) {
    const chip = mathChip(''), sel = getSelection();
    if (box.contains(sel.focusNode) && !sel.focusNode.parentElement.closest('.math-chip')) {
        const range = sel.getRangeAt(0);
        range.collapse(false);
        range.insertNode(chip);
    } else box.append(chip);
    editMath(chip);
}

function addRuleMath() {
    if (!qData[curQ].rules.length) addRule('');
    addMath(ruleBoxes().find(box => box.contains(getSelection().focusNode)) || ruleBoxes().at(-1));
}

function editMath(chip) {
    chipNow = chip;
    openModal('modal-math');
    $('math-field').value = editLines(chip.dataset.tex).replace(/\\vec(?={)/g, '\\overrightarrow').replace(/\\dot(?={)/g, '\\overset{\\cdot}');
    $('math-field').focus();
}

function applyMath() {
    const tex = addBraces(saveLines($('math-field').value.replace(/\\?\$/g, '').trim()));
    if (tex.includes('\\placeholder')) {
        $('math-field').focus();
        $('math-field').executeCommand('moveToNextPlaceholder');
        return toast('아직 채우지 않은 빈칸이 있습니다.', 'error');
    }
    const chip = mathChip(tex);
    chipNow.replaceWith(chip);
    chipNow = chip;
    closeModal('modal-math');
}

$('modal-math').addEventListener('close', () => {
    const box = chipNow.closest('.math-box'), next = chipNow.nextSibling;
    if (!chipNow.dataset.tex) chipNow.remove();   // 새로 넣다가 닫았거나 다 지운 수식
    chipNow = null;
    box.normalize();
    if ($('rule-form').contains(box)) saveBox(box);   // 채점 결과의 칸은 [저장]을 눌러야 저장된다
    box.focus();
    getSelection().collapse(box, next?.parentNode === box ? [...box.childNodes].indexOf(next) : box.childNodes.length);
});

$('rule-form').addEventListener('input', e => saveBox(e.target));
for (const area of [$('rule-form'), $('result-detail')]) {
    area.addEventListener('click', e => { const chip = e.target.closest('.math-chip'); if (chip) editMath(chip); });
    area.addEventListener('dragstart', e => e.preventDefault());
    // 직접 쓰거나 붙여 넣은 $...$ 는 칸을 벗어날 때 진짜 모양으로 바꾼다
    area.addEventListener('focusout', e => {
        if (chipNow || !e.target.matches('.math-box')) return;
        e.target.normalize();
        if ([...e.target.childNodes].some(n => /\$[^$]+\$/.test(n.data))) fillBox(e.target, boxText(e.target));
    });
    // 수식이 든 글을 복사하면 $...$ 글자로 담아, 다른 칸에 붙여 넣어도 수식이 되게 한다
    for (const type of ['copy', 'cut']) area.addEventListener(type, e => {
        if (!e.target.closest?.('.math-box')) return;
        e.preventDefault();
        e.clipboardData.setData('text/plain', boxText(getSelection().getRangeAt(0).cloneContents()));
        if (type === 'cut') document.execCommand('delete');
    });
}

MathfieldElement.fontsDirectory = MathfieldElement.soundsDirectory = null;   // 글꼴은 katex.min.css 것을 같이 쓴다
$('math-field').mathVirtualKeyboardPolicy = 'manual';
$('math-field').placeholderSymbol = '□';   // 원래 기호(▢)는 수식 글꼴에 없어 크기가 안 맞고 위가 잘린다
// 다른 창에 있다가 빈칸을 바로 누르면 selection-change가 안 와서 focusin도 본다
for (const type of ['selection-change', 'focusin', 'pointerup']) $('math-field').addEventListener(type, () => $('math-field').classList.toggle('on-blank', $('math-field').getValue($('math-field').selection) === '\\placeholder{}'));
// MathLive는 로그 밑의 글자를 하나만 지워도 로그를 통째로 지운다. 그 글자만 지우고, 마지막 글자였으면 빈칸으로 바꾼다.
$('math-field').addEventListener('beforeinput', e => {
    const mf = e.target, at = mf.position, info = i => mf.getElementInfo(i), depth = info(at)?.depth;
    if (e.inputType !== 'deleteContentBackward' || !mf.selectionIsCollapsed || !depth || !mf.getValue(at - 1, at)) return;
    let log = at + 1;
    while (info(log).depth >= depth) log++;
    if (!/^\\(log|ln)_/.test(info(log).latex)) return;
    mf.selection = { ranges: [[at - 1, at]] };
    if (info(at - 1).latex || log > at + 1) return;
    e.preventDefault();
    mf.insert('\\placeholder{}', { selectionMode: 'placeholder' });
    mf.classList.add('on-blank');   // 고른 자리가 그대로라 selection-change가 안 온다
});
// 빈칸에 쓴 것을 다 지우면 빈칸 네모를 되돌려 놓는다 (안 그러면 속이 빈 수식이 그대로 저장된다)
$('math-field').addEventListener('input', ({ target: mf, inputType = '' }) => {
    if (!inputType.startsWith('delete') || !mf.selectionIsCollapsed) return;
    const [here, next] = [0, 1].map(i => mf.getElementInfo(mf.position + i));
    if (here?.depth && !here.latex && next.latex !== '{}' && (next.depth < here.depth || next.depth === here.depth && !next.latex)) mf.insert('\\placeholder{}', { selectionMode: 'placeholder' });
});
$('math-field').menuItems = [];   // 오른쪽 버튼 메뉴(색상·글꼴 등)는 쓰지 않는다
$('math-field').mathModeSpace = '\\;';   // 스페이스바로 한 칸 띄우기
$('math-field').addEventListener('keydown', e => {
    const mf = $('math-field'), blankSpace = e.key === ' ' && mf.classList.contains('on-blank');   // 빈칸이 띄어쓰기로 덮이지 않게
    if (e.isComposing || mf.mode !== 'math' || e.key !== 'Enter' && !blankSpace) return;
    e.preventDefault();
    e.stopPropagation();
    if (blankSpace) return;
    const before = mf.value;
    mf.executeCommand('addRowAfter');   // 연립식·행렬 안에서는 식을 한 줄 더한다
    if (mf.value !== before) return;
    let end = mf.position;              // 분수·지수 안이면 밖으로 나와서 줄을 바꾼다
    while (mf.getElementInfo(end).depth) end++;
    mf.position = end;
    mf.executeCommand('addRowAfter');
}, true);
$('math-keys').innerHTML = MATH_KEYS.map(([tex, name, face = tex], i) => `<button data-key="${i}" title="${name}" aria-label="${name}" class="btn btn-line !px-1 !py-0 h-[38px] font-normal">${katex.renderToString(drawTex(face.replace(/#[@0?]/g, '\\square ')))}</button>`).join('');
$('math-keys').addEventListener('mousedown', e => e.preventDefault());   // 수식 칸의 커서를 잃지 않게
$('math-keys').addEventListener('click', e => {
    const key = e.target.closest('button')?.dataset.key;
    if (key) $('math-field').insert(MATH_KEYS[key][0], { focus: true });
});

function openRef() {
    $('ref-frame').src ||= '/ref_guide';
    openModal('modal-ref');
}
// 참고 기준 창에서 [추가]를 누르면 여기로 온다
function addRef(text) {
    addRule(text);
    toast(`${qData[curQ].title}에 기준을 넣었습니다.${text.includes('○○') ? ' ○○를 알맞은 말로 바꿔 주세요.' : ''}`);
}

// ── 답안 영역 ─────────────────────────────────────────────────────────
let cropQ = 0, cropper = null, currentPage = null;
let scale = 1, moveX = 0, moveY = 0;

function pickPdf(input) {
    const file = input.files[0];
    input.value = '';
    if (file) uploadPdf(file);
}
function dropPdf(e) {
    e.preventDefault();
    if (e.dataTransfer.files[0]) uploadPdf(e.dataTransfer.files[0]);
}

function uploadPdf(file) {
    if (!file.name.toLowerCase().endsWith('.pdf')) return toast('PDF 파일만 불러올 수 있습니다.', 'error');
    if (run) return toast('채점 중에는 답안을 바꿀 수 없습니다. 먼저 채점을 중단해 주세요.', 'error');
    const upload = async () => {
        $('student-list').innerHTML = '<div class="empty">답안지를 읽는 중입니다<span class="dots"><i></i><i></i><i></i></span></div>';
        try {
            const body = new FormData();
            body.append('file', file);
            const res = await fetch('/api/upload_pdf', { method: 'POST', body });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error);
            stuList = data.files.map((f, i) => rename({ filename: f.filename, results: {} }, '1반', i + 1));
            currentPage = null;
            toast(`답안지 ${stuList.length}장을 불러왔습니다.`);
            autosave();
            if (stuList.length > 1) openClasses();
        } catch (e) { toast(e.message, 'error'); }
        renderAll();
    };
    if (!hasResults()) return upload();
    ask('답안 불러오기', '지금 답안지와 채점 결과가 새 답안지로 바뀝니다.<br><span class="text-stone font-medium">지금 결과가 필요하면 먼저 왼쪽 위 [저장]을 눌러 주세요.</span>', [['불러오기', upload]]);
}

// ── 학급 설정 ─────────────────────────────────────────────────────────
// 불러온 답안지는 모두 1반이다. [학급 설정] 창에서 반마다 마지막 답안지를 정하면 그 뒤가 다음 반이 된다.
const rename = (st, cls, num) => Object.assign(st, { class: cls, num, name: `${cls} ${num}번` });
const classNo = st => parseInt(st.class) || 0;
const isFirst = i => !i || stuList[i].class !== stuList[i - 1].class;   // 반의 첫 답안지인가
function classEnd(i) { do i++; while (i < stuList.length && !isFirst(i)); return i; }   // i번째 답안지가 든 반이 끝나는 곳

// from반부터 번호가 이어지는 반들을 by만큼 민다
function shiftClasses(from, by) {
    let to = from;
    while (stuList.some(st => classNo(st) === to)) to++;
    stuList.filter(st => classNo(st) >= from && classNo(st) < to).forEach(st => rename(st, `${classNo(st) + by}반`, st.num));
}

function splitClass(i) {
    const no = classNo(stuList[i]), skip = stuList[i].num - 1, part = stuList.slice(i, classEnd(i));
    shiftClasses(no + 1, 1);
    part.forEach(st => rename(st, `${no + 1}반`, st.num - skip));
}

function mergeClass(i) {
    const no = classNo(stuList[i]), prev = stuList[i - 1], add = prev.num + 1 - stuList[i].num;
    stuList.slice(i, classEnd(i)).forEach(st => rename(st, prev.class, st.num + add));
    shiftClasses(no + 1, -1);
}

// i번째 답안지에서 시작하는 반을 end번째 답안지 바로 앞까지로 바꾼다. 결석 번호와 뒤 반의 첫 번호는 그대로 둔다.
function moveClassEnd(i, end) {
    const now = classEnd(i);
    if (now === stuList.length) return splitClass(end);
    if (end === classEnd(now)) return mergeClass(now);   // 뒤 반을 다 가져오면 그 반은 없어진다
    const mine = stuList[i].class, { class: next, num: first } = stuList[now], add = stuList[now - 1].num + 1 - first;
    const part = stuList.slice(i, classEnd(now)), nums = part.map((st, j) => st.num + (i + j < now ? 0 : add));
    part.forEach((st, j) => i + j < end ? rename(st, mine, nums[j]) : rename(st, next, nums[j] - nums[end - i] + first));
}

// 반 숫자를 고치면 뒤의 반들도 함께 밀린다. 앞의 반과 겹치면 고치지 않는다.
function setClassNo(i, no) {
    const diff = no - classNo(stuList[i]), before = new Set(stuList.slice(0, i).map(classNo)), rest = stuList.slice(i);
    if (!(no > 0) || rest.some(st => classNo(st) + diff < 1 || before.has(classNo(st) + diff))) return false;
    rest.forEach(st => rename(st, `${classNo(st) + diff}반`, st.num));
    return true;
}
// ── 학급 설정 끝 (test_classes.js 가 여기까지 읽어 점검한다) ──────────

const pageIndex = () => stuList.findIndex(st => st.filename === currentPage);
function classesChanged() { renderStudents(); renderClassOptions(); autosave(); }

let cutAt = 0;   // 학급 설정 창에서 고른 반의 첫 답안지
// 마지막 반까지는 끝까지 되돌아갈 수 있고, 가운데 반은 지나치다 없애지 않게 한 장을 남긴다
const cutMax = i => { const n = stuList.length, end = classEnd(i), next = end < n ? classEnd(end) : n; return next === n ? n : next - 1; };
const CUT_ROW = `<div class="row py-1.5" onclick="pickCut(+this.dataset.i)">
    <span class="flex items-center gap-1.5"><input type="number" onfocus="pickCut(cutRow(this))" onchange="editClassNo(cutRow(this), parseInt(this.value))" aria-label="반" class="fld no-spin w-10 py-0.5 text-center font-bold text-[12px]">반</span>
    <span class="flex items-center gap-1.5 tabular-nums"><span class="w-7 text-right"></span>~<input type="number" onfocus="pickCut(cutRow(this))" onchange="setCut(cutRow(this), parseInt(this.value))" aria-label="마지막 답안지" class="fld no-spin w-12 py-0.5 text-center font-bold text-[12px]">페이지</span>
    <span class="w-10 text-right"></span>
    <button onclick="event.stopPropagation(); joinCut(cutRow(this))" class="btn-x" data-tip="앞 반과 합치기" aria-label="앞 반과 합치기">✖</button></div>`;
const cutRow = el => +el.closest('.row').dataset.i;

function openClasses() {
    cutAt = 0;
    renderCuts();
    openModal('modal-class');
}
function renderCuts() {
    const list = $('cut-list'), starts = [...stuList.keys()].filter(isFirst);
    while (list.children.length > starts.length) list.lastElementChild.remove();
    while (list.children.length < starts.length) list.insertAdjacentHTML('beforeend', CUT_ROW);   // 쓰던 칸을 그대로 두어야 누르던 것이 끊기지 않는다
    starts.forEach((i, k) => {
        const row = list.children[k], [no, end] = row.querySelectorAll('input');
        row.dataset.i = i;
        no.value = classNo(stuList[i]);
        end.value = classEnd(i);
        row.children[1].firstElementChild.textContent = i + 1;
        row.children[2].textContent = `${classEnd(i) - i}명`;
        row.lastElementChild.classList.toggle('invisible', !k);
    });
    pickCut(cutAt);
}
function pickCut(i) {
    const end = classEnd(cutAt = i), bar = $('cut-bar');
    [...$('cut-list').children].forEach(row => row.classList.toggle('active', +row.dataset.i === i));
    [bar.min, bar.max, bar.value] = [i + 1, cutMax(i), end];
    $('cut-prev').disabled = end <= i + 1;
    $('cut-next').disabled = end >= cutMax(i);
    showCut(end);
}
// 반이 바뀌는 곳의 답안지 두 장
function showCut(end) {
    const mine = stuList[cutAt], after = stuList[classEnd(cutAt)];
    const page = (st, title) => `<b>${title}</b><div>${st ? `<img src="/uploads/${encodeURIComponent(st.filename)}" alt="">` : `<p>아래 화살표 버튼을 이용하여<br>각 반을 구분해주세요</p>`}</div>`;
    $('cut-last').innerHTML = page(stuList[end - 1], `${mine.class} 마지막 답안지 <span>${end}페이지</span>`);
    $('cut-first').innerHTML = stuList[end] ? page(stuList[end], `${after?.class || `${classNo(mine) + 1}반`} 첫 답안지 <span>${end + 1}페이지</span>`) : page(null, '공란 페이지입니다');
}
function setCut(i, end) {
    if (!(end > i && end <= cutMax(i))) toast(`${i + 1}페이지부터 ${cutMax(i)}페이지 사이로 적어 주세요.`, 'error');
    else if (end !== classEnd(i)) { moveClassEnd(i, end); classesChanged(); }
    renderCuts();
}
function joinCut(i) {
    cutAt = [...stuList.keys()].findLast(j => j < i && isFirst(j));
    mergeClass(i);
    classesChanged();
    renderCuts();
}
function editClassNo(i, no) {
    if (setClassNo(i, no)) classesChanged();
    else toast('앞에 이미 있는 반이거나 쓸 수 없는 숫자입니다.', 'error');
    renderCuts();
}

function renderStudents() {
    const now = pageIndex();
    $('stu-tools').classList.toggle('hidden', !stuList.length);   // 답안이 없을 때는 점선 칸 안에 [파일 선택]이 있다
    $('student-list').innerHTML = stuList.map((st, i) => `
        <div class="row py-1.5 ${i === now ? 'active' : ''}" onclick="loadPage(stuList[${i}].filename)">
            <span class="mx-auto flex items-center gap-1.5 tabular-nums">${esc(st.class)}<input type="number" value="${esc(st.num)}" onclick="event.stopPropagation()" onchange="setNumber(${i}, parseInt(this.value))" aria-label="번호" class="fld no-spin w-11 py-0.5 text-center font-bold text-[12px]">번</span>
            <button onclick="event.stopPropagation(); deleteStudent(${i})" class="btn-x" aria-label="학생 삭제">✖</button>
        </div>`).join('') || `<div class="empty drop-here"><span>답안지 <b class="text-coral">PDF</b> 파일을 여기로<br>끌어다 놓으세요</span><button onclick="$('pdf-upload').click()" class="btn btn-main py-2.5 px-5">${icon('folder-open')}파일 선택</button></div>`;
}

// 위아래 화살표로 답안지를 넘긴다
function stepPage(by) {
    const next = stuList[pageIndex() + by];
    if (!next) return;
    loadPage(next.filename);
    $('student-list').querySelector('.row.active').scrollIntoView({ block: 'nearest' });
}

// i번째부터 그 반 끝까지 번호를 by만큼 민다
function shiftNumbers(i, by) { stuList.slice(i, classEnd(i)).forEach(st => rename(st, st.class, st.num + by)); }

function setNumber(i, num) {
    if (num > 0) {
        shiftNumbers(i, num - stuList[i].num);
        autosave();
    }
    renderStudents();
}

function deleteStudent(i) {
    if (run) return toast('채점 중에는 학생을 지울 수 없습니다. 먼저 채점을 중단해 주세요.', 'error');
    const remove = renumber => {
        const [gone] = stuList.splice(i, 1);
        if (renumber && stuList[i]?.class === gone.class) shiftNumbers(i, -1);
        viewS = 0;
        if (gone.filename === currentPage) stuList.length ? loadPage(stuList[Math.min(i, stuList.length - 1)].filename) : unloadPage();
        renderStudents(); renderClassOptions();
        autosave();
        toast('학생을 지웠습니다.');
    };
    ask('학생 삭제', `${esc(stuList[i].name)} 답안을 지울까요?<br><span class="text-stone font-medium">같은 반 뒤 학생들의 번호를 어떻게 할지 골라 주세요.</span>`,
        [['번호 당기기', () => remove(true)], ['번호 그대로', () => remove(false)]]);
}

function deleteAllStudents() {
    if (!stuList.length) return toast('지울 답안지가 없습니다.', 'error');
    ask('모든 답안지 삭제', '모든 학생의 답안지와 채점 결과가<br>이 컴퓨터에서 완전히 지워집니다. 지울까요?', [['모두 삭제', async () => {
        if (!await clearAnswers()) return;
        renderAll();
        autosave();
        toast('모든 답안지를 지웠습니다.');
    }, 'btn-red']]);
}

function unloadPage() {
    currentPage = null;
    cropper?.destroy();
    cropper = null;
    $('viewer').removeAttribute('src');
}

// 문항 고르기 목록
function renderCropTools() {
    $('crop-q').innerHTML = qData.map((q, i) => `<option value="${i}">${q.title}</option>`).join('');
    $('crop-q').value = cropQ;
    $('canvas-wrapper').style.setProperty('--q', JSON.stringify(qData[cropQ].title));   // 영역 이름표
}

function loadPage(filename) {
    currentPage = filename;
    renderStudents();
    cropper?.destroy();
    cropper = null;
    const img = $('viewer');
    img.onload = () => {
        if (currentPage !== filename) return;
        cropper?.destroy();
        cropper = new Cropper(img, {
            viewMode: 1, autoCrop: false, zoomable: false, toggleDragModeOnDblclick: false,
            ready: () => setCropQ(cropQ),
            cropend: storeCrop,
        });
    };
    img.onerror = () => toast('이 학생의 답안지 그림이 이 컴퓨터에 없습니다.', 'error');
    img.src = `/uploads/${encodeURIComponent(filename)}`;
}

function storeCrop() {
    const box = cropper.getData(true);
    if (box.width < 10 || box.height < 10) return showBox(qData[cropQ].cropData);   // 실수로 살짝 끈 것
    qData[cropQ].cropData = box;
    autosave();
}

function showBox(box) {
    if (!cropper?.ready) return;
    if (box) cropper.crop().setData(box);
    else cropper.clear();
}

function setCropQ(i) {
    cropQ = curQ = (i + qData.length) % qData.length;
    renderQuestions();
    showBox(qData[cropQ].cropData);
}

// 답안지 확대(휠·아래 단추)·이동(오른쪽 끌기·스크롤 막대). 자르기 부품은 확대를 모르므로 마우스 좌표를 되돌려서 다시 보내 준다.
{
    const viewport = $('viewport'), wrapper = $('canvas-wrapper'), barX = $('pan-x'), barY = $('pan-y');
    // 답안지가 화면보다 크면 가장자리가 화면 끝에서 멈추고, 작으면 늘 가운데에 있다. 그래서 답안지가 사라지지 않는다.
    const hold = (move, view, start, size) => {
        const room = view - size * scale;
        return (room > 0 ? room / 2 : Math.max(room, Math.min(0, move + start * scale))) - start * scale;
    };
    const apply = () => {
        if (cropper?.ready && viewport.clientWidth) {
            const page = cropper.getCanvasData();
            moveX = hold(moveX, viewport.clientWidth, page.left, page.width);
            moveY = hold(moveY, viewport.clientHeight, page.top, page.height);
            barX.firstElementChild.style.width = `${Math.floor(page.width * scale)}px`;
            barY.firstElementChild.style.height = `${Math.floor(page.height * scale)}px`;
            barX.scrollLeft = -moveX - page.left * scale;
            barY.scrollTop = -moveY - page.top * scale;
            // 영역 이름표는 영역 왼쪽 위에 달되, 그 자리가 화면 밖이면 영역 안에서 보이는 곳까지 따라온다
            const box = cropper.getCropBoxData(), keep = pageZoom() / scale;
            const inside = (out, size, tag) => `${Math.max(0, Math.min(out, size - tag * keep))}px`;
            if (box.width) {
                wrapper.classList.toggle('tag-in', moveY / scale + box.top < 24 * keep);
                wrapper.style.setProperty('--tag-x', inside(-moveX / scale - box.left, box.width, 72));
                wrapper.style.setProperty('--tag-y', inside(-moveY / scale - box.top, box.height, 24));
            }
        }
        wrapper.style.setProperty('--scale', scale);
        wrapper.style.transform = `translate(${moveX}px, ${moveY}px) scale(${scale})`;
        $('zoom-now').textContent = `${Math.round(scale * 100)}%`;
    };
    // (x, y)에 있던 곳은 그대로 두고 크기를 바꾼다
    const zoomTo = (next, x, y) => {
        next = Math.max(0.5, Math.min(5, next));
        moveX = x - (x - moveX) * next / scale;
        moveY = y - (y - moveY) * next / scale;
        scale = next;
        apply();
    };
    viewport.addEventListener('ready', apply);   // 다른 답안지를 열었을 때
    viewport.addEventListener('crop', apply);    // 영역을 그리거나 옮길 때
    new ResizeObserver(apply).observe(viewport);
    // 스크롤 막대를 끌면 답안지를 옮긴다. apply가 막대를 맞춰 놓을 때도 오므로 1px 안쪽 차이는 넘긴다.
    for (const bar of [barX, barY]) bar.addEventListener('scroll', () => {
        if (!cropper?.ready) return;
        const page = cropper.getCanvasData(), x = -barX.scrollLeft - page.left * scale, y = -barY.scrollTop - page.top * scale;
        if (bar === barX ? Math.abs(x - moveX) <= 1 : Math.abs(y - moveY) <= 1) return;
        if (bar === barX) moveX = x; else moveY = y;
        apply();
    });
    let panFrom = null, from = null, resending = false;
    const resend = (e, x, y) => {
        const r = wrapper.getBoundingClientRect();
        const init = { bubbles: true, cancelable: true, clientX: r.left + (x - r.left) / scale, clientY: r.top + (y - r.top) / scale, button: e.button, buttons: e.buttons };
        resending = true;
        e.target.dispatchEvent(e.type.startsWith('pointer') ? new PointerEvent(e.type, { ...init, pointerId: e.pointerId }) : new MouseEvent(e.type, init));
        resending = false;
    };

    viewport.addEventListener('contextmenu', e => e.preventDefault());
    viewport.addEventListener('wheel', e => {
        e.preventDefault();
        const r = viewport.getBoundingClientRect();
        zoomTo(scale + (e.deltaY < 0 ? 0.15 : -0.15), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    // [−][+]는 25%씩 바꾸고, 가운데 숫자를 누르면 100%로 돌아간다
    $('zoom-bar').addEventListener('click', e => {
        const by = +e.target.closest('button')?.dataset.zoom;
        zoomTo(by ? (Math.round(scale * 4) + by) / 4 : 1, viewport.clientWidth / 2, viewport.clientHeight / 2);
    });

    const onPointer = e => {
        if (resending) return;
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();
        if (e.type.endsWith('down')) panFrom = e.button === 2 ? { x: e.clientX - moveX, y: e.clientY - moveY } : null;
        if (panFrom) {
            if (e.type.endsWith('up') || e.type === 'pointercancel') panFrom = null;
            else { moveX = e.clientX - panFrom.x; moveY = e.clientY - panFrom.y; apply(); }
            return;
        }
        if (e.type.endsWith('down')) from = { x: e.clientX, y: e.clientY };
        else if (from && e.clientX !== from.x && e.clientY !== from.y) {
            // 자르기 부품은 끌기의 첫 움직임을 버린다. 빨리 끌면 영역이 짧아지므로 1픽셀짜리 움직임을 먼저 보낸다.
            resend(e, from.x + Math.sign(e.clientX - from.x), from.y + Math.sign(e.clientY - from.y));
            from = null;
        }
        resend(e, e.clientX, e.clientY);
    };
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup'].forEach(t => viewport.addEventListener(t, onPointer, { capture: true }));
    window.addEventListener('mouseup', () => { panFrom = null; });
}

let testJob = null;   // 마지막으로 누른 테스트. 창을 닫고 다른 문항을 테스트하면 앞서 보낸 것의 늦은 결과를 버린다.

// 지금 보이는 학생의 이 문항만 채점해 창에 보여 준다. 점수는 저장하지 않는다.
async function testGrade() {
    const st = stuList.find(s => s.filename === currentPage), q = qData[cropQ], box = $('test-result');
    if (!st) return toast('먼저 답안을 불러와 주세요.', 'error');
    if (!q.cropData) return toast('먼저 답안지에서 이 문항의 답안 영역을 정해 주세요.', 'error');
    if (!aiReady(testGrade)) return;
    const job = testJob = {};
    $('test-title').textContent = `${q.title} 채점 테스트`;
    $('test-img').src = cropUrl(st, q);
    box.innerHTML = '<div class="empty">AI가 채점하는 중입니다<span class="dots"><i></i><i></i><i></i></span></div>';
    openModal('modal-test');
    try {
        const data = await (await post('/api/grade', { filename: st.filename, questions: [q] })).json();
        if (job !== testJob) return;
        if (data.stop) throw new Error(data.reason);
        const r = data.results[0];
        box.innerHTML = `<div class="flex items-baseline gap-2 mb-2"><span class="mr-auto font-semibold text-stone">${esc(st.name)}</span>
                <b class="text-[26px] leading-none font-extrabold">${r.score === '보류' ? '보류' : `${r.score}점`}</b><span class="font-semibold text-stone">/ ${q.max_score}점</span></div>
            <b>판독 문장</b><p class="mb-3">${markWords(r.ocr_text, r)}</p><b>채점 근거</b><p>${markWords(r.reason)}</p>`;
    } catch (e) {
        if (job === testJob) box.innerHTML = `<div class="empty text-coral">채점하지 못했습니다.<br>${esc(e.message)}</div>`;
    }
    loadUsage();
}

// ── 채점 실행 ─────────────────────────────────────────────────────────
const AI_WORKERS = 4;   // 구독 AI에 한꺼번에 보내는 학생 수
let run = null;         // 진행 중인 채점 {paused, done, total}. 바뀌거나 없어지면 앞선 채점은 스스로 멈추고 늦게 온 결과를 버린다.

const isScored = r => Number.isInteger(r?.score);
const isOver = (r, j) => isScored(r) && r.score > qData[j].max_score;
const needsCheck = (r, j) => !!r && (r.score === '보류' || isOver(r, j) || (!r.checked && r.ambiguous?.length > 0));
const activeQs = () => qData.map((q, j) => j).filter(j => qData[j].cropData);
const isDone = st => activeQs().length > 0 && activeQs().every(j => isScored(st.results[j]));
const finalScore = st => baseScore + sum(Object.values(st.results).filter(isScored).map(r => r.score));

function cropUrl(st, q) {
    const { x, y, width, height } = q.cropData;
    return `/crop/${encodeURIComponent(st.filename)}?${new URLSearchParams({ x, y, width, height })}`;
}

// AI를 쓸 수 있는지 보고, 처음이면(always면 매번) 유의사항을 먼저 보여 준다. [채점 시작]을 누르면 하려던 일(next)을 이어서 한다.
function aiReady(next, always) {
    const problem = aiProblem();
    if (problem) { toast(problem, 'error'); return false; }
    const blank = activeQs().find(j => qData[j].rules.some(r => r.includes('○○')));   // 참고 기준에서 넣고 안 채운 곳
    if (blank !== undefined) { toast(`[채점 기준]에서 ${qData[blank].title}의 ○○를 알맞은 말로 바꿔 주세요.`, 'error'); return false; }
    if (!always && ui.consent?.includes(aiProvider)) return true;
    const notes = [`답안 영역의 그림과 채점 기준이 <b class="text-[#2563EB]">${AI_OPTIONS[aiProvider].company}</b>에 전송됩니다.`, '답안 영역에 학생 이름 및 학번이 들어가지 않도록 주의하세요.'];
    ask('AI 채점 유의사항', `<div class="flex flex-col gap-2 text-[12.5px] whitespace-nowrap">${notes.map((text, i) => `<div class="flex items-center gap-2"><span class="flex items-center justify-center w-[18px] h-[18px] rounded-full bg-brand-600 text-white font-bold text-[11px] shrink-0">${i + 1}</span><span>${text}</span></div>`).join('')}</div>`,
        [['채점 시작', () => { setUi({ consent: [...new Set([...(ui.consent || []), aiProvider])] }); next(); }]]);
    return false;
}

function openBatch() {
    if (!stuList.length) return toast('먼저 [답안 영역]에서 답안을 불러와 주세요.', 'error');
    if (!activeQs().length) return toast('먼저 [답안 영역]에서 문항별 답안 영역을 정해 주세요.', 'error');
    aiReady(pickBatch, true);
}

function pickBatch() {
    $('batch-questions').innerHTML = qData.map((q, j) => `
        <label class="flex items-center gap-2.5 px-3 py-2 border border-surface-200 rounded-lg font-semibold whitespace-nowrap ${q.cropData ? 'cursor-pointer' : 'opacity-50'}">
            <input type="checkbox" value="${j}" ${q.cropData ? 'checked' : 'disabled'} class="chk-custom">${q.title}
            <span class="ml-auto text-[12px] text-stone">${q.cropData ? `${stuList.filter(st => isScored(st.results[j])).length} / ${stuList.length}명` : '답안 영역 없음'}</span>
        </label>`).join('');
    $('batch-exist').classList.toggle('hidden', !activeQs().some(j => stuList.some(st => isScored(st.results[j]))));
    syncBatchAll();
    openModal('modal-batch');
    $('batch-questions').scrollTop = 0;
}

// 문항을 다 골랐으면 [전체 선택]에 체크를, 일부만 골랐으면 가로줄을 보인다
function syncBatchAll() {
    const boxes = [...$('batch-questions').querySelectorAll('input:enabled')], on = boxes.filter(b => b.checked).length;
    $('batch-all').checked = on === boxes.length;
    $('batch-all').indeterminate = on > 0 && on < boxes.length;
}

function startBatch() {
    const picked = [...$('batch-questions').querySelectorAll('input:checked')].map(b => +b.value);
    if (!picked.length) return toast('채점할 문항을 골라 주세요.', 'error');
    const again = document.querySelector('[name="batch-mode"]:checked').value === 'all';
    const tasks = stuList.map(st => ({ st, picks: picked.filter(j => again || !isScored(st.results[j])) })).filter(t => t.picks.length);
    closeModal('modal-batch');
    if (!tasks.length) return toast('이미 모두 채점되어 있습니다.');
    runGrading(tasks);
}

async function runGrading(tasks) {
    const me = run = { paused: false, done: 0, total: sum(tasks.map(t => t.picks.length)) };
    showTab('tab-result');
    let next = 0;
    const worker = async () => {
        while (run === me && next < tasks.length) {
            if (me.paused) { await sleep(300); continue; }
            const task = tasks[next++];
            while (run === me && !await gradeStudent(me, task)) while (run === me && me.paused) await sleep(300);
        }
    };
    await Promise.all(Array.from({ length: AI_WORKERS }, worker));
    if (run !== me) return;
    run = null;
    loadUsage();
    if ($('result-detail').contains(chipNow || document.activeElement)) { renderProgress(); renderResultList(); }   // 고치던 글을 지우지 않게
    else renderResults();
    const left = checkList().length;
    toast(left ? `채점이 끝났습니다. [점검]에 ${left}개가 있습니다.` : '채점이 끝났습니다.');
}

// 한 학생의 문항들을 한 번에 채점한다. AI 한도가 차거나 로그인이 풀리면 멈추고 false → [이어서 채점] 때 이 학생부터 다시 한다.
async function gradeStudent(me, { st, picks }) {
    const questions = picks.map(j => qData[j]), images = questions.map(q => cropUrl(st, q));
    let results, failed = '';
    try {
        const data = await (await post('/api/grade', { filename: st.filename, questions })).json();
        if (run !== me) return true;
        if (data.stop) {
            me.paused = true;
            renderProgress();
            toast(data.reason, 'error');
            loadUsage();
            return false;
        }
        results = data.results;
    } catch (e) {
        if (run !== me) return true;
        failed = e.message;
        console.error('채점 실패', st.name, e);
    }
    picks.forEach((j, n) => {
        // 다시 채점하다 실패했으면 원래 점수를 지킨다
        if (failed && isScored(st.results[j])) return;
        st.results[j] = { ...(results?.[n] || { score: '보류', reason: `채점하지 못했습니다: ${failed}`, ocr_text: '', wrong: [], ambiguous: [] }), cropped_image: images[n] };
        refreshCard(st, j);
    });
    me.done += picks.length;
    autosave();
    renderProgress();
    renderResultListSoon();
    return true;
}

function stopGrading() {
    if (run) loadUsage();
    run = null;
    renderProgress();
}

function onGradeClick() {
    if (!run) return openBatch();
    if (run.paused && !aiReady(onGradeClick)) return;   // 멈춘 사이에 AI를 바꿨을 수 있다
    run.paused = !run.paused;
    if (run.paused) toast('지금 채점 중인 답안까지만 하고 잠시 멈춥니다.');
    renderProgress();
}

function renderProgress() {
    const qs = activeQs(), total = run?.total ?? stuList.length * qs.length;
    const done = run?.done ?? sum(stuList.map(st => qs.filter(j => isScored(st.results[j])).length));
    const percent = total ? done / total * 100 : 0, text = total ? `<span>${Math.floor(percent)}%</span><span>${done} / ${total}</span>` : '<span>대기 중</span>';
    const layer = 'absolute inset-0 flex items-center justify-between px-2.5';   // 같은 글자를 두 겹 놓고, 파란 겹은 찬 만큼만 보여 준다
    $('run-bar').innerHTML = `<div class="${layer}">${text}</div><div aria-hidden="true" class="${layer} bg-[#2563EB] text-white" style="clip-path:inset(0 ${100 - percent}% 0 0)">${text}</div>`;
    $('btn-grade').innerHTML = run && !run.paused ? `${icon('pause')}잠시 멈춤` : `<svg class="text-[#FACC15]"><use href="#i-play"/></svg>${run ? '이어서 채점' : done && done < total ? '남은 답안 채점' : '전체 채점 시작'}`;
    $('btn-stop').classList.toggle('hidden', !run);
}

function resetResults() {
    if (!hasResults()) return toast('지울 채점 결과가 없습니다.', 'error');
    ask('채점 초기화', '모든 학생의 채점 결과를 지울까요?<br><span class="text-stone font-medium">답안지와 채점 기준은 그대로 남습니다.</span>', [['초기화', () => {
        stopGrading();
        stuList.forEach(st => { st.results = {}; });
        renderResults();
        autosave();
        toast('채점 결과를 지웠습니다.');
    }, 'btn-red']]);
}

// ── 채점 결과 ─────────────────────────────────────────────────────────
let view = 'Q';          // Q 문항별, S 학생별, C 점검
let viewQ = 0, viewS = 0, classFilter = '';
let cardAt = 0;          // 하나씩 볼 때(ui.oneByOne) 몇 번째 답안인지

const inClass = (st, name) => !name || st.class === name;
const shownStudents = () => stuList.filter(st => inClass(st, classFilter));
const checkList = () => shownStudents().flatMap(st => activeQs().filter(j => needsCheck(st.results[j], j)).map(j => ({ st, j })));

$('view-toggle').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b && keepEdits()) { view = b.dataset.view; cardAt = 0; renderResults(); }
});

// 지금 보기에 나올 답안들
function viewCards() {
    if (view === 'Q') return activeQs().includes(viewQ) ? shownStudents().map(st => ({ st, j: viewQ })) : [];
    if (view === 'S') return stuList[viewS] ? activeQs().map(j => ({ st: stuList[viewS], j })) : [];
    return checkList();
}
const cardId = (st, j) => `${stuList.indexOf(st)}-${j}`;
const findCard = id => $('result-detail').querySelector(`[data-card="${id}"]`);

// [모아 보기]와 [하나씩 보기]를 바꾼다. 보고 있던 답안은 그대로 이어서 보여 준다.
$('page-mode').addEventListener('click', e => {
    const one = e.target.closest('button')?.dataset.one, detail = $('result-detail');
    if (one === undefined || !!one === !!ui.oneByOne || !keepEdits()) return;
    if (one) cardAt = [...detail.children].findIndex(c => c.getBoundingClientRect().bottom > detail.getBoundingClientRect().top + 40);
    setUi({ oneByOne: !!one });
    renderResults();
    if (!one) detail.children[cardAt]?.scrollIntoView({ block: 'start' });
});

function turnPage(by) {
    if (!keepEdits()) return;
    cardAt += by;
    renderResults();
}

// 몇 번째 답안인지 적는다. 채점 중에 [점검]이 늘거나 줄어도 보고 있는 답안을 기준으로 다시 센다.
function renderPager() {
    const cards = viewCards(), shown = $('result-detail').querySelector('.result')?.dataset.card;
    const now = cards.findIndex(({ st, j }) => cardId(st, j) === shown);
    if (ui.oneByOne && now >= 0) cardAt = now;
    const [prev, text, next] = $('pager').children;
    $('pager').classList.toggle('hidden', !ui.oneByOne || !cards.length);
    text.textContent = `${cardAt + 1} / ${cards.length}`;
    prev.disabled = cardAt <= 0;
    next.disabled = cardAt >= cards.length - 1;
}

function renderClassOptions() {
    const names = [...new Set(stuList.map(st => st.class))].sort((a, b) => a.localeCompare(b, 'ko', { numeric: true }));
    const options = names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    $('class-filter').innerHTML = `<option value="">전체 학급</option>${options}`;
    $('print-class').innerHTML = options;
    if (!names.includes(classFilter)) classFilter = '';
    $('class-filter').value = classFilter;
}

function renderResults() {
    document.querySelectorAll('#view-toggle button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    renderProgress();
    const students = shownStudents(), qs = activeQs();
    if (!qs.includes(viewQ)) viewQ = qs[0] ?? 0;
    if (!students.includes(stuList[viewS])) viewS = Math.max(0, stuList.indexOf(students[0]));

    let cards = viewCards();
    cardAt = Math.max(0, Math.min(cardAt, cards.length - 1));
    if (ui.oneByOne) cards = cards.slice(cardAt, cardAt + 1);
    document.querySelectorAll('#page-mode button').forEach(b => b.classList.toggle('active', !!b.dataset.one === !!ui.oneByOne));
    $('result-title').textContent = { Q: '', S: stuList[viewS]?.name || '학생별', C: '점검' }[view];
    $('result-detail').innerHTML = cards.map(({ st, j }) => cardHtml(st, j)).join('') || emptyResult();
    fitChips($('result-detail'));
    $('result-detail').scrollTop = 0;
    renderResultList();
    if (view === 'C') $('result-list').querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}

const emptyResult = () => `<div class="empty m-auto !text-[15px]">${view === 'C' && hasResults() ? '점검할 답안이 없습니다.' : '아직 결과가 없습니다.<br>[답안 영역]에서 답안을 불러오고 영역을 정한 뒤 채점해 주세요.'}</div>`;

function renderResultList() {
    renderPager();
    const checks = checkList();
    $('check-count').textContent = checks.length;
    $('check-count').classList.toggle('hidden', !checks.length);
    if (view === 'C') {
        $('result-list').innerHTML = checks.map(({ st, j }, n) =>
            `<div class="row ${ui.oneByOne && n === cardAt ? 'active' : ''}" onclick="goCheck('${cardId(st, j)}')">${esc(st.name)}<span class="text-[11.5px] opacity-75">${qData[j].title}</span></div>`).join('');
    } else if (view === 'Q') {
        $('result-list').innerHTML = activeQs().map(j => {
            const done = shownStudents().filter(st => isScored(st.results[j])).length;
            return `<div class="row ${j === viewQ ? 'active' : ''}" onclick="if (keepEdits()) { viewQ = ${j}; renderResults(); }">${qData[j].title}<span class="text-[11.5px] opacity-75">${done} / ${shownStudents().length}</span></div>`;
        }).join('') || '<div class="empty">답안 영역을 정한 문항이 없습니다.</div>';
    } else {
        $('result-list').innerHTML = shownStudents().map(st => {
            const i = stuList.indexOf(st), held = Object.values(st.results).some(r => r.score === '보류');
            const badge = held ? '<span class="badge badge-red">보류</span>' : `<span class="badge">${isDone(st) ? `${finalScore(st)}점` : '대기'}</span>`;
            return `<div class="row ${i === viewS ? 'active' : ''}" onclick="if (keepEdits()) { viewS = ${i}; renderResults(); }">${esc(st.name)}${badge}</div>`;
        }).join('') || '<div class="empty">학생이 없습니다.</div>';
    }
    drawResultBubble();
}
// 채점 중에 목록을 계속 새로 그리면 누르는 순간 바뀌어 클릭이 안 먹으므로 천천히 그린다
let listTimer = null;
function renderResultListSoon() {
    listTimer ??= setTimeout(() => { listTimer = null; if (activeTab === 'tab-result') renderResultList(); }, 1200);
}

const safeImage = url => /^\/(crop|uploads)\/[\w.%-]+(\?[\w.=&%-]*)?$/.test(url || '') ? esc(url) : '';

function cardHtml(st, j) {
    const i = stuList.indexOf(st), q = qData[j], r = st.results[j], one = ui.oneByOne;   // 하나씩 볼 때는 그림과 글 칸을 화면에 꽉 차게 키운다
    const name = view === 'Q' ? st.name : view === 'S' ? q.title : `${st.name} · ${q.title}`;
    if (!r) return `<div class="result flex items-center justify-between font-semibold" data-card="${i}-${j}"><b>${esc(name)}</b>
        <span class="flex items-center gap-2 text-stone text-[12px]">대기 중<button onclick="gradeByHand(${i}, ${j})" class="btn btn-line btn-sm">직접 채점</button></span></div>`;
    const image = safeImage(r.cropped_image), size = one ? 'lined min-h-[5.6rem] text-[14px]' : 'p-2.5 [align-content:safe_center] min-h-[4rem] max-h-40 text-[12.5px]';
    return `
        <article class="result ${one ? 'grow shrink-0 flex flex-col' : ''}" data-card="${i}-${j}">
            <div class="flex items-center gap-2">
                <b class="card-name">${esc(name)}</b>
                ${r.edited ? '<span class="badge">수정됨</span>' : ''}
                ${r.score === '보류' ? '<span class="badge badge-red">보류</span>' : ''}
                ${isOver(r, j) ? '<span class="badge badge-red">배점 초과</span>' : ''}
                ${!r.checked && r.ambiguous?.length ? '<span class="badge badge-yellow">애매한 글자</span>' : ''}
            </div>
            ${image ? `<img src="${image}" alt="${esc(name)} 답안" loading="lazy" onclick="openZoom(this.getAttribute('src'))" style="aspect-ratio:auto ${+q.cropData.width}/${+q.cropData.height}" class="cursor-zoom-in w-full ${one ? 'max-h-[calc(var(--vh)*40)]' : 'max-h-48'} object-contain rounded-lg rounded-tl-none border border-[#8A8A8A] bg-[#B5B5B5]">` : '<div class="empty bg-white rounded-lg rounded-tl-none">답안 그림이 없습니다.</div>'}
            <div class="grid grid-cols-[minmax(0,1fr)_108px] gap-x-3 gap-y-2.5 mt-3 ${one ? 'grow grid-rows-[1fr_auto]' : ''}" onkeydown="cardKey(event, ${i}, ${j})">
                <label class="${one ? 'col-span-2' : ''} flex flex-col text-[12px] font-bold text-text-main">판독 문장
                    <div contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="판독 문장" class="r-ocr math-box fld mt-1 flex-1 overflow-y-auto text-text-main ${size}">${markWords(r.ocr_text, r)}</div></label>
                <label class="row-start-2 flex flex-col text-[12px] font-bold text-text-main">채점 근거
                    <div contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="채점 근거" class="r-reason math-box fld mt-1 flex-1 overflow-y-auto text-text-main ${size}">${markWords(r.reason)}</div></label>
                <div class="${one ? 'col-start-2 row-start-2 flex flex-col gap-2.5' : 'contents'}">
                <label class="col-start-2 row-start-1 flex flex-col text-[12px] font-bold text-text-main"><span class="flex gap-1.5 whitespace-nowrap"><span class="w-[64px] text-center">점수</span>/ 배점</span>
                    <span class="mt-1 ${one ? 'h-[4.4rem]' : 'flex-1 max-h-[5.6rem]'} flex items-center gap-1.5 text-[14px] text-stone whitespace-nowrap"><input type="text" value="${esc(r.score)}" aria-label="점수, 배점 ${q.max_score}점" class="r-score fld self-stretch w-[64px] text-center font-bold text-[19px]" style="${isScored(r) ? '' : 'color:rgb(var(--coral))'}">/ ${q.max_score}</span></label>
                <button onclick="saveResult(${i}, ${j})" class="col-start-2 row-start-2 btn btn-main flex-col !gap-0.5 !text-[15px] ${one ? 'h-[4.4rem]' : 'mt-[calc(18px+.25rem)] max-h-[5.6rem]'}">${view === 'C' ? '확인' : '저장'}<span class="text-[10.5px] opacity-75">ENTER</span></button>
                </div>
            </div>
        </article>`;
}

// 카드 하나만 새로 그린다. 다른 카드에서 고치던 글이 날아가지 않게 하려는 것이다.
function refreshCard(st, j) {
    if (activeTab !== 'tab-result') return;
    const detail = $('result-detail'), old = findCard(cardId(st, j));
    if (view === 'C' && !needsCheck(st.results[j], j)) {
        old?.remove();
        if (detail.querySelector('.result')) return;
        if (old) renderResults();   // 하나씩 보던 중이면 다음 답안이 나온다
        else detail.innerHTML = emptyResult();
        return;
    }
    const fresh = Object.assign(document.createElement('div'), { innerHTML: cardHtml(st, j) }).firstElementChild;
    fitChips(fresh);
    if (old) { if (old.contains(chipNow || document.activeElement) && run) return; old.replaceWith(fresh); }
    else if (view === 'C' && inClass(st, classFilter) && !(ui.oneByOne && detail.querySelector('.result'))) { detail.querySelector('.empty')?.remove(); detail.append(fresh); }
}

function gradeByHand(i, j) {
    const st = stuList[i];
    st.results[j] = { score: '보류', reason: '', ocr_text: '', wrong: [], ambiguous: [], cropped_image: cropUrl(st, qData[j]) };
    refreshCard(st, j);
    renderResultList();
    findCard(`${i}-${j}`)?.querySelector('.r-score')?.select();
    autosave();
}

function cardKey(e, i, j) {
    if (e.isComposing) return;   // 한글을 다 쓰지 않았을 때의 Enter 는 글자 확정이다
    if ((e.key === 'Enter' && !e.shiftKey) || (e.ctrlKey && e.key.toLowerCase() === 's')) {
        e.preventDefault();
        e.stopPropagation();
        saveResult(i, j);
    }
}

// 카드에 지금 적혀 있는 점수와 글. changed는 저장된 것과 달라졌는지
function readCard(card) {
    const [i, j] = card.dataset.card.split('-'), r = stuList[i].results[j], raw = card.querySelector('.r-score').value.trim();
    const text = name => boxText(card.querySelector(name)).trim();
    const now = { score: /^\d+$/.test(raw) ? +raw : raw, reason: text('.r-reason'), ocr_text: text('.r-ocr') };
    return { r, now, max: qData[j].max_score, changed: Object.keys(now).some(k => String(now[k]) !== String(r[k] ?? '').replace(/\r/g, '').trim()) };
}

// 카드에 적힌 것을 저장한다. 점수가 잘못됐으면 알리고 false. 그대로 저장만 했으면 [수정됨]이 아니다.
function storeCard(card) {
    const { r, now, max, changed } = readCard(card);
    if (now.score !== '보류' && !(typeof now.score === 'number' && now.score <= max)) {
        card.querySelector('.r-score').select();
        toast(`점수 칸에는 0부터 ${max}까지의 정수나 '보류'만 넣을 수 있습니다.`, 'error');
        return false;
    }
    Object.assign(r, now, { checked: now.score !== '보류', edited: r.edited || changed });
    autosave();
    return true;
}

// 화면을 넘기기 전에, 고치고 [저장]을 안 누른 카드를 저장한다. 점수가 잘못된 카드가 있으면 false → 넘기지 않는다.
const keepEdits = () => [...$('result-detail').querySelectorAll('article.result')].every(card => !readCard(card).changed || storeCard(card));

function saveResult(i, j) {
    if (!storeCard(findCard(`${i}-${j}`))) return;
    toast('저장했습니다.');
    document.activeElement.blur();   // 채점 중에는 커서가 든 카드를 새로 그리지 않으므로, 저장한 카드에서는 커서를 뺀다
    refreshCard(stuList[i], j);
    renderResultList();
    renderProgress();
}

// [점검] 목록에서 고른 답안을 보여 준다
function goCheck(id) {
    if (ui.oneByOne) {
        if (!keepEdits()) return;
        cardAt = viewCards().findIndex(({ st, j }) => cardId(st, j) === id);
        renderResults();
    }
    goCard(findCard(id));
}

// 답안 카드를 화면 가운데로 데려와 점수를 바로 고칠 수 있게 한다
function goCard(card) {
    const score = card?.querySelector('.r-score');
    if (score) { card.scrollIntoView({ block: 'center' }); score.select(); }
}

// 수식은 진짜 모양으로 바꾸고, 틀린 말·애매한 말에 색을 칠한다. 긴 말부터 찾아 겹치지 않게 한다.
function markWords(text, { wrong, ambiguous } = {}) {
    const kind = new Map([['wrong', wrong], ['ambiguous', ambiguous]].flatMap(([name, list]) => (list || []).flatMap(w => String(w).split('$')).map(w => [w.trim(), name])).filter(([w]) => w));
    const words = [...kind.keys()].sort((a, b) => b.length - a.length);
    const find = new RegExp(`(${words.map(w => w.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')).join('|') || '(?!)'})`);
    return String(text || '').split(/(\$[^$]+\$)/).map(part => {
        if (!/^\$[^$]+\$$/.test(part)) return part.split(find).map(p => kind.has(p) ? `<span class="markup-${kind.get(p)}">${esc(p)}</span>` : esc(p)).join('');
        const tex = part.slice(1, -1), chip = mathChip(tex), seen = tex.replace(/\\[a-zA-Z]+/g, ' ');   // 'a'가 \frac 속의 a와 맞지 않게
        const hit = words.find(w => (w.includes('\\') ? tex : seen).includes(w));
        if (hit) chip.classList.add(`markup-${kind.get(hit)}`);
        return chip.outerHTML;
    }).join('');
}

function openZoom(url) {
    const img = $('zoom-img');
    img.src = url;
    openModal('modal-zoom');
    if (!url.startsWith('/crop/')) return;
    const sharp = new Image();   // 먼저 바로 보여 주고, 선명한 그림이 준비되면 바꿔 끼운다
    sharp.onload = () => { if (img.getAttribute('src') === url) img.src = sharp.src; };
    sharp.src = `${url}&sharp=1`;
}

// ── 채점 통계 ─────────────────────────────────────────────────────────
const average = list => list.length ? sum(list) / list.length : 0;

function renderStats() {
    const done = stuList.filter(isDone), scores = done.map(finalScore);
    $('stats-body').classList.toggle('hidden', !done.length);
    $('stats-empty').classList.toggle('hidden', !!done.length);
    if (!done.length) return;

    $('stats-tiles').innerHTML = [['학년 평균', `${average(scores).toFixed(2)} 점`], ['최고 총점', `${Math.max(...scores)} 점`, 'text-emerald-600'], ['채점 인원', `${done.length} 명`]].map(([name, value, color = '']) => `
        <div class="p-5 rounded-xl border border-line bg-surface-50 text-center"><div class="mb-1 text-[13px] font-bold text-stone">${name}</div><b class="text-2xl font-black ${color}">${value}</b></div>`).join('');
    const pass = j => Math.round(done.filter(st => st.results[j].score === qData[j].max_score).length / done.length * 100);   // 만점을 받은 학생의 비율
    $('stats-q').innerHTML = `<thead><tr><th>문항</th>${activeQs().map(j => `<th>${j + 1}번</th>`).join('')}</tr></thead>
        <tbody><tr><td class="font-bold">통과율</td>${activeQs().map(j => `<td>${pass(j)}%</td>`).join('')}</tr></tbody>`;
    $('stats-class').innerHTML = [...$('print-class').options].map(({ value: name }) => {
        const s = done.filter(st => st.class === name).map(finalScore);
        return `<tr><td class="font-bold">${esc(name)}</td><td>${s.length}</td>${s.length
            ? `<td class="font-bold text-emerald-600">${Math.max(...s)}</td><td class="font-bold text-coral">${Math.min(...s)}</td><td class="font-black">${average(s).toFixed(2)} 점</td>` : '<td>-</td>'.repeat(3)}</tr>`;
    }).join('');
}

// ── 인쇄·엑셀 ─────────────────────────────────────────────────────────
const DESIGN = [['circleSize', '정답 동그라미'], ['triangleSize', '부분 점수 세모'], ['slashSize', '오답 빗금'], ['scoreSize', '총점 글자']];
const SIZES = [['아주 작게', .6], ['작게', .8], ['보통', 1], ['크게', 1.3], ['아주 크게', 1.6]];   // 채점 표시 크기 다섯 단계
const sizeStep = key => SIZES.reduce((best, [, size], n) => Math.abs(size - designSettings[key]) < Math.abs(SIZES[best][1] - designSettings[key]) ? n : best, 0);

function openDesign() {
    $('design-sliders').innerHTML = DESIGN.map(([key, name], n) => `
        <label class="block font-semibold"><span class="flex justify-between">${name}<b>${SIZES[sizeStep(key)][0]}</b></span>
            <input type="range" max="${SIZES.length - 1}" value="${sizeStep(key)}" aria-valuetext="${SIZES[sizeStep(key)][0]}" class="w-full accent-[#2563EB]" oninput="setDesign(${n}, SIZES[this.value][1]); this.ariaValueText = this.previousElementSibling.lastElementChild.textContent = SIZES[this.value][0]"></label>`).join('');
    openModal('modal-design');
    drawPreview();
}

function setDesign(n, value) {
    designSettings[DESIGN[n][0]] = value;
    $('design-preview').querySelector('.sheet')?.style.setProperty(`--${DESIGN[n][0]}`, value);
    moveOnSheet(n === 3 ? '[role=img]' : '.mark', 0, 0);   // 키운 글자가 종이 밖으로 나가면 안으로 들이고, 점선 테두리를 크기에 맞춘다
    if (n < 3 && activeQs().length < 3) drawPreview(n);   // 문항이 적어 세 표시를 다 못 보여 줄 때는 지금 고치는 표시를 보여 준다
    autosave();
}

// 미리보기의 총점('[role=img]')이나 동그라미·세모·빗금 전부('.mark')를 화면에서 dx, dy만큼 옮긴다.
// 총점은 글자가, 동그라미·세모·빗금은 모두의 가운데가 종이 밖으로 나가지 않는다
function moveOnSheet(target, dx, dy) {
    const sheet = $('design-preview').querySelector('.sheet');
    if (!sheet) return;
    const paper = sheet.getBoundingClientRect(), score = target !== '.mark';
    const boxes = [...sheet.querySelectorAll(target)].map(el => el.getBoundingClientRect()).map(b => score ? b : new DOMRect(b.x + b.width / 2, b.y + b.height / 2));
    if (!boxes.length || !paper.height) return;
    const x = Math.max(paper.left - Math.min(...boxes.map(b => b.left)), Math.min(paper.right - Math.max(...boxes.map(b => b.right)), dx)) / paper.width * 100;
    const y = Math.max(paper.top - Math.min(...boxes.map(b => b.top)), Math.min(paper.bottom - Math.max(...boxes.map(b => b.bottom)), dy)) / paper.height * 100;
    if (score) { designSettings.scoreX -= x; designSettings.scoreY += y; }
    else { designSettings.markX += x; designSettings.markY += y; }
    ['scoreX', 'scoreY', 'markX', 'markY'].forEach(key => sheet.style.setProperty(`--${key}`, designSettings[key]));
    if (!score) {   // 동그라미·세모·빗금을 한꺼번에 둘러싼 점선. 종이를 넘는 쪽은 종이 끝에 맞춘다
        const now = [...sheet.querySelectorAll('.mark')].map(el => el.getBoundingClientRect()), gap = (gaps, size) => `${Math.max(0, Math.min(...gaps) / size * 100)}%`;
        sheet.querySelector('.mark-box').style.inset = [gap(now.map(b => b.top - paper.top), paper.height), gap(now.map(b => paper.right - b.right), paper.width), gap(now.map(b => paper.bottom - b.bottom), paper.height), gap(now.map(b => b.left - paper.left), paper.width)].join(' ');
    }
}

$('design-preview').addEventListener('pointerdown', e => {
    const el = e.target.closest('[role=img], .mark-box');
    if (!el || e.button) return;
    const target = el.matches('.mark-box') ? '.mark' : '[role=img]', at = el.parentElement.querySelector(target);
    const held = at.getBoundingClientRect(), x = e.clientX - held.left, y = e.clientY - held.top;   // 잡은 자리
    el.setPointerCapture(e.pointerId);
    el.onpointermove = e => { const now = at.getBoundingClientRect(); moveOnSheet(target, e.clientX - x - now.left, e.clientY - y - now.top); };
    el.onlostpointercapture = () => { el.onpointermove = null; autosave(); };
});

// 지금 학생의 답안지에 표시를 얹어 본다. 크기를 견줄 수 있게 점수와 상관없이 동그라미·세모·빗금을 차례로 놓는다.
async function drawPreview(first = 0) {
    const st = stuList[viewS], box = $('design-preview'), img = st && await loadSheet(st), qs = activeQs();
    if (!img) return box.innerHTML = `<div class="empty">${st ? '답안지 그림이 이 컴퓨터에 없습니다.' : '답안을 불러오면<br>여기에 미리보기가 나옵니다.'}</div>`;
    box.innerHTML = sheetHtml(img, j => qData[j].max_score * [1, .5, 0][(qs.indexOf(j) + first) % 3], baseScore + sum(qs.map(j => qData[j].max_score)));
    Object.assign(box.firstElementChild.style, { width: `${A4}px`, zoom: Math.min(box.clientWidth / A4, box.clientHeight / (A4 * img.naturalHeight / img.naturalWidth)), aspectRatio: img.naturalWidth / img.naturalHeight });
    box.querySelector('[role=img]').insertAdjacentHTML('beforebegin', qs.length ? '<div class="mark-box"></div>' : '');   // 총점보다 아래에 두어 겹쳐도 총점을 잡을 수 있다
    moveOnSheet('.mark', 0, 0);
}

const A4 = 794;   // 인쇄할 때 종이 너비(px). 미리보기도 이 너비로 그린 뒤 줄여야 표시 크기가 인쇄와 같다

const loadSheet = st => new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `/uploads/${encodeURIComponent(st.filename)}`;
});

// 색연필로 쓴 숫자 그림(score.webp)에서 한 글자씩 오려 이어 붙인다. 칸은 0~9 순서이고, 숫자 옆 여백은 겹친다.
// 같은 숫자가 이어져도 똑같아 보이지 않게 결이 다른 세 줄을 돌아가며 쓴다. 넓이는 글자마다 다르다.
const SCORE_W = [126, 57, 123, 123, 143, 130, 91, 100, 128, 114];
const scoreHtml = total => [...String(total)].map((d, n) =>
    `<span style="zoom:.22;position:relative;overflow:hidden;width:${SCORE_W[d] + 64}px;height:240px;margin:0 -32px"><img src="/static/score.webp" alt="" style="position:absolute;max-width:none;left:${d * -210}px;top:${n % 3 * -240}px"></span>`).join('');

// 답안지 한 장에 채점 표시와 총점을 얹은 모양. 정한 영역의 왼쪽 위 모서리에서 markX·markY만큼 옮긴 곳이 채점 표시의 가운데가 된다
function sheetHtml(img, scoreOf, total) {
    const marks = activeQs().map(j => {
        const q = qData[j], score = scoreOf(j);
        const [file, size, key] = score >= q.max_score ? ['circle', 120, 'circleSize'] : score > 0 ? ['triangle', 120, 'triangleSize'] : ['slash', 140, 'slashSize'];
        return `<img class="mark" src="/static/${file}.png" style="position:absolute;left:clamp(0%,${q.cropData.x / img.naturalWidth * 100}% + var(--markX)*1%,100%);top:clamp(0%,${q.cropData.y / img.naturalHeight * 100}% + var(--markY)*1%,100%);width:${size}px;height:${size}px;max-width:none;transform:translate(-50%,-50%) scale(var(--${key}));mix-blend-mode:multiply;opacity:.9">`;
    }).join('');
    return `<div class="sheet" style="position:relative;${Object.entries(designSettings).map(([key, v]) => `--${key}:${v}`).join(';')}"><img src="${img.src}" style="width:100%;display:block">${marks}
        <div role="img" aria-label="${total}점" style="position:absolute;right:calc(var(--scoreX)*1%);top:calc(var(--scoreY)*1%);display:flex;transform:rotate(-3deg) scale(var(--scoreSize));transform-origin:100% 0;mix-blend-mode:multiply;opacity:.9">${scoreHtml(total)}</div></div>`;
}

function openPrint() {
    if (!stuList.length) return toast('인쇄할 답안지가 없습니다.', 'error');
    $('print-student').innerHTML = stuList.map((st, i) => `<option value="${i}">${esc(st.name)}</option>`).join('');
    $('print-student').value = viewS;
    $('print-all').textContent = `답안지 ${stuList.length}장을 모두 인쇄합니다.`;
    openModal('modal-print');
}

async function startPrint() {
    const kind = document.querySelector('[name="print-target"]:checked').value;
    const targets = kind === 'all' ? stuList : kind === 'class' ? stuList.filter(st => st.class === $('print-class').value) : [stuList[$('print-student').value]];
    const left = targets.filter(st => !isDone(st));
    if (left.length) return toast(`아직 점수가 없는 학생이 있습니다: ${left.slice(0, 3).map(st => st.name).join(', ')}${left.length > 3 ? ` 외 ${left.length - 3}명` : ''}. 채점을 마친 뒤 인쇄해 주세요.`, 'error');
    closeModal('modal-print');

    const images = await Promise.all(targets.map(loadSheet));
    if (images.includes(null)) return toast('답안지 그림이 이 컴퓨터에 없어 인쇄할 수 없습니다.', 'error');

    $('print-container').innerHTML = targets.map((st, n) => `<div class="print-card">${sheetHtml(images[n], j => st.results[j].score, finalScore(st))}</div>`).join('');
    await Promise.all([...$('print-container').querySelectorAll('img')].map(img => img.decode()));
    window.onafterprint = () => { $('print-container').innerHTML = ''; };
    window.print();
}

// 엑셀 칸은 수식을 담지 못하므로, 수식이 든 글은 통째로 그림으로 그려 보낸다. {글: {src, w, h}}
async function mathImages(texts) {
    texts = [...new Set(texts)].filter(t => /\$[^$]+\$/.test(t || ''));
    if (!texts.length) return {};
    const dir = '/static/vendor/katex/', maxW = 400;
    let css = (await (await fetch(dir + 'katex.min.css')).text()).replace(/,url\([^)]+\.(woff|ttf)\) format\("\w+"\)/g, '');
    await Promise.all([...css.matchAll(/fonts\/[^)]+/g)].map(async ([font]) => {   // 그림 속에서는 바깥 글꼴을 못 쓰므로 글꼴을 넣어 준다
        const blob = await (await fetch(dir + font)).blob();
        const data = await new Promise(done => Object.assign(new FileReader(), { onload: e => done(e.target.result) }).readAsDataURL(blob));
        css = css.replace(font, data);
    }));
    const host = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:absolute;left:-9999px;top:0' }));
    host.innerHTML = texts.map(t => `<div style="width:max-content;max-width:${maxW}px;font:13.33px/1.5 'Malgun Gothic';color:#1E293B;white-space:pre-wrap;overflow-wrap:anywhere">${t.split(/(\$[^$]+\$)/).map(p => /^\$[^$]+\$$/.test(p) ? katex.renderToString(drawTex(p.slice(1, -1)), { output: 'html', throwOnError: false, strict: false }) : esc(p)).join('')}</div>`).join('');
    host.querySelectorAll('.cjk_fallback').forEach(el => { el.style.font = ".826em 'Malgun Gothic'"; });   // KaTeX가 1.21배로 키우는 만큼 줄인다
    host.getBoundingClientRect();   // 자리를 잡게 해서 쓰이는 글꼴을 읽어 오게 한다
    await document.fonts.ready;
    const images = {};
    for (const [n, box] of [...host.children].entries()) {
        const w = Math.max(box.offsetWidth, box.scrollWidth) + 1, h = box.scrollHeight + 2, k = Math.min(1, maxW / w);
        box.style.width = `${w}px`;
        const img = new Image();
        img.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * 3}" height="${h * 3}" viewBox="0 0 ${w} ${h}"><style>${css}</style><foreignObject width="${w}" height="${h}">${new XMLSerializer().serializeToString(box)}</foreignObject></svg>`);
        await img.decode();
        const canvas = Object.assign(document.createElement('canvas'), { width: w * 3, height: h * 3 });   // 인쇄해도 또렷하게 세 배로
        canvas.getContext('2d').drawImage(img, 0, 0);
        images[texts[n]] = { src: canvas.toDataURL(), w: w * k, h: h * k };
    }
    host.remove();
    return images;
}

async function exportExcel() {
    if (!hasResults()) return toast('저장할 채점 결과가 없습니다.', 'error');
    const rows = stuList.map(st => {
        const row = { 소속: st.class, 학생명: st.name, 총점: Object.values(st.results).some(r => !isScored(r)) ? '보류(확인요망)' : isDone(st) ? finalScore(st) : '채점 전' };
        qData.forEach((q, j) => {
            const r = st.results[j];
            if (r) Object.assign(row, { [`${q.title} 점수`]: r.score, [`${q.title} 사유`]: r.reason, [`${q.title} 판독내용`]: r.ocr_text });
        });
        return row;
    });
    const max_scores = Object.fromEntries(qData.map(q => [`${q.title} 점수`, q.max_score]));
    try {
        if (await saveFile('서논술형_채점결과', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx', async () => (await post('/api/export_excel', { rows, max_scores, images: await mathImages(stuList.flatMap(st => Object.values(st.results).map(r => r.reason))) })).blob())) toast('엑셀 파일로 저장했습니다.');
    } catch (e) { toast(`채점결과를 저장하지 못했습니다. ${e.message}`, 'error'); }
}

// ── 채점 모델 ───────────────────────────────────────────────────────────
const AI_OPTIONS = {
    codex: { label: 'ChatGPT(코덱스)', company: 'OpenAI', guide: 'https://learn.chatgpt.com/docs/codex/cli#getting-started' },   // guide: 스토어판이거나 자동 설치가 안 될 때 보여 줄 공식 안내
    claude: { label: 'Claude(코드)', company: 'Anthropic', guide: 'https://code.claude.com/docs/ko/setup#install-claude-code' },
    antigravity: { label: 'Gemini(안티그래비티)', company: 'Google', guide: 'https://antigravity.google/docs/cli' },
};
const AI_EFFORTS = { low: '낮음', medium: '보통 (추천)', high: '높음', xhigh: '매우높음' };   // 추론 정도
let aiProvider = 'antigravity', aiModels = {}, aiEffort = 'medium';
let aiStatus = {};          // {antigravity: {installing, installed, logged_in, models}, ...} 확인 전에는 비어 있음
let aiUsage = {};           // {codex: {rows: [{name, left, reset}, ...], busy, failed}, ...} 없으면 아직 안 읽음
let ui = {};                // 사용 안내 숨기기, 답안 전송 동의, 답안 하나씩 보기
let aiBefore = null;        // 고르는 창을 열 때의 선택. [적용]하지 않고 닫으면 이대로 되돌린다
let configLoaded = false;   // 설정을 못 읽었을 때 빈 값으로 덮어쓰지 않게 한다

function setUi(values) {
    Object.assign(ui, values);
    post('/api/set_ui', values).catch(e => console.error('화면 설정 저장 실패', e));
}

async function loadConfig() {
    const conf = await (await fetch('/api/get_config')).json();
    ({ ai_provider: aiProvider, ai_models: aiModels, ai_effort: aiEffort, ui } = conf);
    configLoaded = true;
    $('app-version').textContent = $('about-version').textContent = `v${conf.app_version}`;
    renderAi();
    Object.keys(AI_OPTIONS).forEach(checkAi);
}

function openAi() {
    if (!configLoaded) return toast('설정을 아직 읽지 못했습니다. 잠시 뒤에 다시 눌러 주세요.', 'error');
    aiBefore = { aiProvider, aiModels: { ...aiModels }, aiEffort };
    openModal('modal-ai');
    Object.keys(AI_OPTIONS).forEach(checkAi);   // 그사이 로그인했거나 풀렸을 수 있다
}

// 연결 전이라 모델 목록이 없을 때 이름표로 화면 이름을 만든다 (gemini-helium → Gemini Helium)
const modelName = id => (aiProvider === 'claude' ? `claude-${id}` : id).replaceAll('-', ' ').replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/^Gpt /, 'GPT-');

function renderAi() {
    $('ai-options').innerHTML = Object.entries(AI_OPTIONS).map(([id, opt]) => {
        const st = aiStatus[id];
        let state;
        if (!st) state = '<span class="text-[12px] text-stone">확인 중…</span>';
        else if (st.logged_in) state = '<span class="text-[12px] font-bold text-[#15803D]">✔ 연결됨</span>';
        else if (st.installed) state = `<button onclick="event.preventDefault(); loginAi('${id}')" class="btn btn-main btn-sm">로그인</button>`;
        else state = `<button onclick="event.preventDefault(); installAi('${id}')" ${st.installing ? 'disabled' : ''} class="btn btn-main btn-sm">${st.installing ? '설치 중…' : '설치하기'}</button>`;
        return `<label class="flex items-center gap-2.5 h-[46px] px-3 rounded-lg border font-bold cursor-pointer ${id === aiProvider ? 'border-[#2563EB] bg-[#EFF6FF]' : 'border-surface-200'}">
            <input type="radio" name="ai-provider" ${id === aiProvider ? 'checked' : ''} onchange="aiProvider = '${id}'; renderAi()" class="chk-custom">${opt.label}<span class="ml-auto shrink-0">${state}</span></label>`;
    }).join('');

    const models = aiStatus[aiProvider]?.models || [];
    let changed = false;
    if (models.length && !models.some(m => m[0] === aiModels[aiProvider])) {   // 새 판이 나왔거나 없어진 모델이면 같은 종류의 새 모델, 그것도 없으면 가운데 모델로 바꾼다
        const kind = id => id?.split('-').pop();
        const [id, name] = models.find(m => kind(m[0]) === kind(aiModels[aiProvider])) || models[models.length >> 1];
        aiModels[aiProvider] = id;
        if (!aiBefore) toast(`AI 모델이 새것으로 바뀌었습니다: ${name}`);
        changed = true;
    }
    const saved = aiModels[aiProvider];
    const efforts = models.find(m => m[0] === saved)?.[2] || Object.keys(AI_EFFORTS);
    if (!efforts.includes(aiEffort)) {   // 이 모델에 없는 추론 정도면 보통으로 돌린다
        aiEffort = efforts.includes('medium') ? 'medium' : efforts[0];
        changed = true;
    }
    if (changed && !aiBefore) saveAi();      // 고르는 창에서는 [적용]을 눌러야 저장한다
    $('ai-model').replaceChildren(...(models.length ? models : [[saved, modelName(saved)]]).map(m => new Option(m[1], m[0])));
    $('ai-model').value = saved;
    $('ai-effort').replaceChildren(...Object.keys(AI_EFFORTS).filter(e => efforts.includes(e)).map(e => new Option(AI_EFFORTS[e], e)));
    $('ai-effort').value = aiEffort;
    renderUsage();
}

// 옆 메뉴 아래에 보이는, 고른 AI의 남은 사용량
function renderUsage() {
    const st = aiStatus[aiProvider], u = aiUsage[aiProvider], line = text => `<div class="text-[11.5px] leading-snug text-white/70 break-keep">${text}</div>`;
    if (st?.logged_in && !u) return loadUsage();
    const day = d => ['오늘', '내일'][Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5)] || `${d.getDate()}일`;
    let body;
    if (!st) body = line('확인 중…');
    else if (!st.logged_in) body = line('[채점 모델]에서 연결하면 보입니다.');
    else if (u.rows) body = u.rows.map(r => {
        const reset = r.reset && new Date(r.reset * 1000), low = r.left <= 10;
        return `<div><div class="flex justify-between text-[12px] font-bold"><span>${esc(r.name)}</span><span class="${low ? 'text-[#F87171]' : ''}">${r.left}%</span></div>
            <div class="h-1.5 my-1 rounded-full bg-white/15 overflow-hidden"><div class="h-full rounded-full" style="width:${r.left}%; background:${low ? '#F87171' : '#60A5FA'}"></div></div>
            ${reset ? `<div class="usage-reset text-[10.5px] font-medium text-white/60">${day(reset)} ${reset.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })} 충전</div>` : ''}</div>`;
    }).join('');
    else body = line(u.failed ? '읽지 못했습니다. 다시 확인을 눌러 주세요.' : '확인 중…');
    $('ai-usage').innerHTML = `<div class="flex items-start justify-between"><div><div class="text-[12.5px] font-bold">남은 사용량</div><div class="text-[11px] font-medium text-white/60">${AI_OPTIONS[aiProvider].label}</div></div>
        ${u ? `<button onclick="loadUsage()" title="다시 확인" aria-label="사용량 다시 확인" class="p-1 -m-1 rounded text-white/70 hover:text-white cursor-pointer ${u.busy ? 'animate-spin' : ''}"><svg class="w-3.5 h-3.5"><use href="#i-refresh"/></svg></button>` : ''}</div>${body}`;
}

async function loadUsage() {
    const id = aiProvider, before = aiUsage[id];
    if (!aiStatus[id]?.logged_in || before?.busy) return;
    const u = aiUsage[id] = { rows: before?.rows, busy: true };   // 새로 읽는 동안에는 앞서 읽은 값을 보여 준다
    renderUsage();
    try {
        const res = await fetch(`/api/ai_usage/${id}`);
        if (!res.ok) throw new Error(`서버 오류 (${res.status})`);
        u.rows = (await res.json()).rows;
    } catch (e) {
        console.error('사용량 확인 실패', id, e);
        u.rows = null;      // 못 읽었으면 옛 값을 지금 값처럼 보여 주지 않는다
        u.failed = true;
    }
    u.busy = false;
    renderUsage();
}
setInterval(() => { if (run && !run.paused) loadUsage(); }, 60000);   // 채점하는 동안 1분마다

async function checkAi(id) {
    try { aiStatus[id] = await (await fetch(`/api/ai_status/${id}`)).json(); }
    catch (e) { console.error('AI 연결 확인 실패', id, e); }
    renderAi();
}

// 공식 설치 창을 띄우고(스토어판은 공식 안내만 보여 주고), 끝날 때까지 3초마다 확인
async function installAi(id) {
    const { label, guide } = AI_OPTIONS[id], guideButton = [['공식 안내 보기', () => openUrl(guide)]];
    let byHand;
    try { byHand = (await (await post(`/api/ai_install/${id}`)).json()).status === 'guide'; }
    catch (e) { return toast('설치 창을 열지 못했습니다.', 'error'); }
    if (byHand) ask(`${label} 설치 방법`, `<ol class="list-decimal pl-5 text-left flex flex-col gap-1.5 break-keep">
        <li>[공식 안내 보기]를 누르고 <b>Windows용(PowerShell)</b> 설치 명령을 복사합니다.</li>
        <li>키보드의 Windows 키를 누르고 <b>PowerShell</b>을 입력해 엽니다.</li>
        <li>복사한 명령을 붙여 넣고 Enter 키를 누릅니다.</li>
        <li>설치가 끝나면 [채점 모델]에 [로그인]이 나타납니다.</li></ol>`, guideButton, '닫기');
    else toast(`${label} 설치를 시작했습니다. 끝나면 알려 드립니다.`);
    await checkAi(id);
    while (aiStatus[id].installing || (byHand && !aiStatus[id].installed && $('modal-ai').open)) {
        await sleep(3000);
        await checkAi(id);
    }
    if (aiStatus[id].logged_in) toast(`${label} 설치가 끝났습니다. 바로 쓸 수 있습니다.`);
    else if (aiStatus[id].installed) toast(`${label} 설치가 끝났습니다. [로그인]을 눌러 주세요.`);
    else if (!byHand) ask('설치하지 못했습니다', `인터넷 연결을 확인하고 [설치하기]를 다시 눌러 주세요.<br><span class="text-stone font-medium">계속 안 되면 공식 안내를 보고 직접 설치해 주세요.</span>`, guideButton, '닫기');
}

// 공식 로그인 창을 띄우고, 로그인이 끝날 때까지 3초마다 확인 (최대 3분)
async function loginAi(id) {
    try { await post(`/api/ai_login/${id}`); }
    catch (e) { return toast('로그인 창을 열지 못했습니다.', 'error'); }
    toast(`열린 창에서 ${AI_OPTIONS[id].label}에 로그인해 주세요.`);
    for (let n = 0; n < 60 && !aiStatus[id]?.logged_in; n++) {
        await sleep(3000);
        await checkAi(id);
    }
}

// AI가 준비되지 않았으면 그 이유 (문제가 없으면 빈 글)
function aiProblem() {
    const st = aiStatus[aiProvider], label = AI_OPTIONS[aiProvider].label;
    if (!st || st.logged_in) return '';   // 아직 확인 중이면 서버가 다시 걸러 준다
    return st.installed ? `${label} 로그인이 필요합니다. [채점 모델]에서 로그인해 주세요.` : `${label}를 먼저 설치해야 합니다. [채점 모델]에서 [설치하기]를 눌러 주세요.`;
}

async function saveAi() {
    try { await post('/api/set_ai', { ai_provider: aiProvider, ai_models: aiModels, ai_effort: aiEffort }); return true; }
    catch (e) { toast(`설정을 저장하지 못했습니다. ${e.message}`, 'error'); return false; }
}

async function applyAi() {
    if (run && !run.paused && !ui.consent?.includes(aiProvider)) {   // 채점 중에 회사를 바꾸면 [이어서 채점]에서 답안을 보내도 되는지 먼저 묻는다
        run.paused = true;
        renderProgress();
    }
    if (!await saveAi()) return;
    aiBefore = null;
    closeModal('modal-ai');
    toast(run?.paused ? '적용했습니다. [이어서 채점]을 누르면 바꾼 AI로 채점합니다.' : '적용했습니다.');
}

$('modal-ai').addEventListener('close', () => {
    if (!aiBefore) return;
    ({ aiProvider, aiModels, aiEffort } = aiBefore);
    aiBefore = null;
    renderAi();
});

// ── 프로그램 정보·업데이트 ────────────────────────────────────────────
function openAbout() {
    openModal('modal-about');
    checkUpdate();
}

async function checkUpdate() {
    $('about-status').textContent = '업데이트를 확인하고 있습니다…';
    const res = await (await fetch('/api/check_update')).json().catch(() => ({ status: 'error' }));
    $('about-status').textContent = res.available ? `새 버전 ${res.version}이 나왔습니다.` : {
        latest: '지금이 가장 새 버전입니다.', store: 'Microsoft Store에서 자동으로 업데이트됩니다.',
        development: '만드는 중인 판이라 업데이트를 확인하지 않습니다.', error: '확인하지 못했습니다. 인터넷 연결을 확인해 주세요.' }[res.status];
    offerUpdate(res);
}

// 새 버전이 있으면 제목 줄에 [업데이트] 버튼을 두고 안내 창을 띄운다
function offerUpdate(update) {
    $('btn-update').classList.toggle('hidden', !update.available);
    $('btn-update').onclick = () => askUpdate(update);
    if (update.available) askUpdate(update);
}

function askUpdate({ current, version, notes = [] }) {
    if ($('modal-about').open) closeModal('modal-about');
    $('update-from').textContent = current;
    $('update-to').textContent = version;
    $('update-notes').replaceChildren(...notes.map(t => Object.assign(document.createElement('li'), { textContent: t })));
    $('update-notes-box').classList.toggle('hidden', !notes.length);
    const show = (busy, label, message) => {
        for (const id of ['update-ok', 'update-later', 'update-close']) $(id).disabled = busy;
        $('modal-update').closedBy = busy ? 'none' : 'closerequest';   // 받는 중에는 Esc 로도 닫히지 않는다
        $('update-progress').classList.toggle('hidden', !busy);
        $('update-ok').textContent = label;
        $('update-message').textContent = message;
    };
    show(false, '지금 업데이트', '작업한 내용은 자동 저장됩니다. 설치가 끝나면 프로그램이 자동 재시작됩니다.');
    $('update-ok').onclick = async () => {
        show(true, '받는 중…', '새 버전을 받는 중입니다.\n받기가 끝나면 프로그램이 종료되고, 별도 창에서 설치 진행 상황을 안내합니다.');
        stopGrading();
        try { await saveNow(); await post('/api/install_update', { version }); }   // 되면 곧 프로그램이 닫힌다
        catch (e) { show(false, '다시 시도', `업데이트를 시작하지 못했습니다.\n${e.message}`); }
    };
    openModal('modal-update');
}

function openLegal(title, file) {
    $('legal-title').textContent = title;
    $('legal-frame').src = `/static/${file}`;
    openModal('modal-legal');
}

function reportAi() {
    openUrl(`mailto:leekyunggo@ai.cne.go.kr?subject=${encodeURIComponent('[서논술형 채점] AI 답변 신고')}&body=${encodeURIComponent('어떤 답변이 잘못되었거나 불쾌했는지 적어 주세요.\n(학생 이름이나 답안 사진은 넣지 마세요.)\n\n')}`);
}

// ── 사용 안내 ─────────────────────────────────────────────────────────
const TOUR = [
    ['[data-action="ai"]', '채점 모델', '답안 채점에 사용할 AI를 선택합니다.'],
    ['[data-tab="tab-criteria"]', '채점 기준', '문항 배점 및 모범 답안을 작성합니다.'],
    ['[data-tab="tab-crop"]', '답안 영역', '답안지(PDF)의 채점 영역을 설정합니다.'],
    ['[data-tab="tab-result"]', '채점 실행', '채점을 시작하고 점수와 근거를 확인합니다.'],
    ['[data-tab="tab-stats"]', '채점 통계', '학급별 평균과 문항별 통과율을 확인합니다.'],
    ['#data-card', '열기·저장', '모든 채점 설정과 작업 중이던 과정을 저장하고 다시 엽니다.'],
    ['[data-action="reset"]', '전체 초기화', '채점 설정을 포함한 모든 결과를 초기화합니다.'],
    ['#app-version', '프로그램 정보', '현재 프로그램 버전 및 업데이트 안내'],
];
let tourStep = 0;

function placeTour() {
    const [target, title, text] = TOUR[tourStep], z = pageZoom(), pad = 4, R = 12;
    const r = document.querySelector(target).getBoundingClientRect(), card = $('tour-card');
    const x = r.left / z - pad, y = r.top / z - pad, w = r.width / z + pad * 2, h = r.height / z + pad * 2;
    Object.assign($('tour-spot').style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    $('tour-mask').setAttribute('d', `M0 0H9999V9999H0Z M${x + R} ${y}H${x + w - R}A${R} ${R} 0 0 1 ${x + w} ${y + R}V${y + h - R}A${R} ${R} 0 0 1 ${x + w - R} ${y + h}H${x + R}A${R} ${R} 0 0 1 ${x} ${y + h - R}V${y + R}A${R} ${R} 0 0 1 ${x + R} ${y}Z`);
    $('tour-title').textContent = title;
    $('tour-text').textContent = text;
    $('tour-step').textContent = `${tourStep + 1} / ${TOUR.length}`;
    $('tour-prev').classList.toggle('hidden', !tourStep);
    $('tour-next').textContent = tourStep === TOUR.length - 1 ? '시작하기' : '다음';
    card.style.left = `${r.right / z + 16}px`;
    card.style.top = `${Math.max(40, Math.min(r.top / z - 8, innerHeight / z - card.offsetHeight - 8))}px`;
}
function startTour() {
    tourStep = 0;
    $('tour-hide').checked = !!ui.hideTour;
    openModal('tour');
    placeTour();
    $('tour-next').focus();
}
function moveTour(d) {
    tourStep += d;
    if (tourStep >= TOUR.length) closeModal('tour');
    else placeTour();
}
$('tour').addEventListener('close', () => { if ($('tour-hide').checked !== !!ui.hideTour) setUi({ hideTour: $('tour-hide').checked }); });

// ── 시작 ──────────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (!document.querySelector('dialog[open]')) saveWork(); }
    if (/^Arrow(Up|Down)$/.test(e.key) && activeTab === 'tab-crop' && !e.target.closest('input, select, textarea') && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        stepPage(e.key === 'ArrowUp' ? -1 : 1);
    }
});
window.addEventListener('pywebviewready', () => {
    mountResizeHandles();
    winApi().is_maximized().then(setMaximized);
});

(async () => {
    setWork({});
    try {
        const work = await (await fetch('/api/get_autosave')).json();
        if (work.stuList && work.qData) setWork(work);
    } catch (e) {
        console.error('지난 작업 읽기 실패', e);
        toast('지난 작업을 읽지 못했습니다.', 'error');
    }
    try { await loadConfig(); }
    catch (e) { console.error('설정 읽기 실패', e); toast('설정을 읽지 못했습니다.', 'error'); }
    if (!ui.hideTour) startTour();
    const update = await (await fetch('/api/check_update')).json().catch(() => ({}));
    if (update.available && $('tour').open) closeModal('tour');
    offerUpdate(update);
})();
