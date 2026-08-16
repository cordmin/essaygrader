/**
 * [탭 2] 답안지 업로드, 크롭 뷰포트 및 영역별 테스트 채점 모듈
 */

function handlePdfDrop(e) {
    e.preventDefault();
    const files = e.dataTransfer.files;
    if (files.length > 0 && files[0].name.toLowerCase().endsWith('.pdf')) {
        processPDF({ files: files, isDrop: true });
    } else {
        toast("PDF 파일만 업로드 가능합니다.");
    }
}

async function processPDF(input) {
    if (!input.files || !input.files[0]) return;
    const studentListEl = document.getElementById('student-list');
    if (studentListEl) {
        studentListEl.innerHTML = `<div class="p-4 text-center text-brand-600 font-bold animate-pulse text-[13px]">이미지 추출 중입니다...</div>`;
    }

    let cConfigs = Array.from(document.querySelectorAll('.class-row')).map(row => ({
        name: row.querySelector('.class-name-input').value.trim() + '반',
        size: parseInt(row.querySelector('.class-size-input').value, 10) || 0
    }));

    try {
        const data = await ApiService.uploadPdf(input.files[0]);

        if (data.error) {
            toast(data.error);
            if (studentListEl) studentListEl.innerHTML = '';
            return;
        }

        const backupCropData = AppState.qData.map(q => q.cropData);

        let cIdx = 0;
        let sNum = 1;

        AppState.stuList = data.files.map((f) => {
            let config = cConfigs[cIdx] || { name: "기타", size: 999 };
            f.class = config.name;
            f.num = sNum;
            f.name = `${config.name} ${sNum}번`;
            f.results = {};
            f.totalScore = 0;
            sNum++;
            if (sNum > config.size && cIdx < cConfigs.length - 1) {
                cIdx++;
                sNum = 1;
            }
            return f;
        });

        if (typeof updateClassFilters === 'function') updateClassFilters();
        renderStuList();

        AppState.qData.forEach((q, idx) => {
            if (backupCropData[idx]) {
                q.cropData = backupCropData[idx];
            }
        });

        if (AppState.stuList.length > 0) {
            loadStudent(AppState.stuList[0].filename);
        }
        triggerBackendAutosave();
        toast("PDF 답안지 불러오기 완료!");
    } catch (error) {
        console.error("PDF 업로드 에러:", error);
        toast("PDF 처리 중 오류가 발생했습니다.");
        if (studentListEl) studentListEl.innerHTML = '';
    } finally {
        if (!input.isDrop && input.value !== undefined) {
            input.value = "";
        }
    }
}

function updateStudentNum(idx, newNum) {
    newNum = parseInt(newNum, 10);
    if (isNaN(newNum)) return renderStuList();

    let diff = newNum - AppState.stuList[idx].num;
    if (diff === 0) return;

    let targetClass = AppState.stuList[idx].class;
    for (let i = idx; i < AppState.stuList.length; i++) {
        if (AppState.stuList[i].class === targetClass) {
            AppState.stuList[i].num += diff;
            AppState.stuList[i].name = `${AppState.stuList[i].class} ${AppState.stuList[i].num}번`;
        } else {
            break;
        }
    }
    renderStuList();
    if (AppState.currentResultViewMode === 'S' && typeof renderResultLists === 'function') {
        renderResultLists();
    }
    triggerBackendAutosave();
}

function renderStuList() {
    const listEl = document.getElementById('student-list');
    if (!listEl) return;
    listEl.innerHTML = AppState.stuList.map((f, i) => `
        <div class="flex justify-between items-center px-3 py-2 bg-surface-0 border border-line rounded-lg hover:bg-surface-50 cursor-pointer" onclick="loadStudent('${f.filename}')">
            <span class="font-bold text-text-main flex items-center text-[12.5px]">
                ${f.class} 
                <input type="number" value="${f.num}" onchange="updateStudentNum(${i}, this.value)" onclick="event.stopPropagation()" class="fld w-12 text-center ml-2 mr-1 text-brand-600 font-bold py-0.5 text-[12px]">번
            </span>
            <button onclick="openDeleteModal(event, ${i})" class="text-[#F04A4A] hover:bg-[#F04A4A]/10 rounded font-bold px-1.5 py-0.5 cursor-pointer">✖</button>
        </div>
    `).join('');
}

