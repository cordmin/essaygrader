/**
 * [탭 3] 서술형 채점 결과 및 상세 검토 모듈
 */

function setResultViewMode(mode) {
    const btnQ = document.getElementById('toggle-view-q');
    const btnS = document.getElementById('toggle-view-s');
    const wrapQ = document.getElementById('wrapper-q-detail');
    const wrapS = document.getElementById('wrapper-s-detail');
    const studentTools = document.getElementById('student-tools');

    AppState.currentResultViewMode = mode;

    if (mode === 'Q') {
        if (btnQ) btnQ.classList.add('active');
        if (btnS) btnS.classList.remove('active');
        if (wrapQ) { wrapQ.classList.remove('hidden'); wrapQ.classList.add('flex'); }
        if (wrapS) { wrapS.classList.add('hidden'); wrapS.classList.remove('flex'); }
        if (studentTools) { studentTools.classList.add('hidden'); studentTools.classList.remove('flex'); }
    } else {
        if (btnS) btnS.classList.add('active');
        if (btnQ) btnQ.classList.remove('active');
        if (wrapS) { wrapS.classList.remove('hidden'); wrapS.classList.add('flex'); }
        if (wrapQ) { wrapQ.classList.add('hidden'); wrapQ.classList.remove('flex'); }
        if (studentTools) { studentTools.classList.remove('hidden'); studentTools.classList.add('flex'); }
    }
    renderResultLists();
}

function renderResultLists() {
    const sidebar = document.getElementById('unified-sidebar-list');
    if (!sidebar) return;

    if (AppState.currentResultViewMode === 'Q') {
        sidebar.innerHTML = AppState.qData.map((q, j) => {
            if (!q.cropData) return '';
            return `
                <div class="question-item px-3.5 py-2.5 rounded-lg border border-line cursor-pointer font-bold text-[13px] transition-colors ${AppState.viewQIdx === j ? 'bg-brand-600 text-white' : 'bg-surface-0 hover:bg-surface-50 text-text-main'}" onclick="viewQDetail(${j})">
                    ${q.title}
                </div>
            `;
        }).join('');
        if (AppState.viewQIdx !== null && AppState.viewQIdx < AppState.qData.length) {
            viewQDetail(AppState.viewQIdx);
        }
    } else {
        const filterEl = document.getElementById('s-class-filter');
        const filterVal = filterEl ? filterEl.value : '전체';
        const targetList = (filterVal === '전체') ? AppState.stuList : AppState.stuList.filter(s => s.class === filterVal);

        sidebar.innerHTML = targetList.map((st) => {
            const originalIdx = AppState.stuList.indexOf(st);
            const isPending = Object.values(st.results || {}).some(r => r.score === "보류");
            let badgeHtml = `<span class="px-2 py-0.5 bg-surface-100 text-stone text-[11px] rounded font-bold border border-line">대기</span>`;
            if (st.results && Object.keys(st.results).length > 0) {
                if (isPending) {
                    badgeHtml = `<span class="px-2 py-0.5 bg-[#F04A4A]/10 text-[#F04A4A] border border-[#F04A4A]/30 text-[11px] rounded font-bold">보류</span>`;
                } else {
                    badgeHtml = `<span class="px-2 py-0.5 bg-brand-50 text-brand-600 border border-brand-200 text-[11px] rounded font-bold">${st.totalScore || 0}점</span>`;
                }
            }
            return `
                <div class="student-item flex justify-between items-center px-3.5 py-2.5 bg-surface-0 border border-line rounded-lg hover:bg-surface-50 cursor-pointer transition-colors ${AppState.currentViewSIdx === originalIdx ? 'border-brand-600 bg-brand-50' : ''}" onclick="viewSDetail(${originalIdx})">
                    <span class="font-bold text-text-main text-[13px]">${st.name}</span>
                    ${badgeHtml}
                </div>
            `;
        }).join('');
    }
}

