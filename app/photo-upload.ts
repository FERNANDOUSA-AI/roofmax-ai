"use client";

export interface PhotoTags {
  slot: string;
  itemKey?: string | null;
  itemLabel?: string | null;
  elevation?: string | null;
  severity?: string | null;
}

export interface PhotoMeta {
  id: string;
  propertyId: string;
  slot: string;
  itemKey: string | null;
  itemLabel: string | null;
  elevation: string | null;
  severity: string | null;
  byteSize: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export function pickPhotoFile(): Promise<File | null> {
  return new Promise((resolve) => {
    let done = false;
    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const finish = (file: File | null) => {
      if (done) return;
      done = true;
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      resolve(file);
    };

    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.style.display = "none";

    input.addEventListener("change", () => {
      const file = input.files && input.files.length > 0 ? input.files[0] : null;
      finish(file);
    });

    input.addEventListener("cancel", () => {
      finish(null);
    });

    const onFocus = () => {
      // Give the change event a chance to fire first.
      setTimeout(() => {
        if (settled) return;
        const hasFile = input.files && input.files.length > 0;
        if (!hasFile) {
          settled = true;
          window.removeEventListener("focus", onFocus);
          finish(null);
        }
      }, 400);
    };

    window.addEventListener("focus", onFocus);

    timeoutId = setTimeout(() => {
      if (done) return;
      window.removeEventListener("focus", onFocus);
      finish(null);
    }, 60_000);

    try {
      input.click();
    } catch {
      window.removeEventListener("focus", onFocus);
      finish(null);
    }
  });
}

export async function downscaleToJpeg(file: File): Promise<Blob> {
  let source: ImageBitmap | HTMLImageElement | null = null;
  let objectUrl: string | null = null;

  const cleanup = () => {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        /* ignore */
      }
      objectUrl = null;
    }
    if (source && typeof (source as ImageBitmap).close === "function") {
      try {
        (source as ImageBitmap).close();
      } catch {
        /* ignore */
      }
    }
    source = null;
  };

  try {
    const canUseBitmap =
      typeof createImageBitmap === "function" &&
      typeof window !== "undefined";

    if (canUseBitmap) {
      try {
        source = await createImageBitmap(file);
      } catch {
        source = null;
      }
    }

    if (!source) {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("Photo could not be read."));
        image.src = objectUrl as string;
      });
      source = img;
    }

    const width =
      (source as ImageBitmap).width || (source as HTMLImageElement).naturalWidth;
    const height =
      (source as ImageBitmap).height ||
      (source as HTMLImageElement).naturalHeight;

    if (!width || !height) {
      throw new Error("Photo could not be read.");
    }

    const draw = (maxSide: number, quality: number): Promise<Blob | null> => {
      return new Promise((resolve) => {
        const scale = Math.min(1, maxSide / Math.max(width, height));
        const w = Math.max(1, Math.round(width * scale));
        const h = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(source as CanvasImageSource, 0, 0, w, h);
        canvas.toBlob(
          (blob) => resolve(blob),
          "image/jpeg",
          quality
        );
      });
    };

    let blob = await draw(1600, 0.78);
    if (!blob) throw new Error("Photo could not be read.");

    if (blob.size > 1_400_000) {
      const smaller = await draw(1280, 0.68);
      if (smaller) blob = smaller;
    }

    if (blob.size > 1_400_000) {
      throw new Error("Photo is too large after resizing.");
    }

    return blob;
  } catch (err) {
    if (err instanceof Error && err.message === "Photo is too large after resizing.") {
      throw err;
    }
    if (err instanceof Error && err.message) {
      throw err;
    }
    throw new Error("Photo could not be read.");
  } finally {
    cleanup();
  }
}

export async function uploadPropertyPhoto(
  propertyId: string,
  blob: Blob,
  tags: PhotoTags
): Promise<PhotoMeta> {
  const formData = new FormData();
  formData.append("propertyId", propertyId);
  formData.append("slot", tags.slot);
  formData.append(
    "file",
    new File([blob], "photo.jpg", { type: "image/jpeg" })
  );

  if (tags.itemKey != null && tags.itemKey !== "") {
    formData.append("itemKey", tags.itemKey);
  }
  if (tags.itemLabel != null && tags.itemLabel !== "") {
    formData.append("itemLabel", tags.itemLabel);
  }
  if (tags.elevation != null && tags.elevation !== "") {
    formData.append("elevation", tags.elevation);
  }
  if (tags.severity != null && tags.severity !== "") {
    formData.append("severity", tags.severity);
  }

  const res = await fetch("/api/property-photos", {
    method: "POST",
    body: formData,
  });

  if (!res.ok) {
    let message = "Photo upload failed.";
    try {
      const data = (await res.json()) as any;
      if (data && typeof data.error === "string" && data.error) {
        message = data.error;
      }
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }

  const meta = (await res.json()) as PhotoMeta;

  try {
    window.dispatchEvent(
      new CustomEvent("roofmax:photos-changed", {
        detail: { propertyId },
      })
    );
  } catch {
    /* ignore */
  }

  return meta;
}

export async function fetchPropertyPhotos(
  propertyId: string
): Promise<PhotoMeta[]> {
  const res = await fetch(
    `/api/property-photos?propertyId=${encodeURIComponent(propertyId)}`
  );
  if (!res.ok) {
    let message = "Could not load photos.";
    try {
      const data = (await res.json()) as any;
      if (data && typeof data.error === "string" && data.error) {
        message = data.error;
      }
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  const data = (await res.json()) as any;
  return (data && data.photos) || [];
}

export async function deletePropertyPhoto(
  id: string,
  propertyId: string
): Promise<void> {
  const res = await fetch(
    `/api/property-photos?id=${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
  if (!res.ok) {
    let message = "Could not delete photo.";
    try {
      const data = (await res.json()) as any;
      if (data && typeof data.error === "string" && data.error) {
        message = data.error;
      }
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }

  try {
    window.dispatchEvent(
      new CustomEvent("roofmax:photos-changed", {
        detail: { propertyId },
      })
    );
  } catch {
    /* ignore */
  }
}
