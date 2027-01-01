// Wiring test for a MatrixDisplay. Runs when this extension is opened and flashed on its own;
// games that use the extension never include it. Starts at power-on, runs forever, needs no input.
//
// At power-on the micro:bit's own LEDs scroll the version and configured size, e.g. "t1 4x3"
// (matrices across x down), then show the phase number 0-5. The phases repeat, about 30 s a cycle.
//
// 0. Self-test: the matrix nearest the micro:bit goes fully lit for 3 s (chip test mode, no set-up).
//                                              -> checks power, ground and its DIN/CS/CLK
// 1. Rows of matrices light one at a time, top to bottom.
//                                              -> checks the layout's row order
// 2. Each matrix gets an upright "L" in its bottom-left corner, left to right, bottom row first.
//                                              -> checks matrix order and orientation
// 3. A 1-pixel frame round the whole display.  -> checks the outer edges
// 4. A 6x6 ball bounces, touching every edge.  -> checks bounds and drawing across matrix seams

// ---- Configuration: set these to match the hardware ----
const TEST_COLS = 4;   // matrices across
const TEST_ROWS = 3;   // matrices down
const TEST_LAYOUT = MatrixDisplay.Layout.SerpentineFromBottom;
// ---------------------------------------------------------

const TEST_VERSION = "t2";  // bump when this test changes

const BALL = [
    [0, 1, 1, 1, 1, 0],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1],
    [0, 1, 1, 1, 1, 0]
];

function testMarkers() {
    MatrixDisplay.clear();
    for (let row = TEST_ROWS - 1; row >= 0; row--) {
        for (let col = 0; col < TEST_COLS; col++) {
            let x0 = col * 8;
            let bottom = row * 8 + 7;
            for (let i = 0; i < 5; i++) MatrixDisplay.plot(x0, bottom - i);  // up the left side
            for (let i = 1; i < 3; i++) MatrixDisplay.plot(x0 + i, bottom);  // short foot along the bottom
            MatrixDisplay.show();
            basic.pause(300);
        }
    }
    basic.pause(1000);
}

function testFrame() {
    let w = MatrixDisplay.width();
    let h = MatrixDisplay.height();
    MatrixDisplay.clear();
    for (let x = 0; x < w; x++) {
        MatrixDisplay.plot(x, 0);
        MatrixDisplay.plot(x, h - 1);
    }
    for (let y = 0; y < h; y++) {
        MatrixDisplay.plot(0, y);
        MatrixDisplay.plot(w - 1, y);
    }
    MatrixDisplay.show();
    basic.pause(1500);
}

function testBounce() {
    let maxX = MatrixDisplay.width() - BALL.length;
    let maxY = MatrixDisplay.height() - BALL.length;
    let x = 0;
    let y = 0;
    let dx = 1;
    let dy = 1;
    for (let step = 0; step < 468; step++) {  // about 20 s
        MatrixDisplay.clear();
        MatrixDisplay.drawBitmap(BALL, x, y);
        MatrixDisplay.show();
        x += dx;
        y += dy;
        if (x <= 0 || x >= maxX) dx = -dx;
        if (y <= 0 || y >= maxY) dy = -dy;
        basic.pause(40);
    }
}

// Speed: time 50 show() calls of a busy frame and scroll the frames per second on the micro:bit
function testSpeed() {
    MatrixDisplay.clear();
    for (let y = 0; y < MatrixDisplay.height(); y++) {
        for (let x = 0; x < MatrixDisplay.width(); x++) {
            if ((x + y) % 2 == 0) MatrixDisplay.plot(x, y);
        }
    }
    let start = input.runningTime();
    for (let i = 0; i < 50; i++) MatrixDisplay.show();
    let elapsed = input.runningTime() - start;
    basic.showString(Math.idiv(50000, Math.max(1, elapsed)) + "fps");
}

basic.showString(TEST_VERSION + " " + TEST_COLS + "x" + TEST_ROWS);
MatrixDisplay.init(TEST_COLS, TEST_ROWS, TEST_LAYOUT, DigitalPin.P16, DigitalPin.P15, DigitalPin.P14, DigitalPin.P13);

basic.forever(() => {
    basic.showNumber(0);
    MatrixDisplay.selfTest();
    MatrixDisplay.wake();  // each cycle, so a matrix connected mid-run gets set up too
    basic.showNumber(1);
    MatrixDisplay.sweepRows();
    basic.showNumber(2);
    testMarkers();
    basic.showNumber(3);
    testFrame();
    basic.showNumber(4);
    testBounce();
    basic.showNumber(5);
    testSpeed();
});