function viewQDetail(qIdx) {
    AppState.viewQIdx = qIdx;
    const q = AppState.qData[qIdx];
    if (!q) return;

    document.querySelectorAll('.question-item').forEach((el, i) => {
        if (i === qIdx) {
            el.classList.remove('bg-surface-0', 'text-text-main');
            el.classList.add('bg-brand-600', 'text-white');
        } else {
            el.classList.remove('bg-brand-600', 'text-white');
            el.classList.add('bg-surface-0', 'text-text-main');
        }
    });

    const titleEl = document.getElementById('q-detail-title');
    if (titleEl) titleEl.innerText = `${q.title} 상세 결과`;

    const filterArea = document.getElementById('q-filter-area');
    if (filterArea) {
        const classes = [...new Set(AppState.stuList.map(s => s.class))].sort();
        filterArea.innerHTML = classes.map(c => `
            <button class="px-2.5 py-1 bg-surface-100 hover:bg-surface-200 text-stone rounded-md text-[12px] font-bold border border-line cursor-pointer" onclick="filterQDetail('${c}', ${qIdx})">${c}</button>
        `).join('') + `
            <button class="px-2.5 py-1 bg-brand-600 text-white rounded-md text-[12px] font-bold cursor-pointer" onclick="filterQDetail('전체', ${qIdx})">전체</button>
        `;
    }
    filterQDetail('전체', qIdx);
}

function filterQDetail(className, qIdx) {
    const listDiv = document.getElementById('q-detail-content');
    if (!listDiv) return;
    const targetList = (className === '전체') ? AppState.stuList : AppState.stuList.filter(s => s.class === className);

    listDiv.innerHTML = targetList.map((st) => {
        const stIdx = AppState.stuList.indexOf(st);
        const res = st.results ? st.results[qIdx] : null;
        if (!res) {
            return `
                <div class="bg-surface-0 p-4 rounded-xl border border-line flex justify-between items-center">
                    <b class="text-text-main text-[13.5px]">${st.name}</b>
                    <span class="text-stone font-bold text-[12px]">대기 중</span>
                </div>
            `;
        }

        const imgTag = res.cropped_image ? `
            <img onclick="openZoom(this.src)" src="${res.cropped_image}" class="cursor-zoom-in w-full max-h-48 object-contain rounded-lg border border-line hover:opacity-85">
        ` : `
            <div class="text-stone p-6">이미지 없음</div>
        `;
        const scoreColor = res.score === '보류' ? 'text-[#F04A4A]' : 'text-brand-600';

        return `
            <div class="bg-surface-0 p-5 rounded-xl border border-line">
                <div class="flex justify-between items-center mb-3">
                    <h3 class="font-bold text-[14px] text-text-main flex items-center gap-2">
                        <span>${st.name}</span>
                    </h3>
                    <span class="text-[12px] text-stone font-semibold">만점: ${AppState.qData[qIdx].max_score}점</span>
                </div>
                <div class="bg-surface-50 rounded-lg p-3 text-center mb-3 border border-dashed border-line flex justify-center">
                    ${imgTag}
                </div>
                <div class="flex gap-3 items-stretch bg-surface-50 p-3 rounded-lg border border-line">
                    <div class="flex-1 flex flex-col w-0">
                        <label class="text-[12px] font-bold text-stone mb-1">판독된 텍스트 (수정가능)</label>
                        <div id="ov-ocr-${stIdx}-${qIdx}" contenteditable="true" onkeydown="handleShortcut(event, ${stIdx}, ${qIdx})" class="flex-1 fld p-2.5 text-[12.5px] outline-none overflow-y-auto max-h-24 min-h-[5.5rem] leading-relaxed">${applyMarkup(res.ocr_text, res.wrong, res.ambiguous)}</div>
                    </div>
                    <div class="flex-1 flex flex-col w-0">
                        <label class="text-[12px] font-bold text-stone mb-1">사유 (수정가능)</label>
                        <textarea id="ov-rs-${stIdx}-${qIdx}" onkeydown="handleShortcut(event, ${stIdx}, ${qIdx})" class="flex-1 fld p-2.5 text-[12.5px] outline-none resize-none leading-relaxed">${res.reason || ''}</textarea>
                    </div>
                    <div class="w-[85px] flex flex-col shrink-0">
                        <label class="text-[12px] font-bold text-stone text-center mb-1">최종 점수</label>
                        <input type="text" id="ov-sc-${stIdx}-${qIdx}" value="${res.score}" onkeydown="handleShortcut(event, ${stIdx}, ${qIdx})" class="fld text-center font-bold text-[18px] ${scoreColor} h-full">
                    </div>
                    <button onclick="overrideScore(${stIdx}, ${qIdx})" class="px-4 bg-brand-600 hover:bg-brand-500 text-white rounded-lg font-bold text-[12.5px] transition-colors cursor-pointer flex items-center justify-center">저장</button>
                </div>
            </div>
        `;
    }).join('');
}

