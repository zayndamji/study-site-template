# bits-registers — bits, floating point, bytes and registers

## What it does
Five interactive views of how data is held in a machine. None assumes a particular processor or language:
widths, names, byte order and flag conventions come from the JSON spec and the options. All values are
`BigInt` bit patterns, so 64-bit work is exact.

| Class | View |
|---|---|
| `br-bits` | A value of 1–64 bits as toggle buttons with named fields, and hex, unsigned, signed (two's complement), binary and optional character boxes kept in step |
| `br-float` | Sign, exponent and fraction of a binary floating-point format: class, exact value, gap to the next value, rounding error of a typed decimal |
| `br-arith` | AND, OR, XOR, NOT, shifts, add and subtract at a chosen width, column by column, with carry, overflow, zero and negative flags |
| `br-bytes` | Memory as rows of bytes with addresses, a text column and labelled ranges; read integers or floats from any byte in either byte order |
| `br-regs` | A stepper over a code listing with a register file, optional memory and flags; changed values are marked |

Bit and byte grids have one tab stop each: arrow keys (Home, End) move, Space or Enter acts.
Nothing is saved between visits.

## Enable
```json
"packages": { "bits-registers": {} }
```
It adds `code-blocks` (used to draw the stepper's listing).

## Markup
Each view is a `.widget` with one of the classes above, a `.lbl`, and a JSON spec:

```html
<div class="widget br-bits">
  <div class="lbl">Try it · Status byte</div>
  <script type="application/json">{ "width": 8, "value": "0x4A" }</script>
</div>
```

**Numbers** in a spec are JSON integers (up to 2⁵³ − 1) or strings: `"42"`, `"-1"`, `"0xFF"`,
`"0b1010"`, `"0o644"`, with optional `_` or spaces. A negative number stands for its two's-complement
pattern. Write large 64-bit values as strings. Bit 0 is the least significant bit. `check` reports
unknown keys, values that do not fit, overlapping fields and unknown register names.

`presets` (optional, all views except `br-regs`) is a list of `{"label": …}` plus values to load.

### br-bits
| Key | Meaning |
|---|---|
| `width` | 1–64 (default 8) |
| `value` | starting value (default 0) |
| `fields` | list of `{"name", "from", "to", "enum"?, "meaning"?}`; `from`/`to` are bit numbers (either order, no overlaps); `enum` maps a field value to its meaning |
| `chars` | `true` adds a character box (one character per byte, most significant first) |
| `presets` | `{"label", "value"}` |

### br-float
| Key | Meaning |
|---|---|
| `format` | `"binary16"`, `"binary32"` (default), `"binary64"`, `"bfloat16"`, or `{"e": 2–15, "f": 1–112, "name"?}` |
| `formats` | formats offered in the chooser (default: the four named ones) |
| `value` | a decimal **string** such as `"0.1"`, `"-0"`, `"inf"`, `"nan"` |
| `bits` | or the bit pattern, e.g. `"0x3DCCCCCD"` |
| `presets` | `{"label", "value" or "bits", "format"?}` |

Rounding is to nearest, ties to even. Changing format re-rounds the same number.

### br-arith
| Key | Meaning |
|---|---|
| `width`, `widths` | starting width and further widths to offer |
| `op`, `ops` | starting operation and those offered: `and or xor not shl shr sar add sub` (default all) |
| `a`, `b` | operands |
| `count` | shift count, 0 to the width |
| `carryOnSubtract` | `"borrow"` or `"carry"`, overriding the option |
| `presets` | `{"label", "op"?, "width"?, "a"?, "b"?, "count"?}` |

`shr` fills with zeros, `sar` with the sign bit. After a shift, carry is the last bit moved out.

### br-bytes
| Key | Meaning |
|---|---|
| `data` | hex text (`"de ad be ef"`) or a list of byte values |
| `base` | address of the first byte (default 0) |
| `perRow` | bytes per row (default: the options; a fixed row scrolls on narrow screens) |
| `text` | `false` hides the text column |
| `highlights` | list of `{"from", "to"?, "label"}` as byte offsets |
| `select` | `{"start": offset, "type": "uint32"}` |
| `order` | `"little"` or `"big"` |
| `types` | offered types: `uint8 int8 uint16 int16 uint32 int32 uint64 int64 float16 bfloat16 float32 float64` |
| `presets` | `{"label", "data"?, "select"?, "order"?}` |

### br-regs
| Key | Meaning |
|---|---|
| `code`, `lang` | listing (string or list of lines) and its `code-blocks` language (default plain) |
| `registers` | list of `{"name", "width"?: 32, "value"?, "views"?}` |
| `views` | sub-registers: `{"name", "bits": 8}` (low bits) or `{"name", "from", "to"}`; `"clears": true` means writing the view zeroes the rest of the register (otherwise the rest is kept) |
| `memory` | list of `{"addr", "value"?, "width"?: 8}` |
| `cellWidth` | width of a memory cell first written by a step (default 8) |
| `flags` | list of `{"name", "value": 0 or 1}` |
| `steps` | list of `{"line"?, "note"?, "set"?, "mem"?, "flags"?}`, stating only what the step writes |
| `display` | `"hex"` (default), `"unsigned"` or `"signed"` |

`line` is a listing line number or a list of them; steps may visit lines in any order (loops).
`set` takes register or view names, `mem` takes addresses. The page prints with all steps listed.

## Options
| Option | Default | Meaning |
|---|---|---|
| `bitsPerRow` | `16` | Bits drawn per row in bit strips and column sums on wide screens. |
| `narrowBitsPerRow` | `8` | Bits per row on narrow screens. |
| `bytesPerRow` | `8` | Bytes per row in a memory view whose spec has no "perRow". |
| `narrowBytesPerRow` | `4` | Bytes per row on narrow screens, when the spec has no "perRow". |
| `order` | `"little"` | Byte order a memory view starts with when its spec has no "order": "little" or "big". |
| `carryOnSubtract` | `"borrow"` | What the carry flag means after a subtraction: "borrow" (set when a borrow was needed) or "carry" (the opposite). A spec's "carryOnSubtract" overrides it. |
| `nonPrintable` | `"·"` | Shown for a byte that has no printable character. |
| `presetsLabel` | `"Examples"` | Label before a row of preset buttons. |
| `specError` | `"This widget's description is not valid, so it cannot be shown."` | Shown in place of a widget whose spec cannot be read. |
| `errNumber` | `"Not a number in a recognised form."` | Error for unreadable input. |
| `errRange` | `"Does not fit in {width} bits."` | Error for a value too large or small; {width} is replaced. |
| `errChars` | `"Only up to {count} characters with codes 0–255 fit."` | Error for character input; {count} is replaced. |
| `errShift` | `"The shift count must be from 0 to {width}."` | Error for a shift count; {width} is replaced. |
| `errExponent` | `"The exponent is too large to work with."` | Error for a typed decimal with an enormous exponent. |
| `bitLabel` | `"bit {index}: {value}"` | Accessible name of a bit button. |
| `bitsGroupLabel` | `"{width} bits, most significant first; arrow keys move, Space toggles"` | Accessible name of a bit strip. |
| `hexLabel` | `"Hex"` | Label of the hexadecimal field. |
| `binLabel` | `"Binary"` | Label of the binary field. |
| `unsignedLabel` | `"Unsigned"` | Label of the unsigned field and display mode. |
| `signedLabel` | `"Signed"` | Label of the two's-complement field and display mode. |
| `charLabel` | `"Characters"` | Label of the character field. |
| `hexShort` | `"Hex"` | Name of the hexadecimal display mode. |
| `fieldsCaption` | `"Fields"` | Caption of the field table. |
| `fieldHead` | `"Field"` | Field table heading. |
| `rangeHead` | `"Bits"` | Field table heading. |
| `valueHead` | `"Value"` | Heading of value columns. |
| `meaningHead` | `"Meaning"` | Field table heading. |
| `statusBits` | `"Hex {hex}, unsigned {unsigned}, signed {signed}."` | Announced after a value changes. |
| `formatLabel` | `"Format"` | Label of the float format chooser. |
| `formatOption` | `"{name} ({e} exponent, {f} fraction bits)"` | Text of a float format choice. |
| `customName` | `"custom"` | Name of a format given by widths. |
| `decimalLabel` | `"Decimal value"` | Label of the decimal input. |
| `signField` | `"sign"` | Name of the sign field. |
| `exponentField` | `"exponent"` | Name of the exponent field. |
| `fractionField` | `"fraction"` | Name of the fraction field. |
| `classLabel` | `"Class"` | Readout label. |
| `classZero` | `"zero"` | Classification. |
| `classSubnormal` | `"subnormal"` | Classification. |
| `classNormal` | `"normal"` | Classification. |
| `classInf` | `"infinity"` | Classification. |
| `classQuiet` | `"NaN (quiet)"` | Classification of a NaN whose top fraction bit is 1. |
| `classSignalling` | `"NaN (signalling)"` | Classification of a NaN whose top fraction bit is 0. |
| `exponentLabel` | `"Exponent"` | Readout label. |
| `exponentText` | `"field {field}, meaning 2{power}"` | Exponent readout for finite values; {power} is written as a superscript. |
| `exponentSpecial` | `"field {field} (reserved for infinity and NaN)"` | Exponent readout for infinity and NaN. |
| `significandLabel` | `"Significand"` | Readout label. |
| `exactLabel` | `"Exact value"` | Readout label. |
| `spacingLabel` | `"Gap to next"` | Readout label: distance to the next value of larger magnitude. |
| `typedLabel` | `"You typed"` | Readout label. |
| `errorLabel` | `"Rounding error"` | Readout label: stored value minus typed value. |
| `errorNone` | `"none: stored exactly"` | Rounding error when there is none. |
| `errorText` | `"{error} (relative {relative})"` | Rounding error text. |
| `errorOverflow` | `"out of range: rounded to infinity"` | Rounding error when the typed value overflows. |
| `prevValue` | `"Previous value"` | Button: the next representable value downwards. |
| `nextValue` | `"Next value"` | Button: the next representable value upwards. |
| `statusFloat` | `"{class}: {value}"` | Announced after a float changes. |
| `longExact` | `"All digits of the exact value"` | Accessible name of the scrolling box of digits. |
| `opLabel` | `"Operation"` | Label of the operation chooser. |
| `widthLabel` | `"Width"` | Label of the width chooser. |
| `widthOption` | `"{width} bits"` | Text of a width choice. |
| `aLabel` | `"A"` | Name of the first operand. |
| `bLabel` | `"B"` | Name of the second operand. |
| `countLabel` | `"Shift by"` | Label of the shift count. |
| `resultLabel` | `"Result"` | Name of the result row. |
| `carryRow` | `"carry in"` | Name of the carry row of an addition. |
| `borrowRow` | `"borrow in"` | Name of the borrow row of a subtraction. |
| `columnHead` | `"bit"` | Name of the bit number row. |
| `sumCaption` | `"Column by column, most significant bit on the left"` | Caption of the column table. |
| `opNames` | `{"and": "A AND B", "or": "A OR B", "xor": "A XOR B", "not": "NOT A", "shl": "A shifted left", "shr": "A shifted right (logical)", "sar": "A shifted right (arithmetic)", "add": "A + B", "sub": "A − B"}` | Names of the operations. |
| `carryFlag` | `"carry"` | Name of the carry flag. |
| `overflowFlag` | `"overflow"` | Name of the signed overflow flag. |
| `zeroFlag` | `"zero"` | Name of the zero flag. |
| `negativeFlag` | `"negative"` | Name of the negative flag. |
| `flagsLabel` | `"Flags"` | Label before the flags. |
| `flagText` | `"{name} = {value}"` | One flag. |
| `statusArith` | `"Result {hex}, unsigned {unsigned}, signed {signed}. {flags}"` | Announced after a result changes. |
| `stepColumns` | `"Work column by column"` | Button that starts revealing the result one column at a time. |
| `nextColumn` | `"Next column"` | Button. |
| `allColumns` | `"Show all"` | Button. |
| `columnAdd` | `"Bit {bit}: {a} + {b} + carry {carry} = {total}, so write {result} and carry {next}."` | Explanation of an addition column. |
| `columnSub` | `"Bit {bit}: {a} − {b} − borrow {carry}, so write {result} and borrow {next}."` | Explanation of a subtraction column. |
| `columnLogic` | `"Bit {bit}: {a} {op} {b} gives {result}."` | Explanation of an AND, OR or XOR column. |
| `columnNot` | `"Bit {bit}: {a} flips to {result}."` | Explanation of a NOT column. |
| `columnShift` | `"Bit {bit} of the result comes from bit {source} of A: {result}."` | Explanation of a shifted column. |
| `columnFill` | `"Bit {bit} of the result is filled with {result}."` | Explanation of a column filled in by a shift. |
| `opWords` | `{"and": "AND", "or": "OR", "xor": "XOR"}` | Words used inside column explanations. |
| `addressHead` | `"Address"` | Memory table heading. |
| `bytesHead` | `"Bytes"` | Memory table heading. |
| `textHead` | `"Text"` | Memory table heading. |
| `memoryLabel` | `"Memory bytes; arrow keys move, Enter or Space chooses where to start reading"` | Accessible name of the byte grid. |
| `byteLabel` | `"address {address}: {hex}{notes}"` | Accessible name of a byte. |
| `byteSelected` | `", selected"` | Added to a selected byte's name. |
| `highlightText` | `"{index}. {label} ({from} to {to})"` | Legend entry of a highlighted range. |
| `typeLabel` | `"Read as"` | Label of the type chooser. |
| `orderLabel` | `"Byte order"` | Label of the byte order chooser. |
| `littleLabel` | `"little-endian"` | Byte order choice. |
| `bigLabel` | `"big-endian"` | Byte order choice. |
| `typeNames` | `{"uint8": "uint8", "int8": "int8", "uint16": "uint16", "int16": "int16", "uint32": "uint32", "int32": "int32", "uint64": "uint64", "int64": "int64", "float16": "binary16", "bfloat16": "bfloat16", "float32": "binary32", "float64": "binary64"}` | Names of the types bytes can be read as. |
| `readingText` | `"Bytes from {address}, most significant first: {bytes}"` | Which bytes are being read, in significance order. |
| `readingResult` | `"{type} = {value} (bits {hex})"` | The value read. |
| `readingShort` | `"Not enough bytes after {address} for {type}."` | Shown when the chosen type runs past the end. |
| `registerHead` | `"Register"` | Register table heading. |
| `registersCaption` | `"Registers"` | Register table caption. |
| `memoryCaption` | `"Memory"` | Caption of a stepper's memory table. |
| `flagsCaption` | `"Flags"` | Caption of a stepper's flag table. |
| `listingLabel` | `"Code listing"` | Accessible name of the listing. |
| `displayLabel` | `"Show values as"` | Label of the value display chooser. |
| `backLabel` | `"Back"` | Stepper button. |
| `nextLabel` | `"Next step"` | Stepper button. |
| `resetLabel` | `"Start again"` | Stepper button. |
| `stepText` | `"Step {n} of {total}"` | Stepper position. |
| `startNote` | `"Starting state. Nothing has run yet."` | Note shown before the first step. |
| `changedMark` | `"changed"` | Word marking a value the step changed. |
| `wasText` | `"was {value}"` | Previous value of something that changed. |
| `unsetText` | `"not set"` | Previous value of a memory cell that had none. |
| `nothingChanged` | `"Nothing changed."` | Announced for a step that changes no values. |
| `changeText` | `"{name} is now {value}"` | One announced change. |
| `flagHead` | `"Flag"` | Heading of the flag name column. |
| `printSteps` | `"All steps"` | Heading of the step list added to printed pages. |

## JavaScript API
`Study.bits` (values are `BigInt` bit patterns):

- `parse(input, width)`, `hex(v, width)`, `bin(v, width)`, `signed(v, width)`, `field(v, from, to)`
- `format(nameOrWidths)` → `{name, e, f, width, bias}`
- `encode(decimalText, format)` → `{bits, typed, overflow}`; `decode(bits, format)` → `{sign, expField, fraction, cls, power, significand, value, spacing}`
- `exact(d)` (exact decimal text of a `value`), `sci(num, den, digits)`, `error(stored, typed)` → `{diff, relative}`
- `arith(op, a, b, width, {carryOnSubtract})` → `{result, flags, carries}`
- `parseBytes(data)`, `readBytes(bytes, start, type, order)` → `{bits, width, used, value}` or `null`
- `simulate(registerSpec)` → one state per step, `[{regs, mem, flags, changed}]`
- `mount(element, spec?)` → `{apply(values), redraw()}`; builds a view (from its JSON script if no spec)

A widget also accepts `Study.send(element, values)`: the values are applied like a preset
(`br-regs` takes `{"step": n}`). Malformed input to the pure functions throws an `Error` whose `key`
names the option that words the message.
