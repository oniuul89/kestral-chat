'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Loader2,
  Move,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AVATAR_CROP_VIEWPORT_SIZE,
  AVATAR_MAX_ZOOM,
  AVATAR_MIN_ZOOM,
  clampAvatarCropTransform,
  computeCoverScale,
  DEFAULT_AVATAR_CROP_TRANSFORM,
  exportCroppedAvatarFromImage,
  getEffectiveImageDimensions,
  nextAvatarRotation,
  validateAvatarFileInput,
  type AvatarCropTransform,
} from '@/lib/messaging/avatar';

interface AvatarCropperModalProps {
  open: boolean;
  sourceFile: File | null;
  sourceDataUrl?: string | null;
  title?: string;
  saving?: boolean;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => Promise<void> | void;
  onPickDifferentFile?: (file: File) => void;
}

export function AvatarCropperModal({
  open,
  sourceFile,
  sourceDataUrl = null,
  title = 'Position Profile Photo',
  saving = false,
  onCancel,
  onConfirm,
  onPickDifferentFile,
}: AvatarCropperModalProps) {
  const filePickerRef = useRef<HTMLInputElement>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originOffsetX: number;
    originOffsetY: number;
  } | null>(null);

  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [transform, setTransform] = useState<AvatarCropTransform>(DEFAULT_AVATAR_CROP_TRANSFORM);
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load object URL or data URL safely whenever the source changes
  useEffect(() => {
    if (!open) return;
    let objectUrl: string | null = null;
    let active = true;

    const loadImage = (src: string) => {
      const img = new Image();
      img.onload = () => {
        if (!active) return;
        loadedImageRef.current = img;
        setNaturalSize({
          width: img.naturalWidth || img.width || 1,
          height: img.naturalHeight || img.height || 1,
        });
        setTransform(DEFAULT_AVATAR_CROP_TRANSFORM);
        setError(null);
      };
      img.onerror = () => {
        if (!active) return;
        loadedImageRef.current = null;
        setNaturalSize(null);
        setError('Could not load that image. Please choose a JPG, PNG, or WebP photo.');
      };
      img.src = src;
    };

    if (sourceFile) {
      const err = validateAvatarFileInput(sourceFile);
      if (err) {
        queueMicrotask(() => {
          if (active) {
            setPreviewSrc(null);
            setNaturalSize(null);
            setError(err);
          }
        });
      } else {
        objectUrl = URL.createObjectURL(sourceFile);
        const nextSrc = objectUrl;
        queueMicrotask(() => {
          if (active) {
            setPreviewSrc(nextSrc);
            loadImage(nextSrc);
          }
        });
      }
    } else if (sourceDataUrl) {
      queueMicrotask(() => {
        if (active) {
          setPreviewSrc(sourceDataUrl);
          loadImage(sourceDataUrl);
        }
      });
    }

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [open, sourceFile, sourceDataUrl]);

  // Escape key dismissal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !exporting) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, exporting, onCancel]);

  const geometry = useMemo(() => {
    if (!naturalSize) return null;
    const clamped = clampAvatarCropTransform({
      naturalWidth: naturalSize.width,
      naturalHeight: naturalSize.height,
      transform,
      viewportSize: AVATAR_CROP_VIEWPORT_SIZE,
    });
    const eff = getEffectiveImageDimensions(
      naturalSize.width,
      naturalSize.height,
      clamped.rotation
    );
    const baseScale = computeCoverScale(eff.width, eff.height, AVATAR_CROP_VIEWPORT_SIZE);
    return {
      clamped,
      baseScale,
      baseWidth: naturalSize.width * baseScale,
      baseHeight: naturalSize.height * baseScale,
    };
  }, [naturalSize, transform]);

  if (!open) return null;

  const updateTransform = (updater: (prev: AvatarCropTransform) => AvatarCropTransform) => {
    setTransform((prev) => {
      const next = updater(prev);
      if (!naturalSize) return next;
      return clampAvatarCropTransform({
        naturalWidth: naturalSize.width,
        naturalHeight: naturalSize.height,
        transform: next,
        viewportSize: AVATAR_CROP_VIEWPORT_SIZE,
      });
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalSize || !geometry) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originOffsetX: geometry.clamped.offsetX,
      originOffsetY: geometry.clamped.offsetY,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const dx = e.clientX - origin.startX;
    const dy = e.clientY - origin.startY;
    updateTransform((prev) => ({
      ...prev,
      offsetX: origin.originOffsetX + dx,
      offsetY: origin.originOffsetY + dy,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragOriginRef.current?.pointerId === e.pointerId) {
      dragOriginRef.current = null;
      setDragging(false);
    }
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    updateTransform((prev) => ({ ...prev, zoom: prev.zoom + delta }));
  };

  const handleApply = async () => {
    const img = loadedImageRef.current;
    if (!img || !geometry) return;
    setExporting(true);
    setError(null);
    try {
      const cropped = exportCroppedAvatarFromImage(
        img,
        geometry.clamped,
        AVATAR_CROP_VIEWPORT_SIZE
      );
      await onConfirm(cropped);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save cropped photo.');
    } finally {
      setExporting(false);
    }
  };

  const handlePickReplacement = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateAvatarFileInput(file);
    if (err) {
      setError(err);
      return;
    }
    onPickDifferentFile?.(file);
  };

  const busy = saving || exporting;
  const zoomPct = Math.round((geometry?.clamped.zoom ?? transform.zoom) * 100);

  const renderPreviewImage = (sizePx: number) => {
    if (!previewSrc || !geometry) return null;
    const ratio = sizePx / AVATAR_CROP_VIEWPORT_SIZE;
    return (
      <div
        style={{ width: sizePx, height: sizePx }}
        className="relative rounded-full overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface)] shrink-0"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={previewSrc}
          alt="Cropped preview"
          draggable={false}
          style={{
            width: geometry.baseWidth * ratio,
            height: geometry.baseHeight * ratio,
            maxWidth: 'none',
            maxHeight: 'none',
            transform: `translate(-50%, -50%) translate(${geometry.clamped.offsetX * ratio}px, ${geometry.clamped.offsetY * ratio}px) scale(${geometry.clamped.zoom}) rotate(${geometry.clamped.rotation}deg)`,
          }}
          className="absolute left-1/2 top-1/2 select-none pointer-events-none"
        />
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-cropper-title"
      data-testid="avatar-cropper-modal"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-workspace)] overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div>
            <h3
              id="avatar-cropper-title"
              className="font-display text-base font-bold text-[var(--text-primary)]"
            >
              {title}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Drag to reposition and use the slider to zoom in or rotate.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close photo editor"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--status-danger)]/30 bg-[var(--status-danger)]/10 px-3.5 py-2.5 text-xs font-medium text-[var(--status-danger)]"
            >
              {error}
            </div>
          )}

          {/* Interactive Circular Crop Canvas */}
          <div className="flex flex-col items-center gap-3">
            <div
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onWheel={handleWheelZoom}
              style={{ width: AVATAR_CROP_VIEWPORT_SIZE, height: AVATAR_CROP_VIEWPORT_SIZE }}
              aria-label="Drag photo to adjust position"
              className={`relative rounded-2xl overflow-hidden bg-slate-950/90 border border-[var(--border-hairline)] touch-none select-none ${
                dragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {previewSrc && geometry ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewSrc}
                    alt="Profile photo preview"
                    draggable={false}
                    style={{
                      width: geometry.baseWidth,
                      height: geometry.baseHeight,
                      maxWidth: 'none',
                      maxHeight: 'none',
                      transform: `translate(-50%, -50%) translate(${geometry.clamped.offsetX}px, ${geometry.clamped.offsetY}px) scale(${geometry.clamped.zoom}) rotate(${geometry.clamped.rotation}deg)`,
                    }}
                    className="absolute left-1/2 top-1/2 select-none pointer-events-none"
                  />

                  {/* Circular Framing Vignette Mask */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      boxShadow: 'inset 0 0 0 9999px rgba(15, 23, 42, 0.45)',
                      clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)',
                      WebkitMaskImage:
                        'radial-gradient(circle closest-side at center, transparent 98.5%, black 100%)',
                      maskImage:
                        'radial-gradient(circle closest-side at center, transparent 98.5%, black 100%)',
                    }}
                  />

                  {/* Crisp Circular Frame Ring */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/90"
                  />

                  {/* Subtle Framing Crosshair while dragging */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${
                      dragging ? 'opacity-65' : 'opacity-0'
                    }`}
                  >
                    <div className="absolute left-1/2 top-4 bottom-4 w-px bg-white/60 -translate-x-1/2" />
                    <div className="absolute top-1/2 left-4 right-4 h-px bg-white/60 -translate-y-1/2" />
                  </div>
                </>
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                  {error ? 'Unable to preview' : <Loader2 className="w-5 h-5 animate-spin" />}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <Move className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Drag photo inside the circle to center your face</span>
            </div>
          </div>

          {/* Zoom Slider + Rotation / Reset Controls */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={busy || !naturalSize}
                onClick={() => updateTransform((prev) => ({ ...prev, zoom: prev.zoom - 0.15 }))}
                aria-label="Zoom out"
                className="w-8 h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
              >
                <ZoomOut className="w-4 h-4" aria-hidden="true" />
              </button>

              <input
                type="range"
                min={AVATAR_MIN_ZOOM}
                max={AVATAR_MAX_ZOOM}
                step={0.02}
                value={geometry?.clamped.zoom ?? transform.zoom}
                onChange={(e) => {
                  const nextZoom = Number(e.target.value);
                  updateTransform((prev) => ({ ...prev, zoom: nextZoom }));
                }}
                aria-label="Zoom profile photo"
                className="flex-1 accent-[var(--accent-primary)] h-1.5 cursor-pointer"
              />

              <button
                type="button"
                disabled={busy || !naturalSize}
                onClick={() => updateTransform((prev) => ({ ...prev, zoom: prev.zoom + 0.15 }))}
                aria-label="Zoom in"
                className="w-8 h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] flex items-center justify-center transition-colors disabled:opacity-50 shrink-0"
              >
                <ZoomIn className="w-4 h-4" aria-hidden="true" />
              </button>

              <span className="w-11 text-right text-xs font-mono-tabular font-semibold text-[var(--text-secondary)] shrink-0">
                {zoomPct}%
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy || !naturalSize}
                  onClick={() =>
                    updateTransform((prev) => ({
                      ...prev,
                      rotation: nextAvatarRotation(prev.rotation),
                    }))
                  }
                  className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Rotate 90°</span>
                </button>

                <button
                  type="button"
                  disabled={busy || !naturalSize}
                  onClick={() => setTransform(DEFAULT_AVATAR_CROP_TRANSFORM)}
                  className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Center</span>
                </button>
              </div>

              {onPickDifferentFile && (
                <>
                  <input
                    ref={filePickerRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                    onChange={handlePickReplacement}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => filePickerRef.current?.click()}
                    className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Other photo</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Live Size Previews */}
          {previewSrc && geometry && (
            <div className="pt-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-4">
              <span className="text-xs text-[var(--text-muted)]">Live avatar preview</span>
              <div className="flex items-center gap-3">
                {renderPreviewImage(48)}
                {renderPreviewImage(36)}
                {renderPreviewImage(26)}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="h-9 px-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-workspace)] hover:bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-secondary)] transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || !naturalSize}
            onClick={() => void handleApply()}
            className="h-9 px-4 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{busy ? 'Saving…' : 'Apply & Save Photo'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
