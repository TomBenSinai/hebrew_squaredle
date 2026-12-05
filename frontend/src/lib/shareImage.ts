import { candleName, hanukkiahSvgFor, NIGHTS } from "./hanukkahArt";
import type { Layout } from "./layout";

/** What the picture shows. No words, so no spoilers: only the board and the counts. */
export interface ShareCard {
  layout: Layout;
  /** ריבועון, or ריבועוני for the small board */
  game: string;
  /** the board's number; null for ריבועוני, which has none */
  number: number | null;
  /** the line under the name, e.g. "יום שני 12.10" */
  when: string;
  main: number;
  mainTotal: number;
  bonus: number;
  /** shown at the foot, e.g. "ribuon.com" */
  host: string;
  /** a Hanukkah board: its day (1-8), and how many of the eight boards the player solved */
  hanukkah?: { day: number; solved: number } | null;
}

// a story (9:16), drawn inside its middle 4:5 (y 285 to 1635), so a feed post,
// which crops to that, loses nothing
const W = 1080, H = 1920;
const PLAIN = { ink: "#111111", paper: "#FFFFFF", gold: "#F0B94D", edge: "#9A6A10", muted: "#9A9A96", shade: "#5A5A57" };
// Hanukkah: a midnight-blue night, cream letters, candle gold
const NIGHT = { ink: "#0A1230", paper: "#F5EEDA", gold: "#F3BE52", edge: "#9A6A10", muted: "#97A1C2", shade: "#1C2A5C" };
let INK = PLAIN.ink, PAPER = PLAIN.paper, GOLD = PLAIN.gold, EDGE = PLAIN.edge, MUTED = PLAIN.muted, SHADE = PLAIN.shade;
const DISPLAY = `"Rubik", "Segoe UI", "Arial Hebrew", Arial, sans-serif`;

/** Draw the result as a PNG, in the game's own colors and letters. */
export async function shareImage(card: ShareCard): Promise<Blob> {
  await loadFonts();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const done = card.main >= card.mainTotal;
  const hk = card.hanukkah;
  ({ ink: INK, paper: PAPER, gold: GOLD, edge: EDGE, muted: MUTED, shade: SHADE } = hk ? NIGHT : PLAIN);

  // ink, with a soft gold glow behind the board
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 830, 40, W / 2, 830, 720);
  glow.addColorStop(0, "rgba(240, 185, 77, .20)");
  glow.addColorStop(1, "rgba(240, 185, 77, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // the name, and which board; on Hanukkah the day's hanukkiah above them, so all moves down
  if (hk) await drawImage(ctx, hanukkiahSvgFor(hk.day), { x: W / 2 - 130, y: 288, w: 260, h: 212 });
  ctx.fillStyle = PAPER;
  ctx.font = `800 ${hk ? 112 : 128}px ${DISPLAY}`;
  ctx.fillText(card.game, W / 2, hk ? 562 : 372);
  ctx.fillStyle = MUTED;
  ctx.font = `600 44px ${DISPLAY}`;
  const which = card.number === null ? card.when : `לוח ${card.number} · ${card.when}`;
  ctx.fillText(hk ? `${candleName(hk.day)} · ${card.number === null ? card.when : `לוח ${card.number}`}` : which,
    W / 2, hk ? 648 : 470);

  drawBoard(ctx, card.layout, done, hk ? { x: W / 2, y: 905, w: 640, h: 420 } : { x: W / 2, y: 830, w: 720, h: 560 });

  // the count, big: a finished board says so instead
  if (done) {
    ctx.fillStyle = GOLD;
    ctx.font = `800 150px ${DISPLAY}`;
    ctx.fillText("סיימתי!", W / 2, 1230);
    ctx.fillStyle = PAPER;
    ctx.font = `600 52px ${DISPLAY}`;
    ctx.fillText(`כל ${card.mainTotal} המילים`, W / 2, 1330);
  } else {
    ctx.direction = "ltr";
    const big = `${card.main}`, small = ` / ${card.mainTotal}`;
    ctx.font = `800 190px ${DISPLAY}`;
    const bw = ctx.measureText(big).width;
    ctx.font = `700 90px ${DISPLAY}`;
    const sw = ctx.measureText(small).width;
    const left = (W - bw - sw) / 2;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = GOLD;
    ctx.font = `800 190px ${DISPLAY}`;
    ctx.fillText(big, left, 1300);
    ctx.fillStyle = MUTED;
    ctx.font = `700 90px ${DISPLAY}`;
    ctx.fillText(small, left + bw, 1300);
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = PAPER;
    ctx.font = `600 52px ${DISPLAY}`;
    ctx.fillText("מילים", W / 2, 1358);
  }
  if (card.bonus) {
    ctx.fillStyle = GOLD;
    ctx.font = `700 46px ${DISPLAY}`;
    // a left-to-right mark, or the plus lands after the number
    ctx.fillText(`‎+${card.bonus} בונוס`, W / 2, 1420);
  }

  // the dare, and where to take it up; all eight Hanukkah boards solved says so instead
  const all8 = !!hk && hk.solved >= NIGHTS;
  ctx.fillStyle = all8 ? GOLD : PAPER;
  ctx.font = `700 ${all8 ? 52 : 56}px ${DISPLAY}`;
  ctx.fillText(all8 ? `השלמתי את כל ${NIGHTS} לוחות החנוכה!`
    : hk && done ? "נס גדול היה פה!"
    : done ? "נראה אתכם מצליחים גם" : "נראה אתכם עוקפים אותי", W / 2, 1500);
  ctx.font = `700 46px ${DISPLAY}`;
  ctx.direction = "ltr";
  const hostW = ctx.measureText(card.host).width + 80;
  roundRect(ctx, (W - hostW) / 2, 1548, hostW, 80, 40);
  ctx.fillStyle = GOLD;
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillText(card.host, W / 2, 1590);

  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error("no image"))), "image/png"));
}

