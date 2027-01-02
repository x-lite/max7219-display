# max7219-display

A MakeCode extension for the BBC micro:bit that drives a grid of daisy-chained MAX7219 8×8 LED matrices as one display. It works with any number of matrices across and down, and several chain layouts.

## Add it to a project

In MakeCode, choose **Extensions**, then paste `https://github.com/x-lite/max7219-display` into the search box.

Or add it to `pxt.json`:

```json
"dependencies": {
    "core": "*",
    "max7219-display": "github:x-lite/max7219-display#v1.0.0"
}
```

## Use it

```ts
// 4 matrices across, 3 down, chain fed into the bottom row, every second row turned 180°
MatrixDisplay.init(4, 3, MatrixDisplay.Layout.SerpentineFromBottom,
    DigitalPin.P16, DigitalPin.P15, DigitalPin.P14, DigitalPin.P13);  // CS, DIN, MISO (unused), CLK

basic.forever(() => {
    MatrixDisplay.clear();
    MatrixDisplay.drawBitmap([[0, 1, 0], [1, 1, 1], [0, 1, 0]], 10, 5);
    MatrixDisplay.plot(0, 0);
    MatrixDisplay.show();
    basic.pause(50);
});
```

Every function except `drawBitmap` has a block, under **Matrix Display** (the set-up ones under **more**). Calls made before `init()` do nothing.

Coordinates start at the top-left: x = 0 is the left edge, y = 0 the top edge, as on the micro:bit's own LEDs. Drawing changes a frame in memory; `show()` sends it to the matrices.

| Function | What it does |
|---|---|
| `init(cols, rows, layout, cs, mosi, miso, sck)` | Set up the display. Call once first |
| `width()`, `height()` | Size in pixels |
| `clear()` | Turn every pixel off |
| `plot(x, y)`, `setPixel(x, y, on)`, `point(x, y)` | Set, change or read one pixel |
| `drawBitmap(bitmap, x, y)` | Draw `bitmap[row][col]` (row 0 at the top) with its top-left at (x, y); clipped at the edges |
| `show()` | Send the frame to the matrices |
| `setBrightness(0–15)` | Brightness; 5 at start-up. Kept across `wake()`, and can be set before `init()` |
| `setSpiFrequency(hz)` | SPI clock, 100 kHz to 10 MHz; 1 MHz at start-up. Lower it if long wires give glitches. Can be set before `init()` |
| `sweepRows()` | Light each row of matrices in turn, to check the layout |
| `selfTest()` | Put the matrix nearest the micro:bit into chip test mode for 3 s, to check its wiring |
| `wake()` | Send the start-up settings again, e.g. after reconnecting a matrix; keeps the brightness |
| `useLayout(layout)`, `placeMatrix(chainIndex, col, row, rotation)` | Change the layout, or place each matrix yourself |

## Layouts

"Upright" means the way a 4-in-1 module reads normally: DIN on the right, DOUT on the left. The micro:bit always feeds the right-hand end of the first row.

| Layout | Chain route | Mounting |
|---|---|---|
| `SerpentineFromBottom` | Bottom row, then up a row at a time | Every second row turned 180°, so each DOUT sits beside the next DIN: short links |
| `ProgressiveFromBottom` | Bottom row, then up a row at a time | All upright: long links from each row's left end to the next row's right end |
| `SerpentineFromTop` | Top row, then down a row at a time | As serpentine, from the top |
| `ProgressiveFromTop` | Top row, then down a row at a time | As progressive, from the top |

For anything else, such as single matrices in an odd shape or modules turned 90°, call `placeMatrix` once for every matrix after `init`. Chain index 0 is the matrix farthest from the micro:bit. The rotation is how that matrix is mounted, clockwise from upright: `Rotation.R0`, `R90`, `R180` or `R270`.

## Wiring test

Opening this repository itself in MakeCode and flashing it runs `test.ts`: a wiring test that starts at power-on and needs no input. Set `TEST_COLS`, `TEST_ROWS` and `TEST_LAYOUT` at its top to match the hardware. The micro:bit scrolls the version and size (e.g. `t2 4x3`), then shows each phase number.

| Phase | You should see | If not |
|---|---|---|
| 0 Self-test | The matrix nearest the micro:bit fully lit and bright for 3 s | Dark: no 5V there, grounds not joined, or DIN/CS/CLK not reaching it (check they go to DIN, not DOUT). Lit but nothing else works: see logic levels below |
| 1 Rows | Each row of matrices fully lit in turn, top to bottom | Out of order: the layout doesn't match the chain route |
| 2 Markers | An upright "L" in the bottom-left of each matrix, added left to right, bottom row first | L in the wrong matrix: chain order. Upside down: that row is mounted the other way from the layout. One mirrored: that matrix is fitted the wrong way round |
| 3 Frame | A 1-pixel border round the whole display | A gap shows a missing edge |
| 4 Ball | A 6×6 ball bouncing off all four edges | Cut, doubled or jumping at a seam: mapping problem |
| 5 Speed | A checkerboard, then the micro:bit scrolls how many frames per second `show()` manages (`fps`) | Only a measurement: compare releases, or chain lengths, to see what changed |

## Hardware notes

- Power the matrices from their own 5V supply, not the micro:bit, and join all the grounds.
- The MAX7219 on 5V officially wants at least 3.5V logic; the micro:bit gives 3.3V. It usually works. If it doesn't, put a 74HCT125 level shifter on DIN, CS and CLK.
- Each `show()` sends 8 LOAD cycles of 2 bytes per matrix, at 1 MHz by default: a few milliseconds for 12 matrices.

## Build and test locally

```
npx makecode build
npm install
npm test
```

`mkc.json` points the build at the live editor, which has the tighter program-size limit. `npm test` runs `tests/run.js` in Node: it runs the driver against a fake SPI bus and a model of the chips, and checks that the LEDs show the frame drawn for every layout, plus brightness, wake, self-test and calls before `init()`. CI runs both builds (live and beta) and the tests.
