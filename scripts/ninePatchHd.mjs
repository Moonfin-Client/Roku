// Roku draws a 9-patch's corners at the art's own pixel size, even on a 720p UI that scales the rest
// of the 1080p layout down by a third. The 720p copy shrinks each fixed and stretch run on its own,
// so the stretch lines stay on the pixels the art meant.
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SCALE = 2 / 3;
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function predict(filter, bytes, at, stride, channels, firstRow) {
    const left = at % stride >= channels ? bytes[at - channels] : 0;
    const up = firstRow ? 0 : bytes[at - stride];
    const corner = firstRow || at % stride < channels ? 0 : bytes[at - stride - channels];
    if (filter === 1) return left;
    if (filter === 2) return up;
    if (filter === 3) return (left + up) >> 1;
    if (filter !== 4) return 0;
    const p = left + up - corner;
    const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
    return a <= b && a <= c ? left : b <= c ? up : corner;
}

export function readPng(buffer) {
    let width, height, type, palette, transparency;
    const data = [];
    for (let pos = 8; pos < buffer.length;) {
        const length = buffer.readUInt32BE(pos);
        const kind = buffer.toString('latin1', pos + 4, pos + 8);
        const body = buffer.subarray(pos + 8, pos + 8 + length);
        if (kind === 'IHDR') {
            width = body.readUInt32BE(0);
            height = body.readUInt32BE(4);
            type = body[9];
            if (body[8] !== 8 || body[12] !== 0 || ![0, 2, 3, 4, 6].includes(type)) throw new Error('only 8-bit, non-interlaced PNGs are handled');
        } else if (kind === 'PLTE') palette = body;
        else if (kind === 'tRNS') transparency = body;
        else if (kind === 'IDAT') data.push(body);
        pos += 12 + length;
    }
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    const raw = inflateSync(Buffer.concat(data));
    const stride = width * channels;
    const bytes = Buffer.alloc(height * stride);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        for (let i = 0; i < stride; i++) {
            const at = y * stride + i;
            bytes[at] = (raw[y * (stride + 1) + 1 + i] + predict(filter, bytes, at, stride, channels, y === 0)) & 0xff;
        }
    }
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        const px = bytes.subarray(i * channels, (i + 1) * channels);
        if (type === 0) rgba.set([px[0], px[0], px[0], 255], i * 4);
        else if (type === 2) rgba.set([px[0], px[1], px[2], 255], i * 4);
        else if (type === 3) rgba.set([...palette.subarray(px[0] * 3, px[0] * 3 + 3), transparency?.[px[0]] ?? 255], i * 4);
        else if (type === 4) rgba.set([px[0], px[0], px[0], px[1]], i * 4);
        else rgba.set(px, i * 4);
    }
    return { width, height, rgba };
}

function writePng(width, height, rgba) {
    let grey = true;
    for (let i = 0; i < rgba.length && grey; i += 4) grey = rgba[i] === rgba[i + 1] && rgba[i] === rgba[i + 2];
    const channels = grey ? 2 : 4;
    const stride = width * channels;
    const bytes = Buffer.alloc(height * stride);
    for (let i = 0, out = 0; i < rgba.length; i += 4) {
        for (const c of grey ? [0, 3] : [0, 1, 2, 3]) bytes[out++] = rgba[i + c];
    }
    // The art is tiny, so each filter gets a try on the whole image and the smallest one ships
    let smallest;
    for (let filter = 0; filter < 5; filter++) {
        const raw = Buffer.alloc(height * (stride + 1));
        for (let y = 0; y < height; y++) {
            raw[y * (stride + 1)] = filter;
            for (let i = 0; i < stride; i++) {
                const at = y * stride + i;
                raw[y * (stride + 1) + 1 + i] = (bytes[at] - predict(filter, bytes, at, stride, channels, y === 0)) & 0xff;
            }
        }
        const packed = deflateSync(raw, { level: 9 });
        if (!smallest || packed.length < smallest.length) smallest = packed;
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, grey ? 4 : 6, 0, 0, 0], 8);
    return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', smallest), chunk('IEND', Buffer.alloc(0))]);
}

function chunk(kind, body) {
    const typed = Buffer.concat([Buffer.from(kind, 'latin1'), body]);
    const framed = Buffer.alloc(typed.length + 8);
    framed.writeUInt32BE(body.length, 0);
    typed.copy(framed, 4);
    framed.writeUInt32BE(crc32(typed), typed.length + 4);
    return framed;
}

// The source span each new pixel covers along one axis, and whether it sits in a stretch run
function axisMap(stretch) {
    const spans = [];
    for (let start = 0; start < stretch.length;) {
        let end = start;
        while (end < stretch.length && stretch[end] === stretch[start]) end++;
        const length = end - start;
        const count = stretch[start] ? Math.max(1, Math.round(length * SCALE)) : Math.round(length * SCALE);
        for (let i = 0; i < count; i++) spans.push({ from: start + (i * length) / count, to: start + ((i + 1) * length) / count, stretch: stretch[start] });
        start = end;
    }
    return spans;
}

function average(read, from, to) {
    const sum = [0, 0, 0, 0];
    for (let i = Math.floor(from); i < Math.ceil(to); i++) {
        const weight = Math.min(to, i + 1) - Math.max(from, i);
        read(i).forEach((value, k) => {
            sum[k] += value * weight;
        });
    }
    return sum.map((value) => value / (to - from));
}

const isMarker = (rgba, i) => rgba[i + 3] > 127 && rgba[i] < 64 && rgba[i + 1] < 64 && rgba[i + 2] < 64;

export function ninePatchHd(buffer) {
    const { width, height, rgba } = readPng(buffer);
    const at = (x, y) => (y * width + x) * 4;
    const columns = axisMap(Array.from({ length: width - 2 }, (_, x) => isMarker(rgba, at(x + 1, 0))));
    const rows = axisMap(Array.from({ length: height - 2 }, (_, y) => isMarker(rgba, at(0, y + 1))));

    // Averaged with premultiplied alpha, so clear pixels don't bleed their color into the edge
    const premultiplied = (x, y) => {
        const i = at(x + 1, y + 1);
        const alpha = rgba[i + 3] / 255;
        return [rgba[i] * alpha, rgba[i + 1] * alpha, rgba[i + 2] * alpha, alpha];
    };
    const narrowed = columns.map((span) => Array.from({ length: height - 2 }, (_, y) => average((x) => premultiplied(x, y), span.from, span.to)));

    const outWidth = columns.length + 2;
    const outHeight = rows.length + 2;
    const out = new Uint8Array(outWidth * outHeight * 4);
    rows.forEach((span, y) => {
        narrowed.forEach((column, x) => {
            const [r, g, b, a] = average((i) => column[i], span.from, span.to);
            out.set(a > 0 ? [r / a, g / a, b / a, a * 255].map(Math.round) : [0, 0, 0, 0], ((y + 1) * outWidth + x + 1) * 4);
        });
    });

    // Padding lines on the right and bottom follow the source pixel each span centers on
    const mark = (x, y) => out.set([0, 0, 0, 255], (y * outWidth + x) * 4);
    columns.forEach((span, x) => {
        if (span.stretch) mark(x + 1, 0);
        if (isMarker(rgba, at(Math.floor((span.from + span.to) / 2) + 1, height - 1))) mark(x + 1, outHeight - 1);
    });
    rows.forEach((span, y) => {
        if (span.stretch) mark(0, y + 1);
        if (isMarker(rgba, at(width - 1, Math.floor((span.from + span.to) / 2) + 1))) mark(outWidth - 1, y + 1);
    });
    return writePng(outWidth, outHeight, out);
}
