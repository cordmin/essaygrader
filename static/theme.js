// Tailwind 색·모서리·글꼴 설정. 색 값은 app.css 의 :root 한 곳에서만 고친다. (index.html, ref_guide.html 공용)
const ramp = (name, steps) => Object.fromEntries(steps.map(s => [s, `rgb(var(--${name}-${s}) / <alpha-value>)`]));
const color = name => `rgb(var(--${name}) / <alpha-value>)`;
tailwind.config = {
    theme: {
        extend: {
            colors: {
                brand: ramp('brand', [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]),
                surface: ramp('surface', [0, 50, 100, 200, 300]),
                chrome: color('chrome'), 'chrome-text': color('chrome-text'),
                line: color('line'), 'text-main': color('text-main'),
                stone: color('stone'), pebble: color('pebble'), coral: color('coral'),
            },
            borderRadius: { sm: '4px', md: '6px', lg: '8px', xl: '14px', '2xl': '18px' },
        },
    },
};
