/**
 * [추출 및 인쇄] 성적표 인쇄 오버레이 및 엑셀 내보내기 모듈
 */

async function exportExcel() {
    if (AppState.stuList.length === 0 || AppState.stuList[0].totalScore === undefined) {
        return toast("추출할 결과가 없습니다.");
    }

    document.querySelectorAll('.progress-text').forEach(el => el.innerText = "엑셀 빌드 중...");
    let excelData = [];

    AppState.stuList.forEach(st => {
        const isPending = Object.values(st.results || {}).some(r => r.score === "보류");
        let row = {
            '소속': st.class,
            '학생명': st.name,
            '총점': isPending ? "보류(확인요망)" : st.totalScore
        };
        AppState.qData.forEach((q, j) => {
            if (st.results && st.results[j]) {
                row[`${q.title} 점수`] = st.results[j].score;
                row[`${q.title} 사유`] = st.results[j].reason;
                row[`${q.title} 판독내용`] = st.results[j].ocr_text;
            }
        });
        excelData.push(row);
    });

    try {
        const blob = await ApiService.exportExcel(excelData);

        try {
            if (window.showSaveFilePicker) {
                const handle = await window.showSaveFilePicker({
                    suggestedName: '서술형_채점결과_분석본.xlsx',
                    types: [{ description: 'Excel 파일', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }]
                });
                const writable = await handle.createWritable();
                await writable.write(blob);
                await writable.close();
                document.querySelectorAll('.progress-text').forEach(el => el.innerText = "엑셀 저장 완료");
                toast("엑셀 추출이 완료되었습니다.");
            } else {
                throw new Error('showSaveFilePicker 미지원');
            }
        } catch (err) {
            if (err.name !== 'AbortError') {
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = '서술형_채점결과_분석본.xlsx';
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(url);
                document.querySelectorAll('.progress-text').forEach(el => el.innerText = "엑셀 저장 완료");
                toast("엑셀 추출이 완료되었습니다.");
            }
        }
    } catch (e) {
        toast("엑셀 생성 중 오류 발생.");
    }
}

function openDesignModal() {
    const d = AppState.designSettings;
    const cEl = document.getElementById('design-circle');
    const tEl = document.getElementById('design-triangle');
    const sEl = document.getElementById('design-slash');
    const scEl = document.getElementById('design-score');

    if (cEl) { cEl.value = d.circleSize; document.getElementById('val-circle').innerText = d.circleSize + '배'; }
    if (tEl) { tEl.value = d.triangleSize || 1.0; document.getElementById('val-triangle').innerText = (d.triangleSize || 1.0) + '배'; }
    if (sEl) { sEl.value = d.slashSize; document.getElementById('val-slash').innerText = d.slashSize + '배'; }
    if (scEl) { scEl.value = d.scoreSize; document.getElementById('val-score').innerText = d.scoreSize + '배'; }

    document.getElementById('modal-design').classList.remove('hidden');
}

function saveDesignSettings() {
    AppState.designSettings.circleSize = parseFloat(document.getElementById('design-circle').value);
    AppState.designSettings.triangleSize = parseFloat(document.getElementById('design-triangle').value);
    AppState.designSettings.slashSize = parseFloat(document.getElementById('design-slash').value);
    AppState.designSettings.scoreSize = parseFloat(document.getElementById('design-score').value);

    closeModal('modal-design');
    triggerBackendAutosave();
    toast("채점 마크 변경 적용 완료!");
}

function openPrintModal() {
    if (AppState.stuList.length === 0) return toast("출력할 답안지 데이터가 없습니다.");
    document.getElementById('modal-print-select').classList.remove('hidden');
}

function confirmPrintWarning() {
    closeModal('modal-print-select');
    document.getElementById('modal-print-warning').classList.remove('hidden');
}