function deleteAllStudents() {
    if (AppState.stuList.length === 0) return toast("지울 답안지가 없습니다.");
    document.getElementById('modal-delete-all').classList.remove('hidden');
}

function executeDeleteAll() {
    closeModal('modal-delete-all');
    AppState.stuList = [];
    if (typeof updateClassFilters === 'function') updateClassFilters();
    renderStuList();
    ApiService.clearAutosave();
    if (AppState.cropper) {
        AppState.cropper.destroy();
        AppState.cropper = null;
    }
    const viewer = document.getElementById('viewer');
    if (viewer) viewer.src = "";
    refreshOverallProgress();
    toast("모든 답안지가 삭제되었습니다.");
}

function openDeleteModal(e, idx) {
    e.stopPropagation();
    AppState.delTargetIdx = idx;
    document.getElementById('modal-delete-opt').classList.remove('hidden');
}

function executeDelete(mode) {
    if (AppState.delTargetIdx === null) return;
    AppState.stuList.splice(AppState.delTargetIdx, 1);

    if (mode === 'pull') {
        let cConfigs = Array.from(document.querySelectorAll('.class-row')).map(row => ({
            name: row.querySelector('.class-name-input').value.trim() + '반',
            size: parseInt(row.querySelector('.class-size-input').value, 10) || 0
        }));
        let cIdx = 0;
        let sNum = 1;
        AppState.stuList.forEach(st => {
            let config = cConfigs[cIdx] || { name: "기타", size: 999 };
            st.class = config.name;
            st.num = sNum;
            st.name = `${config.name} ${sNum}번`;
            sNum++;
            if (sNum > config.size && cIdx < cConfigs.length - 1) {
                cIdx++;
                sNum = 1;
            }
        });
    }
    closeModal('modal-delete-opt');
    if (typeof updateClassFilters === 'function') updateClassFilters();
    renderStuList();
    triggerBackendAutosave();
    toast("삭제 및 번호 재정렬 완료.");
}

function loadStudent(fn) {
    const img = document.getElementById('viewer');
    if (!img) return;
    img.src = `/static/uploads/${fn}`;

    if (AppState.cropper) {
        AppState.cropper.destroy();
        AppState.cropper = null;
    }

    img.onload = () => {
        AppState.cropper = new Cropper(img, {
            viewMode: 1,
            autoCropArea: 0.3,
            dragMode: 'crop',
            zoomable: false,
            zoomOnWheel: false,
            toggleDragModeOnDblclick: false,
            ready: changeQSelection
        });
    };
}

function changeQSelection() {
    if (!AppState.cropper || !document.getElementById('sel-q')) return;
    const selIdx = document.getElementById('sel-q').value;
    const q = AppState.qData[selIdx];
    if (q && q.cropData) {
        AppState.cropper.setData(q.cropData);
    }
}

function saveCrop() {
    if (!AppState.cropper || !document.getElementById('sel-q')) return;
    const selIdx = document.getElementById('sel-q').value;
    if (AppState.qData[selIdx]) {
        AppState.qData[selIdx].cropData = AppState.cropper.getData();
        triggerBackendAutosave();
        toast("✔️ 답안 영역 지정 완료!");
    }
}

