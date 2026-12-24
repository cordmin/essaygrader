// 수식이 든 글 칸 점검: node test_math.js
const fs = require('fs'), assert = require('assert');
const katex = require('./static/vendor/katex/katex.min.js');
const src = fs.readFileSync(__dirname + '/static/app.js', 'utf8');
const part = src.slice(src.indexOf('// ── 수식이 든 글 칸 ─'), src.indexOf('// ── 수식이 든 글 칸 끝'));
const { boxText, fillBox, addBraces, saveLines, editLines, drawTex, MATH_KEYS } = new Function(`
    const mathChip = tex => ({ nodeType: 1, tagName: 'SPAN', dataset: { tex }, childNodes: [{ nodeType: 3, data: '그림' }] });
    ${part}
    return { boxText, fillBox, addBraces, saveLines, editLines, drawTex, MATH_KEYS };`)();

// 칸에 넣었다가 다시 글자로 꺼내면 처음과 똑같아야 한다 (저장 파일과 AI에 가는 글)
const box = { childNodes: [], replaceChildren(...list) { this.childNodes = list.map(n => typeof n === 'string' ? { nodeType: 3, data: n } : n); } };
const chips = () => box.childNodes.filter(n => n.dataset).map(n => n.dataset.tex);
for (const [text, want] of [
    ['', []], ['수식 없는 글\n둘째 줄', []], ['값은 5$이다', []], ['$$', []],
    ['$x$', ['x']], ['해는 $\\frac{1}{2}$ 또는 $x^{2}$이다.\n끝', ['\\frac{1}{2}', 'x^{2}']], ['$a$$b$', ['a', 'b']],
]) {
    fillBox(box, text);
    assert.equal(boxText(box), text);
    assert.deepEqual(chips(), want);
}

// 한 글자를 붙여 쓴 수식에 괄호를 씌운다
for (const [tex, want] of [
    ['\\log_28', '\\log_{2}8'], ['22\\sqrt755', '22\\sqrt{7}55'], ['2^35', '2^{3}5'], ['\\frac12x', '\\frac{1}{2}x'],
    ['x^{10}', 'x^{10}'], ['\\sqrt[3]{x}', '\\sqrt[3]{x}'], ['\\sum_{k=1}^n', '\\sum_{k=1}^{n}'], ['a^{\\prime}', 'a^{\\prime}'],
]) assert.equal(addBraces(tex), want);

// 여러 줄 수식은 그릴 수 있는 꼴로 저장하고, 고칠 때 되돌린다
const two = '\\displaylines{x+1\\\\ \\frac{1}{2}}', saved = '\\begin{array}{l}x+1\\\\ \\frac{1}{2}\\end{array}';
assert.equal(saveLines(two), saved);
assert.equal(editLines(saved), two);
assert.equal(saveLines('\\displaylines{x+1\\\\ \\\\ }'), 'x+1');   // 끝에 엔터만 더 친 것
assert.equal(saveLines('\\displaylines{\\\\ }'), '');
assert.doesNotThrow(() => katex.renderToString(saved + '\\;', { throwOnError: true }));

// 채점 결과: 수식은 조각으로, 틀린 말·애매한 말은 색으로. 수식 속 말이면 그 조각에 색을 칠한다
const words = src.slice(src.indexOf('function markWords'), src.indexOf('function openZoom'));
const markWords = new Function('esc', 'mathChip', words + 'return markWords;')(s => s.replace(/</g, '&lt;'), tex => {
    const list = [];
    return { classList: { add: c => list.push(c) }, get outerHTML() { return `[${[tex, ...list].join('|')}]`; } };
});
for (const [text, marks, want] of [
    [null, {}, ''], ['a<b', { wrong: null }, 'a&lt;b'],
    ['답은 $x=2$ 또는 3', {}, '답은 [x=2] 또는 3'],
    ['답은 $x=2$ 또는 3', { wrong: ['$x=2$'], ambiguous: ['3', ''] }, '답은 [x=2|markup-wrong] 또는 <span class="markup-ambiguous">3</span>'],
    ['$x=-2$ 또는 $x=-3$', { wrong: ['$x=-2$ 또는 $x=-3$'] }, '[x=-2|markup-wrong] <span class="markup-wrong">또는</span> [x=-3|markup-wrong]'],
    ['$\\frac{1}{b}$', { ambiguous: ['a'] }, '[\\frac{1}{b}]'], ['$\\frac{1}{a}$', { ambiguous: ['a'] }, '[\\frac{1}{a}|markup-ambiguous]'],
]) assert.equal(markWords(text, marks), want);

// 편집기 단추의 수식은 모두 그릴 수 있어야 한다
for (const [tex, name] of MATH_KEYS) for (const fill of ['\\square ', 'x'])
    assert.doesNotThrow(() => katex.renderToString(drawTex(tex.replace(/#[@0?]/g, fill)), { throwOnError: true }), name);
console.log(`OK: 수식 칸과 단추 ${MATH_KEYS.length}개 정상`);
