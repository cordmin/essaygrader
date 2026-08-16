/**
 * [메인 엔트리포인트] 애플리케이션 수명주기, 탭 전환, 토스트 및 모달 제어
 */

function toast(msg) {
    const toastEl = document.getElementById('toast-notification');
    const msgEl = document.getElementById('toast-msg');
    if (toastEl && msgEl) {
        msgEl.innerText = msg;
        toastEl.classList.remove('translate-y-10', 'opacity-0', 'pointer-events-none');
        toastEl.classList.add('translate-y-0', 'opacity-100');

        if (AppState.toastTimer) clearTimeout(AppState.toastTimer);
        AppState.toastTimer = setTimeout(() => {
            toastEl.classList.add('translate-y-10', 'opacity-0', 'pointer-events-none');
            toastEl.classList.remove('translate-y-0', 'opacity-100');
        }, 2200);
    }
}

function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('hidden');
}

function openExitModal() {
    const modal = document.getElementById('modal-exit');
    if (modal) modal.classList.remove('hidden');
}

function openZoom(src) {
    if (!src) return;
    const zoomImg = document.getElementById('zoom-img');
    const m = document.getElementById('modal-zoom');
    if (zoomImg) zoomImg.src = src;
    if (m) {
        m.classList.remove('hidden');
        setTimeout(() => m.style.opacity = '1', 10);
    }
}

function switchTab(idx) {
    document.querySelectorAll('.menu-item').forEach(el => {
        const onclickAttr = el.getAttribute('onclick');
        const match = onclickAttr ? onclickAttr.match(/switchTab\((\d+)\)/) : null;
        if (match && parseInt(match[1], 10) === idx) {
            el.classList.add('active');
        } else {
            el.classList.remove('active');
        }
    });

    document.querySelectorAll('.content-body').forEach(el => {
        const tabIdNum = parseInt(el.id.replace('tab-', ''), 10);
        if (tabIdNum === idx) {
            el.classList.remove('hidden');
            el.classList.add('flex');
        } else {
            el.classList.add('hidden');
            el.classList.remove('flex');
        }
    });

    if (idx === 3 && typeof renderResultLists === 'function') renderResultLists();
    if (idx === 4 && typeof renderStatsDashboard === 'function') renderStatsDashboard();
}

// ── 애플리케이션 초기화 ───────────────────────────────────────────────
window.onload = function() {
    fetchConfig();
    initViewportControls();

    if (AppState.qData.length === 0) {
        addQuestion();
    }

    ApiService.getAutosave().then(data => {
        if (data && data.stuList && data.qData) {
            AppState.stuList = data.stuList;
            AppState.qData = data.qData;
            if (data.designSettings) AppState.designSettings = data.designSettings;

            AppState.curQ = null;

            renderQList();
            renderStuList();
            updateClassFilters();

            const tab3 = document.getElementById('tab-3');
            if (tab3 && !tab3.classList.contains('hidden')) {
                renderResultLists();
            }

            if (AppState.qData.length > 0) {
                selectQ(0);
            }

            refreshOverallProgress();
            toast("답안지 영역 및 채점 기록이 복구되었습니다");
        }
    }).catch(() => {
        console.log("복구할 임시 저장 데이터 없음");
    });
};
