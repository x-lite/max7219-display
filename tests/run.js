// Tests for matrixDisplay.ts, run in Node with a fake SPI bus: npm install, then npm test.
//
// The extension is transpiled with TypeScript and run against stand-ins for the micro:bit APIs.
// Every byte it sends is recorded per LOAD cycle (CS low ... CS high), and a model of the chips,
// written separately from the extension, turns those bytes back into the picture the LEDs show.
const fs = require('fs');
const os = require('os');
const path = require('path');
const ts = require('typescript');

// ---- Load the extension with fake micro:bit APIs ----
function load() {
    const shims = `
        Math.clamp = (lo, hi, v) => Math.min(hi, Math.max(lo, v));
        Math.idiv = (a, b) => (a / b) | 0;
        const DigitalPin = { P13: 13, P14: 14, P15: 15, P16: 16 };
        const bus = { cycles: [], cur: null, transfers: 0, spiHz: null };
        const pins = {
            createBuffer: n => new Uint8Array(n),
            digitalWritePin(p, v) {
                if (p != 16) return;
                if (v == 0) bus.cur = [];
                else if (bus.cur) { bus.cycles.push(bus.cur); bus.cur = null; }
            },
            spiPins() {}, spiFormat() {},
            spiFrequency(hz) { bus.spiHz = hz; },
            spiWrite(b) { bus.cur.push(b); },
            spiTransfer(cmd, resp) {
                if (!cmd) throw new Error('spiTransfer with no command buffer');
                bus.transfers++;
                for (const b of cmd) bus.cur.push(b);
            }
        };
        const basic = { pause() {} };
    `;
    const src = fs.readFileSync(path.join(__dirname, '..', 'matrixDisplay.ts'), 'utf8');
    const js = ts.transpile(shims + src + '\nmodule.exports = { MD: MatrixDisplay, bus };', { target: ts.ScriptTarget.ES2019 });
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'max7219-')), 'matrixDisplay.js');
    fs.writeFileSync(file, js);
    return require(file);
}

// ---- The hardware model ----
// Where each chain index sits for a standard layout, from the physical description: the micro:bit's DIN
// feeds the nearest matrix; an upright module has DIN on its right, so the chain runs right to left
// along an upright row and left to right along a turned one. Chain index 0 is sent first, so it is the
// matrix farthest from the micro:bit.
function layoutModel(cols, rows, layout) {
    const fromTop = layout == 2 || layout == 3;
    const serpentine = layout == 0 || layout == 2;
    const count = cols * rows;
    const place = [];
    for (let k = 0; k < rows; k++) {              // k-th row along the chain
        const row = fromTop ? k : rows - 1 - k;
        const turned = serpentine && k % 2 == 1;
        for (let j = 0; j < cols; j++) {          // j-th matrix along that row
            const p = k * cols + j;               // position from the micro:bit, 0 = nearest
            place[count - 1 - p] = { col: turned ? j : cols - 1 - j, row, rot: turned ? 2 : 0 };
        }
    }
    return place;
}

// The picture the LEDs show, from the data registers each chip holds after the cycles sent.
// On an upright module register r lights row r - 1 counting from the top (register 8 is the bottom
// edge) and bit 7 is the leftmost LED. A module turned q quarter-turns clockwise shows its own pixel
// (x, y) at the position below.
function picture(cycles, place, cols, rows) {
    const count = cols * rows;
    const regs = place.map(() => new Array(9).fill(0));
    for (const c of cycles) {
        if (c.length != count * 2) throw new Error('cycle of ' + c.length + ' bytes, expected ' + count * 2);
        for (let m = 0; m < count; m++) {
            const reg = c[2 * m], data = c[2 * m + 1];
            if (reg >= 1 && reg <= 8) regs[m][reg] = data;
        }
    }
    const lit = new Set();
    place.forEach((pl, m) => {
        for (let reg = 1; reg <= 8; reg++) {
            for (let bit = 0; bit < 8; bit++) {
                if (!(regs[m][reg] & (1 << bit))) continue;
                const x = 7 - bit, y = reg - 1;
                const [dx, dy] = [[x, y], [7 - y, x], [7 - x, 7 - y], [y, 7 - x]][pl.rot];
                lit.add((pl.col * 8 + dx) + ',' + (pl.row * 8 + dy));
            }
        }
    });
    return lit;
}

// ---- Tests ----
let failures = 0, passes = 0;
function check(name, ok, detail) {
    if (ok) passes++;
    else { failures++; console.log('FAIL ' + name + (detail ? '  (' + detail + ')' : '')); }
}
let seed = 7;
const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; };
const LAYOUTS = ['SerpentineFromBottom', 'ProgressiveFromBottom', 'SerpentineFromTop', 'ProgressiveFromTop'];

