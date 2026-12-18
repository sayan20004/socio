export interface TextCardPreset {
  id: string;
  label: string;
  cssBackground: string;
  gradientStart: string;
  gradientEnd: string;
  textColor: string;
}

export const TEXT_CARD_MAX_CHARS = 280;

export const TEXT_CARD_PRESETS: TextCardPreset[] = [
  {
    id: 'purple',
    label: 'Magenta Purple',
    cssBackground: 'linear-gradient(135deg, #c026d3 0%, #7c3aed 100%)',
    gradientStart: '#c026d3',
    gradientEnd: '#7c3aed',
    textColor: '#ffffff',
  },
  {
    id: 'crimson',
    label: 'Crimson Red',
    cssBackground: 'linear-gradient(135deg, #f43f5e 0%, #be123c 100%)',
    gradientStart: '#f43f5e',
    gradientEnd: '#be123c',
    textColor: '#ffffff',
  },
  {
    id: 'midnight',
    label: 'Midnight Black',
    cssBackground: 'linear-gradient(135deg, #1f2937 0%, #020617 100%)',
    gradientStart: '#1f2937',
    gradientEnd: '#020617',
    textColor: '#ffffff',
  },
  {
    id: 'neon_indigo',
    label: 'Blue Violet',
    cssBackground: 'linear-gradient(135deg, #2563eb 0%, #9333ea 100%)',
    gradientStart: '#2563eb',
    gradientEnd: '#9333ea',
    textColor: '#ffffff',
  },
  {
    id: 'lavender',
    label: 'Lavender Glow',
    cssBackground: 'linear-gradient(135deg, #a855f7 0%, #6366f1 100%)',
    gradientStart: '#a855f7',
    gradientEnd: '#6366f1',
    textColor: '#ffffff',
  },
  {
    id: 'sunset',
    label: 'Sunset Gold',
    cssBackground: 'linear-gradient(135deg, #f97316 0%, #ec4899 100%)',
    gradientStart: '#f97316',
    gradientEnd: '#ec4899',
    textColor: '#ffffff',
  },
  {
    id: 'slate',
    label: 'Graphite Slate',
    cssBackground: 'linear-gradient(135deg, #64748b 0%, #1e293b 100%)',
    gradientStart: '#64748b',
    gradientEnd: '#1e293b',
    textColor: '#ffffff',
  },
  {
    id: 'berry',
    label: 'Rose Coral',
    cssBackground: 'linear-gradient(135deg, #fb7185 0%, #db2777 100%)',
    gradientStart: '#fb7185',
    gradientEnd: '#db2777',
    textColor: '#ffffff',
  },
  {
    id: 'ocean',
    label: 'Ocean Aqua',
    cssBackground: 'linear-gradient(135deg, #06b6d4 0%, #4f46e5 100%)',
    gradientStart: '#06b6d4',
    gradientEnd: '#4f46e5',
    textColor: '#ffffff',
  },
  {
    id: 'emerald',
    label: 'Emerald Teal',
    cssBackground: 'linear-gradient(135deg, #10b981 0%, #0f766e 100%)',
    gradientStart: '#10b981',
    gradientEnd: '#0f766e',
    textColor: '#ffffff',
  },
];

export function getTextCardPreset(id: string | null | undefined): TextCardPreset | null {
  if (!id || id === 'none') return null;
  return TEXT_CARD_PRESETS.find((p) => p.id === id) ?? null;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = words[0]!;
    for (let i = 1; i < words.length; i += 1) {
      const next = `${current} ${words[i]!}`;
      if (ctx.measureText(next).width <= maxWidth) {
        current = next;
      } else {
        lines.push(current);
        current = words[i]!;
      }
    }
    // Break any single very long token if wider than maxWidth
    if (ctx.measureText(current).width > maxWidth) {
      let chunk = '';
      for (const ch of Array.from(current)) {
        const candidate = `${chunk}${ch}`;
        if (chunk && ctx.measureText(candidate).width > maxWidth) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk = candidate;
        }
      }
      if (chunk) lines.push(chunk);
    } else {
      lines.push(current);
    }
  }
  return lines;
}

export async function renderTextCardPng(
  rawText: string,
  preset: TextCardPreset
): Promise<Blob> {
  const width = 1200;
  const height = 900;
  const paddingX = 96;
  const paddingY = 88;
  const maxWidth = width - paddingX * 2;
  const maxHeight = height - paddingY * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas to render text card.');

  // Diagonal gradient background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, preset.gradientStart);
  grad.addColorStop(1, preset.gradientEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle top sheen matching Facebook's rich card finish
  const sheen = ctx.createRadialGradient(width * 0.2, height * 0.15, 20, width * 0.2, height * 0.15, width * 0.85);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, height);

  const text = rawText.trim();
  const fontFamily = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  // Auto-size font so short posts look bold & big and longer posts fit cleanly
  let fontSize = 72;
  let lineHeight = fontSize * 1.24;
  let lines: string[] = [];

  for (const size of [76, 68, 60, 52, 46, 40, 36, 32, 28]) {
    fontSize = size;
    lineHeight = size * 1.26;
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    lines = wrapLines(ctx, text, maxWidth);
    if (lines.length * lineHeight <= maxHeight) break;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = preset.textColor;
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 2;

  const totalHeight = lines.length * lineHeight;
  let y = height / 2 - totalHeight / 2 + lineHeight / 2;
  for (const line of lines) {
    ctx.fillText(line, width / 2, y);
    y += lineHeight;
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Failed to generate PNG image for text card.'));
        else resolve(blob);
      },
      'image/png',
      0.95
    );
  });
}