function renderSResultList() {
    if (AppState.currentResultViewMode === 'S') renderResultLists();
}

function viewSDetail(idx) {
    AppState.currentViewSIdx = idx;
    const st = AppState.stuList[idx];
    if (!st) return;

    document.querySelectorAll('.student-item').forEach((el, i) => {
        if (i === idx) {
            el.classList.add('bg-brand-50', 'border-brand-600');
        } else {
            el.classList.remove('bg-brand-50', 'border-brand-600');
        }
    });

    const titleEl = document.getElementById('s-detail-title');
    if (titleEl) titleEl.innerText = `${st.name} 상세 결과`;

    const listDiv = document.getElementById('s-detail-content');
    if (!listDiv) return;
    listDiv.innerHTML = '';

    if (!st.results || Object.keys(st.results).length === 0) {
        listDiv.innerHTML = '<div class="text-stone p-6 text-center font-bold text-[13px]">아직 채점되지 않았습니다.</div>';
        return;
    }

    AppState.qData.forEach((q, j) => {
        if (!st.results[j]) return;
        const res = st.results[j];
        const imgTag = res.cropped_image ? `
            <img onclick="openZoom(this.src)" src="${res.cropped_image}" class="cursor-zoom-in w-full max-h-48 object-contain rounded-lg border border-line hover:opacity-85">
        ` : `
            <div class="text-stone p-6">이미지 없음</div>
        `;
        const scoreColor = res.score === '보류' ? 'text-[#F04A4A]' : 'text-brand-600';

        listDiv.innerHTML += `
            <div class="bg-surface-0 p-5 rounded-xl border border-line">
                <div class="flex justify-between items-center mb-3">
                    <h3 class="font-bold text-[14px] text-text-main">${q.title}</h3>
                    <span class="text-[12px] text-stone font-semibold">만점: ${q.max_score}점</span>
                </div>
                <div class="bg-surface-50 rounded-lg p-3 text-center mb-3 border border-dashed border-line flex justify-center">
                    ${imgTag}
                </div>
                <div class="flex gap-3 items-stretch bg-surface-50 p-3 rounded-lg border border-line">
                    <div class="flex-1 flex flex-col w-0">
                        <label class="text-[12px] font-bold text-stone mb-1">판독된 텍스트 (수정가능)</label>
                        <div id="ov-ocr-s-${idx}-${j}" contenteditable="true" onkeydown="handleShortcut(event, ${idx}, ${j})" class="flex-1 fld p-2.5 text-[12.5px] outline-none overflow-y-auto max-h-24 min-h-[5.5rem] leading-relaxed">${applyMarkup(res.ocr_text, res.wrong, res.ambiguous)}</div>
                    </div>
                    <div class="flex-1 flex flex-col w-0">
                        <label class="text-[12px] font-bold text-stone mb-1">사유 (수정가능)</label>
                        <textarea id="ov-rs-s-${idx}-${j}" onkeydown="handleShortcut(event, ${idx}, ${j})" class="flex-1 fld p-2.5 text-[12.5px] outline-none resize-none leading-relaxed">${res.reason || ''}</textarea>
                    </div>
                    <div class="w-[85px] flex flex-col shrink-0">
                        <label class="text-[12px] font-bold text-stone text-center mb-1">최종 점수</label>
                        <input type="text" id="ov-sc-s-${idx}-${j}" value="${res.score}" onkeydown="handleShortcut(event, ${idx}, ${j})" class="fld text-center font-bold text-[18px] ${scoreColor} h-full">
                    </div>
                    <button onclick="overrideScore(${idx}, ${j})" class="px-4 bg-brand-600 hover:bg-brand-500 text-white rounded-lg font-bold text-[12.5px] transition-colors cursor-pointer flex items-center justify-center">저장</button>
                </div>
            </div>
        `;
    });
}

