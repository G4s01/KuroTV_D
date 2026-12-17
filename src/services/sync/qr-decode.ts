import jsQR from 'jsqr';

/**
 * Decodes a QR code string locally from an uploaded or dropped desktop image File
 * using HTML5 Canvas + jsQR (no camera or external network calls required).
 */
export async function decodeQrFromImageFile(file: File): Promise<string> {
  if (!file) {
    throw new Error('File immagine QR non valido');
  }

  if (typeof document === 'undefined') {
    throw new Error('Decodifica immagine QR non supportata in questo ambiente');
  }

  const imageUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : '';

  if (!imageUrl) {
    throw new Error('Impossibile leggere il file immagine selezionato');
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Impossibile decodificare immagine QR'));
      el.src = imageUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Dimensioni immagine QR non valide');
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D non disponibile per lettura QR');
    }

    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    return decodeQrFromImageData(imageData.data, imageData.width, imageData.height);
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export function decodeQrFromImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number
): string {
  const result = jsQR(data, width, height, {
    inversionAttempts: 'attemptBoth',
  });
  if (!result || !result.data) {
    throw new Error('Nessun codice QR valido rilevato nell’immagine');
  }
  return result.data.trim();
}
