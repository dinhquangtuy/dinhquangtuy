import fs from 'node:fs';
import sharp from 'sharp';

/**
 * Reads profile/avatar.jpg with sharp and converts it into a 40x40 grid of shade indices (0..6).
 * - Plain/bright background pixels map to 0 (empty squares).
 * - Shades flip between light and dark mode so real face photos remain clearly legible in both themes.
 */
export async function buildAvatarGrid(avatarPath, crop = { top: 0, left: 0, width: 1, height: 1 }, gridSize = 40) {
  if (!fs.existsSync(avatarPath)) {
    // Graceful geometric fallback if avatar.jpg is missing
    const grid = [];
    for (let r = 0; r < gridSize; r++) {
      const row = [];
      for (let c = 0; c < gridSize; c++) {
        const dx = (c - gridSize / 2) / (gridSize / 2);
        const dy = (r - gridSize / 2) / (gridSize / 2);
        const dist = Math.hypot(dx, dy);
        row.push(dist < 0.7 ? Math.max(1, Math.min(6, Math.round((1 - dist) * 6))) : 0);
      }
      grid.push(row);
    }
    return { light: grid, dark: grid, flatGraphic: true };
  }

  const image = sharp(avatarPath).rotate();
  const meta = await image.metadata();
  const imgW = meta.width || 400;
  const imgH = meta.height || 400;

  // Apply normalized crop window (useful for "tighter crop from hair to chin")
  const cLeft = Math.max(0, Math.min(imgW - 1, Math.round((crop?.left ?? 0) * imgW)));
  const cTop = Math.max(0, Math.min(imgH - 1, Math.round((crop?.top ?? 0) * imgH)));
  const cWidth = Math.max(1, Math.min(imgW - cLeft, Math.round((crop?.width ?? 1) * imgW)));
  const cHeight = Math.max(1, Math.min(imgH - cTop, Math.round((crop?.height ?? 1) * imgH)));

  const { data } = await image
    .extract({ left: cLeft, top: cTop, width: cWidth, height: cHeight })
    .flatten({ background: '#ffffff' })
    .resize(gridSize, gridSize, { fit: 'cover', position: 'attention' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const pixels = Array.from(data);

  // Estimate background luminance from border pixels (top/left/right edges)
  const borderVals = [];
  for (let i = 0; i < gridSize; i++) {
    borderVals.push(pixels[i]); // top row
    borderVals.push(pixels[i * gridSize]); // left col
    borderVals.push(pixels[i * gridSize + (gridSize - 1)]); // right col
  }
  borderVals.sort((a, b) => a - b);
  const bgMedian = borderVals[Math.floor(borderVals.length * 0.65)];
  const isLightBg = bgMedian >= 180;

  // Flood-fill plain background starting from outer border so interior facial highlights stay intact
  const isBg = new Uint8Array(gridSize * gridSize);
  const queue = [];
  const bgTolerance = 22;

  function tryEnqueue(idx) {
    if (isBg[idx]) return;
    const v = pixels[idx];
    if (isLightBg && v >= Math.max(185, bgMedian - bgTolerance)) {
      isBg[idx] = 1;
      queue.push(idx);
    }
  }

  for (let c = 0; c < gridSize; c++) {
    tryEnqueue(c);
    tryEnqueue((gridSize - 1) * gridSize + c);
  }
  for (let r = 0; r < gridSize; r++) {
    tryEnqueue(r * gridSize);
    tryEnqueue(r * gridSize + (gridSize - 1));
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const r = Math.floor(idx / gridSize);
    const c = idx % gridSize;
    if (r > 0) tryEnqueue((r - 1) * gridSize + c);
    if (r < gridSize - 1) tryEnqueue((r + 1) * gridSize + c);
    if (c > 0) tryEnqueue(r * gridSize + (c - 1));
    if (c < gridSize - 1) tryEnqueue(r * gridSize + (c + 1));
  }

  // Also clear isolated near-white background islands if border was bright (e.g. identicon holes)
  if (isLightBg) {
    for (let i = 0; i < pixels.length; i++) {
      if (pixels[i] >= Math.min(246, bgMedian - 4) && bgMedian >= 225) {
        isBg[i] = 1;
      }
    }
  }

  const fgVals = [];
  for (let i = 0; i < pixels.length; i++) {
    if (!isBg[i]) fgVals.push(pixels[i]);
  }

  if (fgVals.length === 0) {
    const empty = Array.from({ length: gridSize }, () => Array(gridSize).fill(0));
    return { light: empty, dark: empty, flatGraphic: true };
  }

  fgVals.sort((a, b) => a - b);
  const p05 = fgVals[Math.floor(fgVals.length * 0.05)];
  const p95 = fgVals[Math.floor(fgVals.length * 0.95)];
  const mean = fgVals.reduce((a, b) => a + b, 0) / fgVals.length;
  const variance = fgVals.reduce((a, b) => a + (b - mean) ** 2, 0) / fgVals.length;
  const stdDev = Math.sqrt(variance);
  const flatGraphic = stdDev < 14 || p95 - p05 < 24;

  const lightGrid = Array.from({ length: gridSize }, () => Array(gridSize).fill(0));
  const darkGrid = Array.from({ length: gridSize }, () => Array(gridSize).fill(0));

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      const idx = r * gridSize + c;
      if (isBg[idx]) {
        lightGrid[r][c] = 0;
        darkGrid[r][c] = 0;
        continue;
      }

      if (flatGraphic) {
        // Crisp graphic / identicon avatar: shade subtly by distance to center for depth
        const edgeDist = Math.min(r, c, gridSize - 1 - r, gridSize - 1 - c);
        const shade = edgeDist <= 4 ? 5 : 6;
        lightGrid[r][c] = shade;
        darkGrid[r][c] = shade;
        continue;
      }

      // Normalize brightness 0 (darkest) .. 1 (brightest)
      const norm = Math.max(0, Math.min(1, (pixels[idx] - p05) / Math.max(1, p95 - p05)));
      // Light mode: darker pixels (hair, eyes, shadows) -> higher/darker red shade (6), lighter skin -> softer shade (1..3)
      const lightLevel = Math.max(1, Math.min(6, Math.round((1 - norm) * 5) + 1));
      // Dark mode: flip shades so lit facial features glow bright (6) and shadows recede into deep crimson (1..2)
      const darkLevel = Math.max(1, Math.min(6, Math.round(norm * 5) + 1));

      lightGrid[r][c] = lightLevel;
      darkGrid[r][c] = darkLevel;
    }
  }

  return { light: lightGrid, dark: darkGrid, flatGraphic };
}