{
    const { MD, bus } = load();
    // Before init(): nothing is sent and nothing throws
    let threw = null;
    try {
        MD.setBrightness(9); MD.setSpiFrequency(4000000); MD.clear(); MD.plot(1, 1); MD.show(); MD.selfTest(0); MD.wake();
    } catch (e) { threw = e.message; }
    check('calls before init() do not throw', threw == null, threw);
    check('calls before init() send nothing', bus.cycles.length == 0, bus.cycles.length + ' cycles');

    // init() uses the brightness and SPI speed set before it
    MD.init(4, 3, 0, 16, 15, 14, 13);
    const intensity = bus.cycles.filter(c => c[0] == 10);
    check('init() sends the brightness set before it', intensity.length == 1 && intensity[0][1] == 9);
    check('init() uses the SPI speed set before it', bus.spiHz == 4000000, bus.spiHz);
    MD.setSpiFrequency(50000000);
    check('SPI speed is clamped to 10 MHz', bus.spiHz == 10000000, bus.spiHz);
    MD.setSpiFrequency(1000000);

    // Brightness survives wake()
    bus.cycles = [];
    MD.setBrightness(12); MD.wake();
    check('wake() keeps the brightness', bus.cycles.filter(c => c[0] == 10).map(c => c[1]).join() == '12,12');
    bus.cycles = [];
    MD.setBrightness(99);
    check('brightness is clamped to 15', bus.cycles[0][1] == 15);

    // show(): one transfer per LOAD cycle, 8 cycles
    bus.cycles = []; bus.transfers = 0;
    MD.show();
    check('show() sends 8 LOAD cycles, one SPI transfer each', bus.cycles.length == 8 && bus.transfers == 8, bus.cycles.length + ' cycles, ' + bus.transfers + ' transfers');

    // selfTest(): only the matrix nearest the micro:bit (sent last) gets display-test on
    bus.cycles = [];
    MD.selfTest(0);
    const on = bus.cycles[0];
    const only = on.slice(0, -2).every(b => b == 0) && on[on.length - 2] == 15 && on[on.length - 1] == 1;
    check('selfTest() turns on test mode in the nearest matrix only', only, on.join());
    check('selfTest() turns it off again for all', bus.cycles[1].every((b, i) => i % 2 == 0 ? b == 15 : b == 0));
}

// The picture on the LEDs matches the frame drawn, for every standard layout and for custom rotations
for (const [cols, rows] of [[4, 3], [4, 1], [1, 1], [2, 4], [3, 2], [1, 5]]) {
    for (let layout = 0; layout < 4; layout++) {
        const { MD, bus } = load();
        MD.init(cols, rows, layout, 16, 15, 14, 13);
        check(`${cols}x${rows} ${LAYOUTS[layout]}: size`, MD.width() == cols * 8 && MD.height() == rows * 8);
        for (let t = 0; t < 20; t++) {
            let place = layoutModel(cols, rows, layout);
            if (t % 4 == 3) {
                // custom: same positions, random quarter-turns, placed with placeMatrix()
                place = place.map(p => ({ col: p.col, row: p.row, rot: Math.floor(rand() * 4) }));
                place.forEach((p, m) => MD.placeMatrix(m, p.col, p.row, p.rot));
            } else {
                MD.useLayout(layout);
            }
            const want = new Set();
            MD.clear();
            for (let i = 0; i < cols * rows * 20; i++) {
                const x = Math.floor(rand() * cols * 8), y = Math.floor(rand() * rows * 8);
                MD.plot(x, y);
                want.add(x + ',' + y);
            }
            // a few off the display, which must be ignored
            MD.plot(-1, 0); MD.plot(0, -1); MD.plot(cols * 8, 0); MD.plot(0, rows * 8);
            bus.cycles = [];
            MD.show();
            const got = picture(bus.cycles, place, cols, rows);
            const same = got.size == want.size && [...want].every(k => got.has(k));
            check(`${cols}x${rows} ${LAYOUTS[layout]} frame ${t}${t % 4 == 3 ? ' (custom rotations)' : ''}: LEDs match the frame`, same,
                `${want.size} drawn, ${got.size} lit`);
            for (const k of want) {
                const [x, y] = k.split(',').map(Number);
                if (!MD.point(x, y)) { check('point() reads back ' + k, false); break; }
            }
        }
    }
}

console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
