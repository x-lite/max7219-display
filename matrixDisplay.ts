/**
 * A display made of 8x8 MAX7219 LED matrices, all on one daisy chain, arranged in a grid.
 *
 * Coordinates: x = 0 is the left edge, y = 0 is the TOP edge (as on the micro:bit's own LEDs).
 * Draw with clear / plot / drawBitmap, then call show() to send the frame to the matrices.
 *
 * The chain order and how each matrix is mounted are set once at start-up: pick a standard
 * layout in init(), or describe every matrix yourself with placeMatrix().
 */
//% color="#d0342c" icon="\uf00a" block="Matrix display"
namespace MatrixDisplay {

    /** How the chain runs through the grid */
    export enum Layout {
        /**
         * The chain enters the bottom row at its right-hand end and climbs a row at a time.
         * Every second row, counting from the bottom, is mounted turned 180 degrees, so each
         * DOUT sits beside the next row's DIN and the links between rows are short.
         */
        SerpentineFromBottom = 0,
        /** As SerpentineFromBottom, but every row upright: long links from each row's left end to the next row's right end */
        ProgressiveFromBottom = 1,
        /** As SerpentineFromBottom, but entering the top row and working down */
        SerpentineFromTop = 2,
        /** As ProgressiveFromBottom, but entering the top row and working down */
        ProgressiveFromTop = 3
    }

    /** How a matrix is mounted, in degrees clockwise from upright (upright: DIN on the right, DOUT on the left, as on 4-in-1 modules) */
    export enum Rotation {
        //% block="0°"
        R0 = 0,
        //% block="90°"
        R90 = 1,
        //% block="180°"
        R180 = 2,
        //% block="270°"
        R270 = 3
    }

    const SIZE = 8;

    // MAX7219 registers
    const REG_NOOP = 0;
    const REG_DECODE = 9;
    const REG_INTENSITY = 10;
    const REG_SCANLIMIT = 11;
    const REG_SHUTDOWN = 12;
    const REG_DISPLAYTEST = 15;

    let _cols = 0;
    let _rows = 0;
    let _count = 0;
    let _cs = DigitalPin.P16;
    // Per chain index (0 = first sent = farthest from the micro:bit): grid position and mounting
    let _chainCol: number[] = [];
    let _chainRow: number[] = [];
    let _chainRot: number[] = [];
    // Frame, one byte per matrix row, upright: matrix (col, row) starts at ((row * _cols) + col) * 8,
    // byte 0 is its top row, bit 7 its leftmost LED
    let _frame: Buffer = null;
    // One LOAD cycle's worth of SPI bytes: a (register, data) pair per matrix, chain index 0 first
    let _cycle: Buffer = null;
    // Kept so wake() can send it again; setBrightness may be called before init()
    let _brightness = 5;
    // SPI clock. 1 MHz is safe on breadboard wiring; the MAX7219 itself takes up to 10 MHz
    let _spiHz = 1000000;

    /**
     * Set up the display. Call once, before anything else.
     * @param cols matrices across, e.g. 4 for one 4-in-1 module
     * @param rows matrices down
     * @param layout how the chain runs through the grid
     * @param cs LOAD/CS pin; mosi DIN pin; miso unused, but SPI needs a pin; sck CLK pin
     */
    //% block="set up matrix display $cols wide $rows high $layout CS $cs DIN $mosi MISO $miso CLK $sck"
    //% cols.defl=4 rows.defl=1 cs.defl=DigitalPin.P16 mosi.defl=DigitalPin.P15 miso.defl=DigitalPin.P14 sck.defl=DigitalPin.P13
    export function init(cols: number, rows: number, layout: Layout,
        cs: DigitalPin, mosi: DigitalPin, miso: DigitalPin, sck: DigitalPin) {
        _cols = cols;
        _rows = rows;
        _count = cols * rows;
        _cs = cs;
        _frame = pins.createBuffer(_count * SIZE);
        _cycle = pins.createBuffer(_count * 2);
        _chainCol = [];
        _chainRow = [];
        _chainRot = [];
        for (let m = 0; m < _count; m++) {
            _chainCol.push(0);
            _chainRow.push(0);
            _chainRot.push(Rotation.R0);
        }
        useLayout(layout);

        pins.digitalWritePin(_cs, 1);
        pins.spiPins(mosi, miso, sck);
        pins.spiFormat(8, 3);
        pins.spiFrequency(_spiHz);
        wake();
        clear();
        show();
    }

