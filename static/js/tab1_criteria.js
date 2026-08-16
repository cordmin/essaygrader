/**
 * [탭 1] 채점대상 설정 및 출제 문항 세부 설정 관리 모듈
 */

function addClass() {
    const area = document.getElementById('class-area');
    if (!area) return;
    const nextNum = area.children.length + 1;
    area.insertAdjacentHTML('beforeend', `
        <div class="class-row flex items-center gap-2 bg-surface-50 p-2 rounded-lg border border-line">
            <input type="number" class="class-name-input fld w-14 text-center font-bold text-brand-600 py-1" value="${nextNum}" min="1">
            <span class="text-stone font-bold text-[12.5px]">반</span>
            <div class="w-px h-4 bg-line mx-1"></div>
            <input type="number" class="class-size-input fld w-14 text-center font-bold text-text-main py-1" value="30" min="1">
            <span class="text-stone text-[12.5px] font-bold">명</span>
            <button onclick="this.parentElement.remove(); triggerBackendAutosave();" class="ml-auto text-[#F04A4A] hover:bg-[#F04A4A]/10 rounded font-bold px-2 py-0.5 cursor-pointer">✖</button>
        </div>
    `);
    triggerBackendAutosave();
}

function addQuestion() {
    const newIdx = AppState.qData.length;
    AppState.qData.push({
        id: "q_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
        title: `${newIdx + 1}번 문항`,
        max_score: 10,
        model: '',
        rules: "  [ 본 내용은 예시입니다. 이곳을 수정해서 사용하세요 ]\n\n 1. 이 문항은 부분 점수 없음. 부여 가능한 점수는 오직 0점, 10점 두 가지 뿐.\n 2. (조건 A)와 (조건 B)를 모두 서술해야 10점, 조건 둘 중 하나라도 누락거나 틀리면 무조건 0점 처리.\n 3. 맞춤법, 띄어쓰기, 문맥의 어색함 등을 이유로 감점 절대 금지. (조건 C)만 충족하면 무조건 만점 부여.",
        keywords: [],
        cropData: null
    });
    renderQList();
    selectQ(newIdx);
    triggerBackendAutosave();
}

function deleteQ(e, idx) {
    e.stopPropagation();
    if (AppState.qData.length <= 1) {
        return toast("최소 1개의 문항은 남겨두어야 합니다.");
    }
    AppState.qDeleteTargetIdx = idx;
    document.getElementById('q-delete-text').innerText = `'${AppState.qData[idx].title}'을(를) 삭제하시겠습니까?`;
    document.getElementById('modal-q-delete').classList.remove('hidden');

    document.getElementById('btn-confirm-q-delete').onclick = function() {
        closeModal('modal-q-delete');
        const targetIdx = AppState.qDeleteTargetIdx;

        // 1. 학생 채점 데이터 인덱스 키 재정렬 (Critical Bug 해결)
        reindexStudentResultsAfterQDelete(targetIdx);

        // 2. 문항 삭제 및 번호 갱신
        AppState.qData.splice(targetIdx, 1);
        AppState.qData.forEach((q, i) => { q.title = `${i + 1}번 문항`; });

        // 3. 선택 인덱스 보정
        if (AppState.curQ === targetIdx) {
            AppState.curQ = Math.max(0, targetIdx - 1);
        } else if (AppState.curQ > targetIdx) {
            AppState.curQ--;
        }

        renderQList();
        selectQ(AppState.curQ);
        if (typeof renderResultLists === 'function') renderResultLists();
        refreshOverallProgress();
        triggerBackendAutosave();
        toast("문항이 삭제되었습니다.");
    };
}