function executeConfirmedPrint() {
    closeModal('modal-print-warning');

    const targetType = document.querySelector('input[name="printTarget"]:checked').value;
    let mode = '';
    let targetKey = '';

    if (targetType === 'selected') {
        if (AppState.currentViewSIdx === null) return toast("우측 목록에서 학생을 먼저 선택해주세요.");
        mode = '단건';
        targetKey = AppState.currentViewSIdx;
    } else if (targetType === 'class') {
        mode = '일괄';
        targetKey = document.getElementById('print-class-subselect').value;
    } else if (targetType === 'all') {
        mode = '일괄';
        targetKey = '전체';
    }

    triggerPrintSession(mode, targetKey);
}

function triggerPrintSession(mode, targetKey) {
    const printFrame = document.getElementById('print-container');
    if (!printFrame) return;

    let targetStudents = (mode === '단건')
        ? [AppState.stuList[targetKey]]
        : ((targetKey === '전체') ? AppState.stuList : AppState.stuList.filter(s => s.class === targetKey));

    if (targetStudents.length === 0) return toast("출력할 대상이 없습니다.");

    let fullHtml = "";
    targetStudents.forEach(st => {
        let overlays = "";
        AppState.qData.forEach((q, j) => {
            let r = st.results ? st.results[j] : null;
            if (!r || r.score === "대기" || r.score === "보류") return;
            if (!q.cropData) return;

            // 표준 A4 비율 기준 (1240 x 1754)
            let cxPct = (q.cropData.x / (q.cropData.naturalWidth || 1240)) * 100;
            let cyPct = (q.cropData.y / (q.cropData.naturalHeight || 1754)) * 100;

            let scoreVal = parseInt(r.score, 10);
            let maxVal = parseInt(q.max_score, 10);
            let markHtml = "";

            if (scoreVal === maxVal) {
                markHtml = `
                    <img src="/static/circle.png" style="position: absolute; left: ${cxPct}%; top: ${cyPct}%; width: 120px; height: 120px; transform: translate(-50%, -50%) scale(${AppState.designSettings.circleSize}); pointer-events: none; z-index: 10; mix-blend-mode: multiply; opacity: 0.9;">
                `;
            } else if (scoreVal > 0 && scoreVal < maxVal) {
                markHtml = `
                    <img src="/static/triangle.png" style="position: absolute; left: ${cxPct}%; top: ${cyPct}%; width: 120px; height: 120px; transform: translate(-50%, -50%) scale(${AppState.designSettings.triangleSize || 1.0}); pointer-events: none; z-index: 10; mix-blend-mode: multiply; opacity: 0.9;">
                `;
            } else {
                markHtml = `
                    <img src="/static/slash.png" style="position: absolute; left: ${cxPct}%; top: ${cyPct}%; width: 140px; height: 140px; transform: translate(-50%, -50%) scale(${AppState.designSettings.slashSize}); pointer-events: none; z-index: 10; mix-blend-mode: multiply; opacity: 0.9;">
                `;
            }

            overlays += markHtml;
        });

        let totalScoreHtml = `
            <div style="position: absolute; right: 5%; top: 3%; font-family: 'Nanum Pen Script', cursive; font-size: 55px; color: #ff0000; transform: rotate(-3deg) scale(${AppState.designSettings.scoreSize}); opacity: 1.0; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                <span style="line-height: 1;">${st.totalScore}점</span>
                <svg viewBox="0 0 100 20" style="width: 90px; height: 20px; margin-top: -5px; overflow: visible;">
                    <path d="M -5,15 L 90,0 M 0,20 L 95,5" fill="none" stroke="#ff0000" stroke-width="3.5" stroke-linecap="round" />
                </svg>
            </div>
        `;

        fullHtml += `
            <div class="print-card" style="page-break-after: always; position: relative; width: 100%; padding: 0; margin: 0; background: white;">
                <img src="/static/uploads/${st.filename}" style="width: 100%; display: block;">
                ${totalScoreHtml}
                ${overlays}
            </div>
        `;
    });

    printFrame.innerHTML = fullHtml;

    setTimeout(() => {
        document.fonts.ready.then(() => {
            window.print();
            printFrame.innerHTML = "";
        });
    }, 500);
}