    /** Re-place every matrix for one of the standard layouts */
    //% block="use matrix display layout $layout" advanced=true
    export function useLayout(layout: Layout) {
        let fromTop = layout == Layout.SerpentineFromTop || layout == Layout.ProgressiveFromTop;
        let serpentine = layout == Layout.SerpentineFromBottom || layout == Layout.SerpentineFromTop;
        // k counts rows along the chain: k = 0 is the row the micro:bit feeds
        for (let k = 0; k < _rows; k++) {
            let row = fromTop ? k : _rows - 1 - k;
            let turned = serpentine && k % 2 == 1;
            // The row the micro:bit feeds is sent last, so it is the last group on the chain
            let group = _rows - 1 - k;
            for (let i = 0; i < _cols; i++) {
                // Within a group, index 0 is farthest along: the left end of an upright row, the right end of a turned one
                let col = turned ? _cols - 1 - i : i;
                placeMatrix(group * _cols + i, col, row, turned ? Rotation.R180 : Rotation.R0);
            }
        }
    }

    /**
     * Describe one matrix yourself, for layouts the standard ones don't cover.
     * @param chainIndex position along the chain: 0 is the matrix farthest from the micro:bit
     * @param col grid column, 0 = left
     * @param row grid row, 0 = top
     * @param rotation how it is mounted, clockwise from upright
     */
    //% block="place matrix $chainIndex at column $col row $row turned $rotation" advanced=true
    export function placeMatrix(chainIndex: number, col: number, row: number, rotation: Rotation) {
        _chainCol[chainIndex] = col;
        _chainRow[chainIndex] = row;
        _chainRot[chainIndex] = rotation;
    }

    /**
     * SPI clock speed in Hz, 1 MHz by default. Faster makes show() quicker; the MAX7219 takes up to
     * 10 MHz, but long or loose wiring may need it lower. Can be called before or after init().
     */
    //% block="set matrix display SPI speed $hz Hz"
    //% hz.defl=1000000 advanced=true
    export function setSpiFrequency(hz: number) {
        _spiHz = Math.clamp(100000, 10000000, hz);
        if (_count > 0) pins.spiFrequency(_spiHz);
    }

    /** Display width in pixels */
    //% block="matrix display width"
    export function width(): number {
        return _cols * SIZE;
    }

    /** Display height in pixels */
    //% block="matrix display height"
    export function height(): number {
        return _rows * SIZE;
    }

    /** Brightness, 0 (dim) to 15 (bright). The default is 5; it is kept across wake(). */
    //% block="set matrix display brightness $level"
    //% level.min=0 level.max=15 level.defl=5
    export function setBrightness(level: number) {
        _brightness = Math.clamp(0, 15, level);
        sendToAll(REG_INTENSITY, _brightness);
    }

    /** Turn every pixel off (call show() to send it) */
    //% block="clear matrix display"
    export function clear() {
        if (!_frame) return;   // not set up yet
        _frame.fill(0);
    }

    /** Set one pixel; pixels off the display are ignored */
    //% block="plot x $x y $y on matrix display"
    export function plot(x: number, y: number) {
        setPixel(x, y, true);
    }

    /** Turn one pixel on or off; pixels off the display are ignored */
    //% block="set matrix display pixel x $x y $y $on" on.shadow=toggleOnOff on.defl=true
    export function setPixel(x: number, y: number, on: boolean) {
        if (x < 0 || y < 0 || x >= _cols * SIZE || y >= _rows * SIZE) return;
        let i = ((Math.idiv(y, SIZE) * _cols) + Math.idiv(x, SIZE)) * SIZE + y % SIZE;
        let bit = 0x80 >> (x % SIZE);
        _frame[i] = on ? (_frame[i] | bit) : (_frame[i] & ~bit);
    }

    /** Whether a pixel is on */
    //% block="matrix display pixel x $x y $y is on"
    export function point(x: number, y: number): boolean {
        if (x < 0 || y < 0 || x >= _cols * SIZE || y >= _rows * SIZE) return false;
        let i = ((Math.idiv(y, SIZE) * _cols) + Math.idiv(x, SIZE)) * SIZE + y % SIZE;
        return (_frame[i] & (0x80 >> (x % SIZE))) != 0;
    }

    /**
     * Draw a bitmap with its top-left pixel at (x, y). bitmap[0] is the top row; a non-zero entry
     * lights that pixel, zero leaves what is already there. Parts off the display are clipped.
     */
    // No block: blocks can't build an array of arrays
    export function drawBitmap(bitmap: number[][], x: number, y: number) {
        for (let r = 0; r < bitmap.length; r++) {
            let line = bitmap[r];
            for (let c = 0; c < line.length; c++) {
                if (line[c]) setPixel(x + c, y + r, true);
            }
        }
    }