function renderQList() {
    const listEl = document.getElementById('q-list');
    const selEl = document.getElementById('sel-q');
    if (listEl) {
        listEl.innerHTML = AppState.qData.map((q, i) => `
            <div class="flex justify-between items-center p-2.5 rounded-lg border border-line cursor-pointer transition-colors ${AppState.curQ === i ? 'bg-brand-600 text-white font-bold' : 'bg-surface-0 hover:bg-surface-50 text-text-main font-semibold'}" onclick="selectQ(${i})">
                <span class="flex-1 text-[13px]">${q.title}</span>
                <button onclick="deleteQ(event, ${i})" class="${AppState.curQ === i ? 'text-white/80 hover:text-white' : 'text-[#F04A4A]'} font-bold px-1.5 rounded cursor-pointer">✖</button>
            </div>
        `).join('');
    }
    if (selEl) {
        selEl.innerHTML = AppState.qData.map((q, i) => `<option value="${i}">${q.title}</option>`).join('');
        if (AppState.curQ !== null && selEl.options[AppState.curQ]) {
            selEl.value = AppState.curQ;
        }
    }
}

function selectQ(idx) {
    try {
        saveData();
        AppState.curQ = idx;
        renderQList();
        const q = AppState.qData[idx];
        if (!q) return;

        const formEl = document.getElementById('q-form');
        const titleEl = document.getElementById('q-title');
        if (formEl) formEl.classList.remove('hidden');
        if (titleEl) titleEl.innerText = q.title + " 세부 설정";

        const elScore = document.getElementById('inp-score');
        const elModel = document.getElementById('inp-model');
        const elRule = document.getElementById('inp-rule');

        if (elScore) elScore.value = q.max_score || 0;
        if (elModel) elModel.value = q.model || '';
        if (elRule) elRule.value = q.rules || '';

        renderKw(q.keywords || []);
    } catch (e) {
        console.error("문항 전환 중 에러:", e);
    }
}

function renderKw(keywords) {
    const kwArea = document.getElementById('kw-area');
    if (!kwArea) return;
    kwArea.innerHTML = keywords.map((k, i) => `
        <div class="keyword-item flex items-center gap-2 bg-surface-50 p-2 rounded-lg border border-line">
            <input type="text" placeholder="키워드" value="${k.word || ''}" oninput="saveData()" class="kw-w fld flex-[2] p-1.5 text-[12.5px]">
            <input type="number" placeholder="점수" value="${k.point || ''}" oninput="saveData()" class="kw-p fld flex-1 p-1.5 text-[12.5px] text-center">
            <button onclick="deleteKw(${i})" class="text-[#F04A4A] hover:bg-[#F04A4A]/10 rounded font-bold px-2 py-0.5 cursor-pointer">✖</button>
        </div>
    `).join('');
}

function addKeyword() {
    if (AppState.curQ === null || !AppState.qData[AppState.curQ]) return;
    if (!AppState.qData[AppState.curQ].keywords) AppState.qData[AppState.curQ].keywords = [];
    AppState.qData[AppState.curQ].keywords.push({ word: '', point: '' });
    renderKw(AppState.qData[AppState.curQ].keywords);
    saveData();
}

function deleteKw(idx) {
    if (AppState.curQ === null || !AppState.qData[AppState.curQ]) return;
    AppState.qData[AppState.curQ].keywords.splice(idx, 1);
    renderKw(AppState.qData[AppState.curQ].keywords);
    saveData();
}

function saveData() {
    try {
        if (AppState.curQ === null || !AppState.qData[AppState.curQ]) return;
        const q = AppState.qData[AppState.curQ];
        const elScore = document.getElementById('inp-score');
        const elModel = document.getElementById('inp-model');
        const elRule = document.getElementById('inp-rule');

        if (elScore) q.max_score = parseInt(elScore.value, 10) || 0;
        if (elModel) q.model = elModel.value;
        if (elRule) q.rules = elRule.value;

        const items = document.querySelectorAll('.keyword-item');
        q.keywords = Array.from(items).map(item => ({
            word: item.querySelector('.kw-w').value.trim(),
            point: parseInt(item.querySelector('.kw-p').value, 10) || 0
        })).filter(k => k.word.length > 0);

        triggerBackendAutosave();
    } catch (e) {
        console.error("데이터 저장 중 에러:", e);
    }
}

