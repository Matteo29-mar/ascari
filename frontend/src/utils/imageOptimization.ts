const DEFAULT_MAX_DIMENSION = 1920;
const DEFAULT_WEBP_QUALITY = 0.82;

function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error("Impossibile leggere l'immagine"));
    reader.readAsDataURL(blob);
  });
}

function fileToDataURL(file: File): Promise<string> {
  return blobToDataURL(file);
}

async function loadImage(file: File): Promise<{ image: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      image: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  }

  const objectUrl = URL.createObjectURL(file);
  const img = new Image();
  img.decoding = "async";
  img.src = objectUrl;
  await img.decode();

  return {
    image: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    cleanup: () => URL.revokeObjectURL(objectUrl),
  };
}

/**
 * Ridimensiona le foto molto grandi e le converte in WebP prima di inserirle
 * nel payload. In questo modo le immagini caricate dagli utenti pesano meno
 * sia in upload sia nelle successive visualizzazioni delle card.
 *
 * Se l'ottimizzazione fallisce, viene restituita l'immagine originale così da
 * non bloccare il flusso di caricamento.
 */
export async function optimizeImageFileToDataURL(
  file: File,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<string> {
  if (!file.type.startsWith("image/")) {
    return fileToDataURL(file);
  }

  // Non alteriamo GIF animate.
  if (file.type === "image/gif") {
    return fileToDataURL(file);
  }

  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const quality = options.quality ?? DEFAULT_WEBP_QUALITY;

  let loaded: Awaited<ReturnType<typeof loadImage>> | null = null;

  try {
    loaded = await loadImage(file);

    const scale = Math.min(1, maxDimension / Math.max(loaded.width, loaded.height));
    const width = Math.max(1, Math.round(loaded.width * scale));
    const height = Math.max(1, Math.round(loaded.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return fileToDataURL(file);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(loaded.image, 0, 0, width, height);

    const optimizedBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/webp", quality);
    });

    if (!optimizedBlob) return fileToDataURL(file);

    // Se una foto è già molto ottimizzata e non è stata ridimensionata,
    // evitiamo di sostituirla con una versione più pesante.
    if (scale === 1 && optimizedBlob.size >= file.size) {
      return fileToDataURL(file);
    }

    return blobToDataURL(optimizedBlob);
  } catch (error) {
    console.warn("Ottimizzazione immagine non riuscita, uso originale:", error);
    return fileToDataURL(file);
  } finally {
    loaded?.cleanup();
  }
}
