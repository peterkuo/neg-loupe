// Custom darkroom film loupe icon: graphite base, 35mm sprocket frame, amber optical ring.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([number(data.length), input, number(crc32(input))]);
}

function mix(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * k),
    Math.round(c1[1] + (c2[1] - c1[1]) * k),
    Math.round(c1[2] + (c2[2] - c1[2]) * k)
  ];
}

function drawIcon(n) {
  const bg = [20, 21, 20];         // #141514 graphite
  const frame = [34, 37, 34];      // matte film rail
  const amber = [212, 148, 76];    // #d4944c darkroom amber
  const warmNeg = [184, 108, 56];  // muted orange mask
  const posSky = [88, 138, 182];   // inverted positive half
  const posWarm = [226, 204, 168]; // horizon glow
  const light = [236, 235, 228];   // warm white paper ink

  const data = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    const rowOff = y * (n * 3 + 1);
    data[rowOff] = 0;
    const ny = (y + 0.5) / n;
    for (let x = 0; x < n; x++) {
      const nx = (x + 0.5) / n;
      let col = bg;

      // Rounded 35mm film strip horizontally across center.
      if (ny > 0.21 && ny < 0.79 && nx > 0.09 && nx < 0.91) {
        col = frame;
        // Sprocket holes top and bottom.
        const inTop = ny > 0.25 && ny < 0.31;
        const inBot = ny > 0.69 && ny < 0.75;
        if (inTop || inBot) {
          const slot = (nx - 0.12) / 0.128;
          const local = slot - Math.floor(slot);
          if (slot >= 0 && slot < 6 && local > 0.22 && local < 0.78) {
            col = bg;
          }
        }
        // Negative window (orange mask tint left half) vs positive window (inverted right half).
        if (ny > 0.35 && ny < 0.65 && nx > 0.16 && nx < 0.84) {
          col = nx < 0.5 ? warmNeg : (ny < 0.53 ? posSky : posWarm);
        }
      }

      // Central optical loupe lens ring.
      const dx = nx - 0.5;
      const dy = ny - 0.5;
      const dist = Math.hypot(dx, dy);

      // Inside lens: crisp positive view with subtle vignette.
      if (dist < 0.245) {
        const edge = Math.max(0, (dist - 0.21) / 0.035);
        const split = (nx - 0.5) + (ny - 0.5) * 0.1;
        const lensBase = split < 0
          ? mix(warmNeg, [154, 86, 44], Math.abs(dy) * 2.2)
          : mix(ny < 0.52 ? posSky : posWarm, light, 0.22);
        col = mix(lensBase, [30, 32, 30], edge * 0.45);
        // Subtle vertical split hairline showing Neg -> Pos transformation.
        if (Math.abs(split) < 0.008) col = light;
      }

      // Metallic amber bezel ring.
      const ring = Math.abs(dist - 0.265);
      if (ring < 0.032) {
        const aa = Math.max(0, Math.min(1, (0.032 - ring) / 0.008));
        col = mix(col, amber, aa);
      }

      // Fine cross ticks at 12, 3, 6, 9 o'clock.
      const onVert = Math.abs(dx) < 0.009 && dist > 0.305 && dist < 0.365;
      const onHorz = Math.abs(dy) < 0.009 && dist > 0.305 && dist < 0.365;
      if (onVert || onHorz) {
        col = light;
      }

      const off = rowOff + 1 + x * 3;
      data[off] = col[0];
      data[off + 1] = col[1];
      data[off + 2] = col[2];
    }
  }

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(n), number(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync('icons/app-' + n + '.png', drawIcon(n));
}
console.log('Generated neg-loupe icons: 180, 192, 512');
