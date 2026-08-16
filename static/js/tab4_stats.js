/**
 * [탭 4] 통계 대시보드 및 지표 계산 모듈
 */

function renderStatsDashboard() {
    const container = document.getElementById('stats-widget-container');
    const tbody = document.getElementById('stats-table-body');
    const qContainer = document.getElementById('q-pass-rate-container');

    if (!container || !tbody) return;

    if (AppState.stuList.length === 0) {
        container.innerHTML = `<div class="col-span-3 text-center p-8 text-stone font-bold text-[13px]">데이터가 존재하지 않습니다.</div>`;
        tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center text-stone">학급 정보를 등록하세요.</td></tr>`;
        if (qContainer) qContainer.innerHTML = `<div class="col-span-2 text-stone font-bold p-3 text-center text-[13px]">데이터가 부족합니다.</div>`;
        return;
    }

    const scores = AppState.stuList.map(s => {
        const isPending = Object.values(s.results || {}).some(r => r.score === '보류');
        return isPending ? 0 : (s.totalScore || 0);
    });

    const totalAvg = (scores.reduce((a, b) => a + b, 0) / AppState.stuList.length).toFixed(2);
    const maxGlobal = Math.max(...scores, 0);

    container.innerHTML = `
        <div class="bg-surface-50 p-5 rounded-xl border border-line text-center flex flex-col items-center justify-center">
            <span class="text-[13px] text-stone font-bold mb-1">학년 평균</span>
            <b class="text-2xl font-black text-brand-600">${totalAvg} 점</b>
        </div>
        <div class="bg-surface-50 p-5 rounded-xl border border-line text-center flex flex-col items-center justify-center">
            <span class="text-[13px] text-stone font-bold mb-1">최고 총점</span>
            <b class="text-2xl font-black text-emerald-600">${maxGlobal} 점</b>
        </div>
        <div class="bg-surface-50 p-5 rounded-xl border border-line text-center flex flex-col items-center justify-center">
            <span class="text-[13px] text-stone font-bold mb-1">채점 인원</span>
            <b class="text-2xl font-black text-text-main">${AppState.stuList.length} 명</b>
        </div>
    `;

    if (qContainer) {
        let qHtml = "";
        AppState.qData.forEach((q, j) => {
            if (!q.cropData) return;
            let totalEvaluated = 0;
            let passedCount = 0;
            AppState.stuList.forEach(st => {
                if (st.results && st.results[j] && st.results[j].score !== undefined && st.results[j].score !== "보류") {
                    totalEvaluated++;
                    if (parseInt(st.results[j].score, 10) === parseInt(q.max_score, 10)) {
                        passedCount++;
                    }
                }
            });
            const passRate = totalEvaluated > 0 ? Math.round((passedCount / totalEvaluated) * 100) : 0;
            qHtml += `
                <div class="bg-surface-50 p-3.5 rounded-lg border border-line">
                    <div class="flex justify-between items-center mb-1.5">
                        <span class="font-bold text-[13px] text-text-main">${q.title} 통과율</span>
                        <span class="text-[13px] font-black text-brand-600">${passRate}%</span>
                    </div>
                    <div class="w-full bg-surface-200 h-2 rounded-full overflow-hidden border border-line">
                        <div class="bg-brand-600 h-full" style="width: ${passRate}%"></div>
                    </div>
                </div>
            `;
        });
        qContainer.innerHTML = qHtml || `<div class="col-span-2 text-stone font-bold p-3 text-center text-[13px]">데이터가 부족합니다.</div>`;
    }

    const uniqueClasses = [...new Set(AppState.stuList.map(s => s.class))].sort();
    let tableRowsHtml = "";

    uniqueClasses.forEach(cls => {
        const clsStus = AppState.stuList.filter(s => s.class === cls);
        const clsScores = clsStus.map(s => {
            const isPending = Object.values(s.results || {}).some(r => r.score === '보류');
            return isPending ? 0 : (s.totalScore || 0);
        });
        const clsSum = clsScores.reduce((a, b) => a + b, 0);
        const clsAvg = clsStus.length > 0 ? (clsSum / clsStus.length).toFixed(2) : "0.00";
        tableRowsHtml += `
            <tr class="hover:bg-surface-50">
                <td class="p-2.5 text-center font-bold text-brand-600">${cls}</td>
                <td class="p-2.5 text-center">${clsStus.length}</td>
                <td class="p-2.5 text-center font-bold text-emerald-600">${Math.max(...clsScores, 0)}</td>
                <td class="p-2.5 text-center font-bold text-[#F04A4A]">${Math.min(...clsScores, 0)}</td>
                <td class="p-2.5 text-center font-black">${clsAvg} 점</td>
            </tr>
        `;
    });
    tbody.innerHTML = tableRowsHtml;
}