async function testGrade() {
    if (!AppState.cropper) return toast("먼저 학생 답안지를 불러와주세요.");
    const selIdx = document.getElementById('sel-q').value;
    const q = AppState.qData[selIdx];
    const resBox = document.getElementById('test-result');
    const scoreEl = document.getElementById('test-score');
    const reasonEl = document.getElementById('test-reason');

    if (resBox) resBox.classList.remove('hidden');
    if (scoreEl) scoreEl.innerText = "AI 분석 중... ⏳";
    if (reasonEl) reasonEl.innerText = "";

    AppState.cropper.getCroppedCanvas().toBlob(async (blob) => {
        try {
            const result = await ApiService.gradeCropped(blob, q);
            if (scoreEl) scoreEl.innerText = (result.score !== undefined ? result.score : "오류") + " 점";
            if (reasonEl) reasonEl.innerText = result.reason || "분석 완료";
        } catch (e) {
            if (scoreEl) scoreEl.innerText = "오류";
            if (reasonEl) reasonEl.innerText = "통신에 실패했습니다. (API 키를 확인하세요)";
        }
    });
}

// ── 뷰포트 마우스 줌 & 패닝 이벤트 컨트롤 ──────────────────────────────
function initViewportControls() {
    const viewport = document.getElementById('viewport');
    const wrapper = document.getElementById('canvas-wrapper');
    if (!viewport || !wrapper) return;

    let scale = 1, translateX = 0, translateY = 0;
    let isPanning = false;
    let startX, startY;

    function applyTransform() {
        wrapper.style.transform = `translate(${translateX}px, ${translateY}px) scale(${scale})`;
    }

    viewport.addEventListener('wheel', (e) => {
        e.preventDefault();
        const rect = viewport.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        const newScale = Math.max(0.5, Math.min(scale + (e.deltaY < 0 ? 0.1 : -0.1), 5));
        if (newScale !== scale) {
            const scaleRatio = newScale / scale;
            translateX = mouseX - (mouseX - translateX) * scaleRatio;
            translateY = mouseY - (mouseY - translateY) * scaleRatio;
            scale = newScale;
            applyTransform();
        }
    });

    viewport.addEventListener('contextmenu', e => e.preventDefault());

    let isFake = false;
    function handlePointer(e) {
        if (isFake) return;
        const isDown = e.type === 'pointerdown' || e.type === 'mousedown';
        const isMove = e.type === 'pointermove' || e.type === 'mousemove';
        const isUp = e.type === 'pointerup' || e.type === 'mouseup' || e.type === 'pointercancel';

        if (isDown && e.button === 0) {
            isPanning = false;
        }

        if (e.button === 2 || e.buttons === 2 || isPanning) {
            e.stopImmediatePropagation();
            if (e.cancelable) e.preventDefault();

            if (isDown) {
                isPanning = true;
                startX = e.clientX - translateX;
                startY = e.clientY - translateY;
            } else if (isMove && isPanning) {
                translateX = e.clientX - startX;
                translateY = e.clientY - startY;
                applyTransform();
            } else if (isUp) {
                isPanning = false;
            }
            return;
        }

        // Cropper 이벤트 위임 보정
        e.stopImmediatePropagation();
        if (e.cancelable) e.preventDefault();

        const cRect = wrapper.getBoundingClientRect();
        const fakeX = cRect.left + (e.clientX - cRect.left) / scale;
        const fakeY = cRect.top + (e.clientY - cRect.top) / scale;

        isFake = true;
        const eventProps = {
            bubbles: true, cancelable: true,
            clientX: fakeX, clientY: fakeY,
            screenX: fakeX, screenY: fakeY,
            button: e.button, buttons: e.buttons
        };
        const fakeEvent = e.type.startsWith('pointer')
            ? new PointerEvent(e.type, { ...eventProps, pointerId: e.pointerId })
            : new MouseEvent(e.type, eventProps);

        e.target.dispatchEvent(fakeEvent);
        isFake = false;
    }

    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach(type => {
        viewport.addEventListener(type, handlePointer, { capture: true });
    });

    window.addEventListener('mouseup', () => {
        if (isPanning) isPanning = false;
    });
}