async function saveSettings() {
    saveData();
    if (AppState.cropper && document.getElementById('sel-q')) {
        const selIdx = document.getElementById('sel-q').value;
        if (AppState.qData[selIdx]) {
            AppState.qData[selIdx].cropData = AppState.cropper.getData();
        }
    }

    const cInfo = Array.from(document.querySelectorAll('.class-row')).map(row => ({
        name: row.querySelector('.class-name-input').value.trim() + '반',
        size: parseInt(row.querySelector('.class-size-input').value, 10) || 0
    }));

    const dataStr = JSON.stringify({ 문항데이터: AppState.qData, 학급정보: cInfo }, null, 2);

    try {
        if (window.showSaveFilePicker) {
            const handle = await window.showSaveFilePicker({
                suggestedName: '채점기준_설정.json',
                types: [{ description: 'JSON 채점기준 파일', accept: { 'application/json': ['.json'] } }]
            });
            const writable = await handle.createWritable();
            await writable.write(dataStr);
            await writable.close();
            toast("채점기준 저장이 완료되었습니다.");
        } else {
            throw new Error('showSaveFilePicker 미지원');
        }
    } catch (err) {
        if (err.name !== 'AbortError') {
            const a = document.createElement('a');
            a.href = "data:text/json;charset=utf-8," + encodeURIComponent(dataStr);
            a.download = "채점기준_설정.json";
            a.click();
            a.remove();
            toast("채점기준 저장이 완료되었습니다.");
        }
    }
}

function loadSettings(input) {
    if (!input || !input.files || !input.files[0]) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const loaded = JSON.parse(e.target.result);
            const rawQData = loaded.문항데이터 || loaded.qData || (Array.isArray(loaded) ? loaded : null);
            if (rawQData && Array.isArray(rawQData)) {
                AppState.qData = rawQData.map((q, i) => ({
                    id: q.id || ("q_" + Date.now() + "_" + i),
                    title: q.title || `${i + 1}번 문항`,
                    max_score: q.max_score || 10,
                    model: q.model || '',
                    rules: q.rules || '',
                    keywords: q.keywords || [],
                    cropData: q.cropData || null
                }));

                const classData = loaded.학급정보 || loaded.cInfo;
                if (classData && Array.isArray(classData)) {
                    const area = document.getElementById('class-area');
                    if (area) {
                        area.innerHTML = '';
                        classData.forEach(item => {
                            const numOnly = String(item.name || '').replace(/[^0-9]/g, '') || '1';
                            area.insertAdjacentHTML('beforeend', `
                                <div class="class-row flex items-center gap-2 bg-surface-50 p-2 rounded-lg border border-line">
                                    <input type="number" class="class-name-input fld w-14 text-center font-bold text-brand-600 py-1" value="${numOnly}" min="1">
                                    <span class="text-stone font-bold text-[12.5px]">반</span>
                                    <div class="w-px h-4 bg-line mx-1"></div>
                                    <input type="number" class="class-size-input fld w-14 text-center font-bold text-text-main py-1" value="${item.size || 30}" min="1">
                                    <span class="text-stone text-[12.5px] font-bold">명</span>
                                    <button onclick="this.parentElement.remove(); triggerBackendAutosave();" class="ml-auto text-[#F04A4A] hover:bg-[#F04A4A]/10 rounded font-bold px-2 py-0.5 cursor-pointer">✖</button>
                                </div>
                            `);
                        });
                    }
                }

                AppState.curQ = null;
                renderQList();
                if (AppState.qData.length > 0) selectQ(0);
                if (typeof updateClassFilters === 'function') updateClassFilters();
                triggerBackendAutosave();
                toast("채점기준 복원이 완료되었습니다.");
            } else {
                toast("유효하지 않은 설정 파일 형식입니다.");
            }
        } catch (err) {
            toast("설정 파일 파싱 중 오류가 발생했습니다.");
        } finally {
            input.value = "";
        }
    };
    reader.readAsText(input.files[0]);
}
