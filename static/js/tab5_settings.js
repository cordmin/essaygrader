/**
 * [탭 5] AI 및 API 설정 관리 모듈
 */

async function fetchConfig() {
    try {
        const conf = await ApiService.getConfig();
        AppState.apiKeys = conf.api_keys || [];
        AppState.customModels = conf.custom_models || ["gemini-3.1-flash-lite", "gemini-2.5-flash"];
        renderApiKeys();
        renderModels(conf.current_model || conf.model_name);
    } catch (e) {
        AppState.apiKeys = [];
        AppState.customModels = ["gemini-3.1-flash-lite"];
        renderApiKeys();
        renderModels("gemini-3.1-flash-lite");
    }
}

function renderApiKeys() {
    const badge = document.getElementById('key-count-badge');
    const container = document.getElementById('api-keys-container');
    if (badge) badge.innerText = `${AppState.apiKeys.length} / 5`;
    if (container) {
        container.innerHTML = AppState.apiKeys.map((k, i) => `
            <div class="flex items-center gap-2">
                <input type="password" value="${k}" oninput="AppState.apiKeys[${i}]=this.value" class="fld flex-1 px-3 py-2 text-[13px] font-bold">
                <button onclick="removeApiKey(${i})" class="px-3 py-2 bg-[#F04A4A]/10 hover:bg-[#F04A4A] text-[#F04A4A] hover:text-white border border-[#F04A4A]/30 rounded-lg font-bold transition-colors cursor-pointer text-[12px]">삭제</button>
            </div>
        `).join('');
    }
}

function addApiKeyInput() {
    if (AppState.apiKeys.length >= 5) {
        return toast("API 키는 최대 5개까지 등록 가능합니다.");
    }
    AppState.apiKeys.push("");
    renderApiKeys();
}

function removeApiKey(idx) {
    AppState.apiKeys.splice(idx, 1);
    if (AppState.apiKeys.length === 0) AppState.apiKeys.push("");
    renderApiKeys();
}

function renderModels(selected) {
    const sel = document.getElementById('setting-model');
    if (!sel) return;
    sel.innerHTML = AppState.customModels.map(m => `<option value="${m}">${m}</option>`).join('');
    if (selected && AppState.customModels.includes(selected)) {
        sel.value = selected;
    }
}

function addCustomModel() {
    const input = document.getElementById('new-model-input');
    if (!input) return;
    const val = input.value.trim();
    if (!val || AppState.customModels.includes(val)) {
        return toast("엔진명을 확인해주세요.");
    }
    AppState.customModels.push(val);
    input.value = "";
    renderModels(val);
    toast(`엔진이 추가되었습니다.`);
}

function removeCurrentModel() {
    const sel = document.getElementById('setting-model');
    if (!sel) return;
    if (AppState.customModels.length <= 1) {
        return toast("최소 1개 엔진은 필요합니다.");
    }
    AppState.customModels = AppState.customModels.filter(m => m !== sel.value);
    renderModels(AppState.customModels[0]);
}

async function saveApiKeys() {
    const validKeys = AppState.apiKeys.filter(k => k && k.trim() !== "");
    AppState.apiKeys = validKeys;
    renderApiKeys();

    const sel = document.getElementById('setting-model');
    const selectedModel = sel ? sel.value : "gemini-3.1-flash-lite";

    try {
        const data = await ApiService.setModelAndKeys(selectedModel, validKeys, AppState.customModels);
        if (data.status === 'success') {
            toast(`API 설정 완료! (${data.config.model_name || data.config.current_model})`);
        }
    } catch (e) {
        toast("통신 오류가 발생했습니다.");
    }
}
