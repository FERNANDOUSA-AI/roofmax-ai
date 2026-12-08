"use client";

import { useCallback, useEffect, useState } from "react";
import { PHOTO_SLOTS, photoDisplayLabel } from "./property-shared";
import {
  deletePropertyPhoto,
  downscaleToJpeg,
  fetchPropertyPhotos,
  pickPhotoFile,
  uploadPropertyPhoto,
  type PhotoMeta,
} from "./photo-upload";
import "./property-photos.css";

export default function PropertyPhotos({ propertyId }: { propertyId: string }) {
  const [photos, setPhotos] = useState<PhotoMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busySlot, setBusySlot] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await fetchPropertyPhotos(propertyId);
      setPhotos(data);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load photos.");
    }
  }, [propertyId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const data = await fetchPropertyPhotos(propertyId);
        if (!cancelled) {
          setPhotos(data);
          setError("");
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Could not load photos.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail && detail.propertyId === propertyId) {
        void load();
      }
    };
    window.addEventListener("roofmax:photos-changed", handler);
    return () => {
      window.removeEventListener("roofmax:photos-changed", handler);
    };
  }, [propertyId, load]);

  const addPhoto = async (slotKey: string) => {
    setBusySlot(slotKey);
    try {
      const file = await pickPhotoFile();
      if (!file) return;
      const blob = await downscaleToJpeg(file);
      await uploadPropertyPhoto(propertyId, blob, { slot: slotKey });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Photo upload failed.");
    } finally {
      setBusySlot("");
    }
  };

  const removePhoto = async (photo: PhotoMeta) => {
    if (!window.confirm("Remove this photo?")) return;
    try {
      await deletePropertyPhoto(photo.id, propertyId);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete photo.");
    }
  };

  const grouped = PHOTO_SLOTS.map((slot) => ({
    slot,
    items: photos.filter((p) => p.slot === slot.key),
  }));

  return (
    <div className="pp-panel">
      <div className="pp-head">
        <h4 className="pp-title">LABELED PHOTOS</h4>
        <span className="pp-count">{`${photos.length} / 40`}</span>
      </div>

      {error ? <p className="pp-error">{error}</p> : null}

      {loading && photos.length === 0 ? (
        <p className="pp-state">Loading photos…</p>
      ) : null}

      {grouped.map(({ slot, items }) => (
        <section className="pp-slot" key={slot.key}>
          <div className="pp-slot-head">
            <span className="pp-slot-label">{slot.label}</span>
            {items.length > 0 ? (
              <span className="pp-slot-count">{items.length}</span>
            ) : null}
          </div>

          {items.length > 0 ? (
            <div className="pp-grid">
              {items.map((photo) => (
                <figure className="pp-thumb" key={photo.id}>
                  <img
                    src={`/api/property-photos?id=${photo.id}`}
                    alt={photoDisplayLabel(photo)}
                    loading="lazy"
                  />
                  <figcaption>{photoDisplayLabel(photo)}</figcaption>
                  <button
                    type="button"
                    className="pp-delete"
                    aria-label="Remove photo"
                    onClick={() => removePhoto(photo)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </figure>
              ))}
            </div>
          ) : (
            <p className="pp-empty">No photos yet</p>
          )}

          <button
            type="button"
            className="pp-add"
            disabled={busySlot === slot.key}
            onClick={() => addPhoto(slot.key)}
          >
            {busySlot === slot.key ? "UPLOADING…" : "+ ADD PHOTO"}
          </button>
        </section>
      ))}
    </div>
  );
}
