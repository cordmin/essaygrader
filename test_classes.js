// 학급 설정·합치기 계산 점검: node test_classes.js
const fs = require('fs'), assert = require('assert');
const src = fs.readFileSync(__dirname + '/static/app.js', 'utf8');
const part = src.slice(src.indexOf('// ── 학급 설정 ─'), src.indexOf('// ── 학급 설정 끝'));
const { splitClass, mergeClass, setClassNo, moveClassEnd, load, show } = new Function(`let stuList = []; ${part}
    return { splitClass, mergeClass, setClassNo, moveClassEnd, load: list => stuList = list,
        show: () => stuList.map(st => { if (st.name !== st.class + ' ' + st.num + '번') throw Error(st.name); return parseInt(st.class) + '-' + st.num; }).join(' ') };`)();
const start = n => load(Array.from({ length: n }, (_, i) => ({ class: '1반', num: i + 1, name: `1반 ${i + 1}번`, results: { 0: { score: i } } })));

let list = start(6);
splitClass(4); assert.equal(show(), '1-1 1-2 1-3 1-4 2-1 2-2');
splitClass(2); assert.equal(show(), '1-1 1-2 2-1 2-2 3-1 3-2');   // 가운데를 나누면 뒤의 반이 하나씩 밀린다
assert.deepEqual(list.map(st => st.results[0].score), [0, 1, 2, 3, 4, 5]);   // 점수는 그 답안지에 그대로 남는다
mergeClass(2); assert.equal(show(), '1-1 1-2 1-3 1-4 2-1 2-2');   // 합치면 나누기 전으로 돌아간다
splitClass(2);
assert(setClassNo(0, 3)); assert.equal(show(), '3-1 3-2 4-1 4-2 5-1 5-2');   // 3반부터 시작하는 묶음
assert(setClassNo(4, 7)); assert.equal(show(), '3-1 3-2 4-1 4-2 7-1 7-2');
splitClass(1); assert.equal(show(), '3-1 4-1 5-1 5-2 7-1 7-2');   // 떨어져 있는 7반은 밀지 않는다
for (const no of [3, 0, -1, NaN]) assert(!setClassNo(1, no));      // 앞 반과 겹치거나 없는 숫자
assert.equal(show(), '3-1 4-1 5-1 5-2 7-1 7-2');

list = start(5);
list.slice(2).forEach(st => { st.num++; st.name = `1반 ${st.num}번`; });   // 3번 결석
splitClass(3); assert.equal(show(), '1-1 1-2 1-4 2-1 2-2');
mergeClass(3); assert.equal(show(), '1-1 1-2 1-4 1-5 1-6');

list = start(7);
moveClassEnd(0, 2); assert.equal(show(), '1-1 1-2 2-1 2-2 2-3 2-4 2-5');   // 마지막 반을 줄이면 남은 답안지가 다음 반이 된다
moveClassEnd(2, 4); assert.equal(show(), '1-1 1-2 2-1 2-2 3-1 3-2 3-3');
moveClassEnd(0, 3); assert.equal(show(), '1-1 1-2 1-3 2-1 3-1 3-2 3-3');   // 늘리면 바로 뒤 반에서만 가져온다
moveClassEnd(0, 1); assert.equal(show(), '1-1 2-1 2-2 2-3 3-1 3-2 3-3');   // 줄이면 바로 뒤 반에 넘긴다
assert(setClassNo(4, 7)); moveClassEnd(1, 5); assert.equal(show(), '1-1 2-1 2-2 2-3 2-4 7-1 7-2');   // 띄어 쓴 반 숫자는 그대로
assert.deepEqual(list.map(st => st.results[0].score), [0, 1, 2, 3, 4, 5, 6]);
list = start(3);
moveClassEnd(0, 2); assert.equal(show(), '1-1 1-2 2-1');
moveClassEnd(0, 3); assert.equal(show(), '1-1 1-2 1-3');   // 끝까지 되돌리면 나누기 전으로 돌아간다
list = start(6);
splitClass(3); list.slice(1, 3).forEach(st => { st.num++; st.name = `1반 ${st.num}번`; });   // 1반 2번 결석
moveClassEnd(0, 2); assert.equal(show(), '1-1 1-3 2-1 2-2 2-3 2-4');
moveClassEnd(0, 3); assert.equal(show(), '1-1 1-3 1-4 2-1 2-2 2-3');       // 옮겼다 되돌려도 결석 번호가 남는다
console.log('OK: 학급 설정·합치기 정상');