    /** Send the frame to the matrices */
    //% block="show matrix display"
    export function show() {
        // One LOAD cycle per register row: each cycle sends that row to every matrix, chain index 0 first.
        // Register 8 is the row at the matrix's bottom edge when it is upright, register 1 the top.
        for (let reg = SIZE; reg >= 1; reg--) {
            let physicalRow = SIZE - reg;      // 0 = bottom edge of the physical matrix
            for (let m = 0; m < _count; m++) {
                _cycle[2 * m] = reg;
                _cycle[2 * m + 1] = physicalByte(m, physicalRow);
            }
            sendCycle();
        }
    }

    /*
     * The byte for one physical row of chain matrix m. Physical row 0 is the bottom edge and
     * bit 7 the left edge of the matrix as the chip sees it; the rotation says how that maps
     * onto the frame, which is stored upright.
     */
    function physicalByte(m: number, physicalRow: number): number {
        let base = ((_chainRow[m] * _cols) + _chainCol[m]) * SIZE;
        let rot = _chainRot[m];
        if (rot == Rotation.R0) {
            return _frame[base + SIZE - 1 - physicalRow];
        }
        if (rot == Rotation.R180) {
            return reverseBits(_frame[base + physicalRow]);
        }
        // Quarter turns: gather one frame column per physical row
        let out = 0;
        for (let pc = 0; pc < SIZE; pc++) {
            // Frame position (fx, fy), fy = 0 at the top, of physical pixel (pc, physicalRow)
            let fx: number, fy: number;
            if (rot == Rotation.R90) {
                fx = physicalRow;
                fy = pc;
            } else {
                fx = SIZE - 1 - physicalRow;
                fy = SIZE - 1 - pc;
            }
            if (_frame[base + fy] & (0x80 >> fx)) out |= 0x80 >> pc;
        }
        return out;
    }

    function reverseBits(b: number): number {
        let r = 0;
        for (let i = 0; i < SIZE; i++) r = (r << 1) | ((b >> i) & 1);
        return r;
    }

    /** Light each row of matrices in turn, top to bottom, then clear: a quick check that the layout matches the wiring */
    //% block="sweep matrix display rows"
    export function sweepRows(pauseMs: number = 400) {
        for (let row = 0; row < _rows; row++) {
            clear();
            for (let y = row * SIZE; y < (row + 1) * SIZE; y++) {
                for (let x = 0; x < _cols * SIZE; x++) setPixel(x, y, true);
            }
            show();
            basic.pause(pauseMs);
        }
        clear();
        show();
    }

    /**
     * Put the matrix nearest the micro:bit into the chip's built-in test mode (every LED on, full
     * brightness) for ms milliseconds. It needs no set-up, so it checks just power, ground and the
     * three signal wires into the first matrix.
     */
    //% block="matrix display self-test for $ms ms" ms.defl=3000 advanced=true
    export function selfTest(ms: number = 3000) {
        if (_count == 0) return;   // not set up yet
        _cycle.fill(REG_NOOP);                      // no-op (register 0, data 0) for every matrix...
        _cycle[2 * (_count - 1)] = REG_DISPLAYTEST;  // ...except the last one sent, which is the nearest
        _cycle[2 * (_count - 1) + 1] = 1;
        sendCycle();
        basic.pause(ms);
        sendToAll(REG_DISPLAYTEST, 0);
    }

    /** Send the start-up settings to every matrix again (for example after re-connecting one), keeping the brightness */
    //% block="wake matrix display" advanced=true
    export function wake() {
        sendToAll(REG_SHUTDOWN, 0);
        sendToAll(REG_DISPLAYTEST, 0);
        sendToAll(REG_DECODE, 0);
        sendToAll(REG_SCANLIMIT, 7);
        sendToAll(REG_INTENSITY, _brightness);
        sendToAll(REG_SHUTDOWN, 1);
    }

    function sendToAll(register: number, data: number) {
        for (let m = 0; m < _count; m++) {
            _cycle[2 * m] = register;
            _cycle[2 * m + 1] = data;
        }
        sendCycle();
    }

    // One LOAD cycle: send _cycle in a single SPI transfer, then raise CS so every matrix latches its pair.
    // One transfer per cycle, rather than a spiWrite per byte, cuts the per-call overhead of show().
    function sendCycle() {
        if (_count == 0) return;   // not set up yet, e.g. setBrightness before init
        pins.digitalWritePin(_cs, 0);
        pins.spiTransfer(_cycle, null);
        pins.digitalWritePin(_cs, 1);
    }
}