function handleShortcut(e, stIdx, qIdx) {
    if (e.key === 'Enter' || (e.ctrlKey && e.key === 's')) {
        e.preventDefault();
        overrideScore(stIdx, qIdx);
    }
}

function overrideScore(stIdx, qIdx) {
    const st = AppState.stuList[stIdx];
    if (!st || !st.results || !st.results[qIdx]) return;

    const scInput = document.getElementById(`ov-sc-${stIdx}-${qIdx}`) || document.getElementById(`ov-sc-s-${stIdx}-${qIdx}`);
    const rsInput = document.getElementById(`ov-rs-${stIdx}-${qIdx}`) || document.getElementById(`ov-rs-s-${stIdx}-${qIdx}`);
    const ocrInput = document.getElementById(`ov-ocr-${stIdx}-${qIdx}`) || document.getElementById(`ov-ocr-s-${stIdx}-${qIdx}`);

    if (scInput) {
        st.results[qIdx].score = (scInput.value.trim() === "보류") ? "보류" : parseInt(scInput.value || 0, 10);
    }
    if (rsInput) {
        st.results[qIdx].reason = rsInput.value;
    }
    if (ocrInput) {
        st.results[qIdx].ocr_text = ocrInput.innerText;
    }

    st.totalScore = calcStudentTotalScore(st);

    triggerBackendAutosave();
    renderResultLists();

    if (AppState.currentResultViewMode === 'Q' && AppState.viewQIdx === qIdx) viewQDetail(qIdx);
    if (AppState.currentResultViewMode === 'S') viewSDetail(stIdx);

    toast("수동 채점 결과가 저장되었습니다.");
}

function updateClassFilters() {
    const uniqueClasses = [...new Set(AppState.stuList.map(s => s.class))].sort();
    let optionsHtml = `<option value="전체">전체 학급 보기</option>`;
    let printOptionsHtml = ``;
    uniqueClasses.forEach(c => {
        optionsHtml += `<option value="${c}">${c}</option>`;
        printOptionsHtml += `<option value="${c}">${c}</option>`;
    });

    const sFilter = document.getElementById('s-class-filter');
    if (sFilter) sFilter.innerHTML = optionsHtml;

    const printSubselect = document.getElementById('print-class-subselect');
    if (printSubselect) printSubselect.innerHTML = printOptionsHtml;
}

