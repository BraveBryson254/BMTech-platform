import sharp from "sharp";

export const pdfFile = (name = "doc.pdf") => new File([Buffer.from("%PDF-1.4\n% test document\n%%EOF")], name, { type: "application/pdf" });

export async function pngFile(w = 600, h = 600, name = "photo.png") {
  const buf = await sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 120, b: 60 } } }).png().toBuffer();
  return new File([new Uint8Array(buf)], name, { type: "image/png" });
}

export function form(fields: Record<string, string | File | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) v.forEach((x) => fd.append(k, x));
    else fd.append(k, v);
  }
  return fd;
}
