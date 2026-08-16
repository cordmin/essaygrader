/**
 * AI 서술형 채점 시스템 — 중앙 상태(State) 및 데이터 정합성 관리자
 */

const AppState = {
    qData: [],                     // 문항 데이터 목록 [{ id, title, max_score, question, model, rules, keywords, cropData }]
    curQ: null,                    // 현재 선택된 문항 인덱스
    stuList: [],                   // 학생 답안지 목록 [{ page, filename, class, num, name, results: {}, totalScore }]
    cropper: null,                 // Cropper.js 인스턴스
    isPaused: false,               // 채점 일시정지 여부
    viewQIdx: null,                // 문항별 보기 선택 인덱스
    currentViewSIdx: null,         // 학생별 보기 선택 인덱스
    delTargetIdx: null,            // 학생 삭제 대상 인덱스
    qDeleteTargetIdx: null,        // 문항 삭제 대상 인덱스
    currentResultViewMode: 'Q',    // 'Q' (문항별) 또는 'S' (학생별)
    pendingBatchIndices: [],       // 일괄 채점 대상 문항 인덱스 목록
    gradingSessionId: 0,           // 비동기 채점 루프 취소 제어 토큰

    designSettings: {
        circleSize: 1.0,
        triangleSize: 1.0,
        slashSize: 1.0,
        scoreSize: 1.0
    },

    apiKeys: [],
    customModels: [],
    toastTimer: null,
    autosaveTimer: null
};

// ── 데이터 정합성 보조 함수 ───────────────────────────────────────────

/**
 * 학생의 총점을 안전하게 단일 계산
 */
function calcStudentTotalScore(student) {
    if (!student || !student.results) return 0;
    let sum = 0;
    let hasValid = false;
    for (const res of Object.values(student.results)) {
        if (res && res.score !== undefined && res.score !== "보류" && res.score !== "대기") {
            sum += parseInt(res.score, 10) || 0;
            hasValid = true;
        }
    }
    return sum;
}

/**
 * 문항 삭제 시 학생들의 채점 결과 인덱스 키를 안전하게 재정렬 (Critical Bug 해결)
 */
function reindexStudentResultsAfterQDelete(deletedIndex) {
    AppState.stuList.forEach(st => {
        if (!st.results) return;
        const newResults = {};
        Object.keys(st.results).forEach(key => {
            const numKey = parseInt(key, 10);
            if (numKey < deletedIndex) {
                newResults[numKey] = st.results[numKey];
            } else if (numKey > deletedIndex) {
                newResults[numKey - 1] = st.results[numKey];
            }
            // numKey === deletedIndex는 삭제됨
        });
        st.results = newResults;
        st.totalScore = calcStudentTotalScore(st);
    });
}