/** The board's own shape and letters, as tiles: gold once it's solved. */
function drawBoard(ctx: CanvasRenderingContext2D, layout: Layout, done: boolean,
  box: { x: number; y: number; w: number; h: number }) {
  const gap = 0.12;
  const cell = Math.min(box.w / (layout.cols + gap * (layout.cols - 1)),
    box.h / (layout.rows + gap * (layout.rows - 1)), 190);
  const step = cell * (1 + gap);
  const width = cell + step * (layout.cols - 1), height = cell + step * (layout.rows - 1);
  const x0 = box.x - width / 2, y0 = box.y - height / 2;
  ctx.font = `600 ${Math.round(cell * 0.5)}px ${DISPLAY}`;
  layout.cells.forEach(([r, c], i) => {
    // the board reads right to left, so its first column is on the right
    const x = x0 + (layout.cols - 1 - c) * step, y = y0 + r * step;
    const radius = cell * 0.12;
    roundRect(ctx, x, y + cell * 0.05, cell, cell, radius);
    ctx.fillStyle = done ? EDGE : SHADE;
    ctx.fill();
    roundRect(ctx, x, y, cell, cell, radius);
    ctx.fillStyle = done ? GOLD : PAPER;
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.fillText(layout.letters[i], x + cell / 2, y + cell / 2 + cell * 0.03);
  });
}

/** An SVG drawn onto the canvas (a data URL, so the canvas stays exportable). */
function drawImage(ctx: CanvasRenderingContext2D, svg: string, box: { x: number; y: number; w: number; h: number }) {
  return new Promise<void>(resolve => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, box.x, box.y, box.w, box.h); resolve(); };
    img.onerror = () => resolve();          // the picture goes out without it
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A canvas doesn't ask for web fonts: load Rubik's Hebrew first, or it draws in Arial. */
async function loadFonts() {
  if (!document.fonts) return;
  const sample = "ריבועון אבגדהוזחטיכלמנסעפצקרשת 0123456789";
  const wait = Promise.all(["600", "700", "800"].map(w => document.fonts.load(`${w} 40px Rubik`, sample)));
  await Promise.race([wait, new Promise(r => setTimeout(r, 2500))]).catch(() => {});
}
