// Gjør et opplastet bilde om til en liten logo (data-URL) som kan lagres på klubben.
// Bildet skaleres ned i nettleseren, så det ikke trengs egen fillagring.

const MAX_SIDE = 256;
const MAX_LENGTH = 180_000;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Klarte ikke å lese bildet. Bruk PNG, JPG, WebP eller SVG.')); };
    img.src = url;
  });
}

export async function logoFromFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Velg en bildefil (PNG, JPG, WebP eller SVG).');
  if (file.size > 10 * 1024 * 1024) throw new Error('Bildet er for stort (maks 10 MB).');
  const img = await loadImage(file);
  const w = img.naturalWidth || MAX_SIDE;
  const h = img.naturalHeight || MAX_SIDE;
  for (const side of [MAX_SIDE, 192, 128]) {
    const scale = Math.min(1, side / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Nettleseren kan ikke behandle bildet.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // PNG beholder gjennomsiktig bakgrunn; WebP er mindre hvis PNG blir for stor.
    for (const out of [canvas.toDataURL('image/png'), canvas.toDataURL('image/webp', 0.9)]) {
      if (out.length <= MAX_LENGTH) return out;
    }
  }
  throw new Error('Bildet ble for stort selv etter nedskalering. Prøv et enklere bilde.');
}