async function saveResults() {
    if (AppState.stuList.length === 0 || AppState.stuList[0].totalScore === undefined) {
        return toast("저장할 채점 결과가 없습니다.");
    }
    const dataStr = JSON.stringify(AppState.stuList, null, 2);
    try {
        if (window.showSaveFilePicker) {
            const handle = await window.showSaveFilePicker({
                suggestedName: '답안지영역_및_서술형채점결과.json',
                types: [{ description: 'JSON 결과 백업 파일', accept: { 'application/json': ['.json'] } }]
            });
            const writable = await handle.createWritable();
            await writable.write(dataStr);
            await writable.close();
            toast("채점 결과가 백업되었습니다.");
        } else {
            throw new Error('showSaveFilePicker 미지원');
        }
    } catch (err) {
        if (err.name !== 'AbortError') {
            const a = document.createElement('a');
            a.href = "data:text/json;charset=utf-8," + encodeURIComponent(dataStr);
            a.download = "답안지영역_및_서술형채점결과.json";
            a.click();
            a.remove();
            toast("채점 결과가 백업되었습니다.");
        }
    }
}

function loadResults(input) {
    if (!input || !input.files || input.files.length === 0) return;
    const file = input.files[0];
    const reader = new FileReader();

    reader.onload = function(e) {
        try {
            const parsedData = JSON.parse(e.target.result);
            if (Array.isArray(parsedData)) {
                AppState.stuList = parsedData.map(st => {
                    st.totalScore = calcStudentTotalScore(st);
                    return st;
                });
                updateClassFilters();
                AppState.viewQIdx = null;
                renderResultLists();
                refreshOverallProgress();
                triggerBackendAutosave();
                toast("🎉 데이터 복원이 안전하게 완료되었습니다.");
            } else {
                toast("⚠️ 올바른 백업 형식이 아닙니다.");
            }
        } catch (err) {
            toast("⚠️ [1번 탭]의 '채점 기준 설정' 파일을 먼저 불러와주셨는지 확인해주세요.");
        } finally {
            input.value = "";
        }
    };
    reader.readAsText(file);
}

