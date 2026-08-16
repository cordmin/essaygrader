/**
 * AI 서술형 채점 시스템 — 백엔드 비동기 통신 및 디바운스 자동저장 API
 */

const ApiService = {
    async getConfig() {
        const res = await fetch('/api/get_config');
        if (!res.ok) throw new Error('설정 로드 실패');
        return await res.json();
    },

    async setModelAndKeys(modelName, apiKeys, customModels) {
        const res = await fetch('/api/set_model_and_keys', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model_name: modelName,
                api_keys: apiKeys,
                custom_models: customModels
            })
        });
        if (!res.ok) throw new Error('API 설정 저장 실패');
        return await res.json();
    },

    async uploadPdf(file) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await fetch('/api/upload_pdf', {
            method: 'POST',
            body: fd
        });
        if (!res.ok) throw new Error('PDF 변환 요청 실패');
        return await res.json();
    },

    async gradeCropped(blob, rubric) {
        const fd = new FormData();
        fd.append('file', blob);
        fd.append('rubric', JSON.stringify(rubric));
        const res = await fetch('/api/grade_cropped', {
            method: 'POST',
            body: fd
        });
        if (!res.ok) throw new Error('채점 요청 실패');
        return await res.json();
    },

    async getAutosave() {
        const res = await fetch('/api/get_autosave');
        if (!res.ok) throw new Error('자동저장 데이터 로드 실패');
        return await res.json();
    },

    async saveAutosaveDirect(packageData) {
        return await fetch('/api/autosave', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(packageData)
        });
    },

    async clearAutosave() {
        return await fetch('/api/clear_autosave', { method: 'POST' });
    },

    async exportExcel(excelData) {
        const res = await fetch('/api/export_excel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(excelData)
        });
        if (!res.ok) throw new Error('엑셀 생성 실패');
        return await res.blob();
    }
};

/**
 * 백그라운드 자동저장 디바운스 (300ms 대기 후 1회 전송하여 디스크/네트워크 과부하 방지)
 */
function triggerBackendAutosave() {
    if (AppState.autosaveTimer) {
        clearTimeout(AppState.autosaveTimer);
    }
    AppState.autosaveTimer = setTimeout(() => {
        const packageData = {
            stuList: AppState.stuList,
            qData: AppState.qData,
            designSettings: AppState.designSettings
        };
        ApiService.saveAutosaveDirect(packageData).catch(e => {
            console.warn('[Autosave] 백그라운드 자동저장 전송 실패:', e);
        });
    }, 300);
}