function applyMarkup(text, wrongWords, ambiguousWords) {
    if (!text) return "인식된 글자가 없습니다.";
    let result = text;

    const escapeHtml = (str) => String(str).replace(/[&<>'"]/g, tag => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[tag] || tag));

    result = escapeHtml(result);

    const wordsToMarkup = [];
    const blackList = ["span", "class", "markup", "wrong", "ambiguous", "div", "id"];

    (wrongWords || []).forEach(w => {
        if (w && typeof w === 'string' && w.trim() && !blackList.includes(w.toLowerCase())) {
            wordsToMarkup.push({ word: escapeHtml(w), type: 'wrong' });
        }
    });
    (ambiguousWords || []).forEach(w => {
        if (w && typeof w === 'string' && w.trim() && !blackList.includes(w.toLowerCase())) {
            wordsToMarkup.push({ word: escapeHtml(w), type: 'ambiguous' });
        }
    });

    wordsToMarkup.sort((a, b) => b.word.length - a.word.length);

    wordsToMarkup.forEach(item => {
        const escapedWord = item.word.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        if (!escapedWord) return;
        try {
            const regex = new RegExp(escapedWord + '(?![^<>]*>)', 'g');
            result = result.replace(regex, `##${item.type.toUpperCase()}_START##$&##${item.type.toUpperCase()}_END##`);
        } catch (e) {}
    });

    result = result.split('##WRONG_START##').join('<span class="markup-wrong">');
    result = result.split('##WRONG_END##').join('</span>');
    result = result.split('##AMBIGUOUS_START##').join('<span class="markup-ambiguous">');
    result = result.split('##AMBIGUOUS_END##').join('</span>');

    return result;
}

function togglePause() {
    const btn = document.getElementById('btn-pause-toggle');
    if (!btn) return;

    if (AppState.isPaused) {
        AppState.isPaused = false;
        btn.innerHTML = `<svg class="w-3.5 h-3.5"><use href="#i-pause"/></svg><span>채점 일시 정지</span>`;
        btn.classList.replace('bg-sky-50', 'bg-amber-50');
        btn.classList.replace('hover:bg-sky-100', 'hover:bg-amber-100');
        btn.classList.replace('text-sky-800', 'text-amber-800');
        btn.classList.replace('border-sky-300', 'border-amber-300');
    } else {
        AppState.isPaused = true;
        btn.innerHTML = `<svg class="w-3.5 h-3.5"><use href="#i-play"/></svg><span>이어서 채점</span>`;
        btn.classList.replace('bg-amber-50', 'bg-sky-50');
        btn.classList.replace('hover:bg-amber-100', 'hover:bg-sky-100');
        btn.classList.replace('text-amber-800', 'text-sky-800');
        btn.classList.replace('border-amber-300', 'border-sky-300');
        toast("잠시 후 채점이 일시 정지됩니다");
    }
}

function openResetModal() {
    document.getElementById('modal-reset').classList.remove('hidden');
}

function executeReset() {
    closeModal('modal-reset');
    // 채점 세션 토큰을 증가시켜 기존 비동기 루프를 즉시 무효화 (Zombie Loop 차단)
    AppState.gradingSessionId++;
    AppState.isPaused = false;

    AppState.stuList.forEach(st => {
        st.results = {};
        st.totalScore = 0;
    });

    document.querySelectorAll('.progress-text').forEach(el => el.innerText = "대기 중");
    document.querySelectorAll('.progress-bar').forEach(el => el.style.width = "0%");

    const qContent = document.getElementById('q-detail-content');
    const sContent = document.getElementById('s-detail-content');
    if (qContent) qContent.innerHTML = '';
    if (sContent) sContent.innerHTML = '';

    AppState.viewQIdx = null;
    renderResultLists();
    ApiService.clearAutosave();
    toast("초기화 완료 (채점 데이터가 리셋되었습니다)");
}

function openBatchGradeModal() {
    if (AppState.stuList.length === 0) return toast("학생 답안지를 먼저 불러와주세요.");
    const validQs = AppState.qData.map((q, i) => ({ ...q, idx: i })).filter(q => q.cropData);
    if (validQs.length === 0) return toast("답안 영역이 지정된 문항이 없습니다.");

    const countEl = document.getElementById('batch-stu-count');
    const listEl = document.getElementById('batch-q-list');

    if (countEl) countEl.innerText = AppState.stuList.length;
    if (listEl) {
        listEl.innerHTML = validQs.map(q => `
            <label class="flex items-center gap-3 p-2.5 bg-surface-0 border border-line rounded-lg cursor-pointer hover:bg-surface-50">
                <input type="checkbox" value="${q.idx}" checked class="chk-custom batch-q-checkbox">
                <span class="font-bold text-[13px] text-text-main">${q.title}</span>
            </label>
        `).join('');
    }
    document.getElementById('modal-batch').classList.remove('hidden');
}

async function startBatchGrade() {
    const checkedBoxes = document.querySelectorAll('.batch-q-checkbox:checked');
    if (checkedBoxes.length === 0) return toast("문항 선택 필수.");

    AppState.pendingBatchIndices = Array.from(checkedBoxes).map(cb => parseInt(cb.value, 10));

    let hasExisting = false;
    let existingTitles = [];
    for (let j of AppState.pendingBatchIndices) {
        for (let st of AppState.stuList) {
            if (st.results && st.results[j] && st.results[j].score !== undefined && st.results[j].score !== "보류") {
                hasExisting = true;
                if (!existingTitles.includes(AppState.qData[j].title)) {
                    existingTitles.push(AppState.qData[j].title);
                }
                break;
            }
        }
    }

    if (hasExisting) {
        document.getElementById('overwrite-modal-text').innerText = `${existingTitles.join(", ")}의 채점 결과가 이미 있습니다.\n새로 채점하여 덮어쓰기를 진행하시겠습니까?`;
        document.getElementById('modal-batch-overwrite').classList.remove('hidden');
    } else {
        executeBatchGradeAfterCheck();
    }
}

async function executeBatchGradeAfterCheck() {
    closeModal('modal-batch-overwrite');
    closeModal('modal-batch');
    switchTab(3);

    AppState.isPaused = false;
    const currentSessionId = ++AppState.gradingSessionId;

    const btn = document.getElementById('btn-pause-toggle');
    if (btn) btn.innerHTML = `<svg class="w-3.5 h-3.5"><use href="#i-pause"/></svg><span>채점 일시 정지</span>`;

    AppState.stuList.forEach(st => {
        if (!st.results) st.results = {};
    });
    renderResultLists();

    const totalTasks = AppState.stuList.length * AppState.pendingBatchIndices.length;
    let completed = 0;

    for (let j of AppState.pendingBatchIndices) {
        const q = AppState.qData[j];
        if (!q || !q.cropData) continue;

        for (let i = 0; i < AppState.stuList.length; i++) {
            // 작업 세션 검증 (초기화 등으로 새 세션이 시작된 경우 루프 즉시 중단)
            if (AppState.gradingSessionId !== currentSessionId) {
                return;
            }

            if (AppState.isPaused) {
                while (AppState.isPaused) {
                    if (AppState.gradingSessionId !== currentSessionId) return;
                    await new Promise(r => setTimeout(r, 800));
                }
            }

            let st = AppState.stuList[i];
            if (!st) continue;

            try {
                const img = new Image();
                img.src = `/static/uploads/${st.filename}`;
                await new Promise((resolve, reject) => {
                    img.onload = resolve;
                    img.onerror = reject;
                });

                const canvas = document.createElement('canvas');
                canvas.width = q.cropData.width;
                canvas.height = q.cropData.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, q.cropData.x, q.cropData.y, q.cropData.width, q.cropData.height, 0, 0, q.cropData.width, q.cropData.height);

                const croppedUrl = canvas.toDataURL("image/png");
                const blob = await new Promise(r => canvas.toBlob(r));

                const result = await ApiService.gradeCropped(blob, q);
                st.results[j] = result;
                st.results[j].cropped_image = croppedUrl;
            } catch (e) {
                st.results[j] = {
                    score: "보류",
                    reason: "통신 실패 또는 이미지 처리 오류",
                    ocr_text: "",
                    wrong: [],
                    ambiguous: [],
                    cropped_image: ""
                };
            }

            st.totalScore = calcStudentTotalScore(st);
            completed++;

            const pct = Math.floor((completed / totalTasks) * 100);
            document.querySelectorAll('.progress-bar').forEach(el => el.style.width = pct + '%');
            document.querySelectorAll('.progress-text').forEach(el => el.innerText = `${completed}/${totalTasks} 완료`);

            triggerBackendAutosave();

            if (AppState.currentResultViewMode === 'Q' && AppState.viewQIdx === j) renderResultLists();
            if (AppState.currentResultViewMode === 'S') renderResultLists();
        }
    }
}

function refreshOverallProgress() {
    if (AppState.stuList.length === 0 || AppState.qData.length === 0) {
        document.querySelectorAll('.progress-text').forEach(el => el.innerText = "대기 중");
        document.querySelectorAll('.progress-bar').forEach(el => el.style.width = "0%");
        return;
    }

    const validQs = AppState.qData.map((q, i) => ({ ...q, idx: i })).filter(q => q.cropData);
    if (validQs.length === 0) return;

    const totalTasks = AppState.stuList.length * validQs.length;
    let completed = 0;

    validQs.forEach(q => {
        AppState.stuList.forEach(st => {
            if (st.results && st.results[q.idx] && st.results[q.idx].score !== undefined && st.results[q.idx].score !== "보류") {
                completed++;
            }
        });
    });

    const percent = totalTasks > 0 ? Math.floor((completed / totalTasks) * 100) : 0;
    document.querySelectorAll('.progress-bar').forEach(el => el.style.width = percent + '%');
    document.querySelectorAll('.progress-text').forEach(el => el.innerText = `${completed}/${totalTasks} 완료`);
}
