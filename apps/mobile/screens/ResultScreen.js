import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Platform,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNotifications } from '../components/NotificationProvider';
import PressScale from '../components/PressScale';
import UploadFlowHeader from '../components/UploadFlowHeader';
import useStableSafeAreaInsets from '../hooks/useStableSafeAreaInsets';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { saveToGallery } from './GalleryScreen';
import {
  FUNNYFY_FOLDER_NAME,
  getSavedImageFileName,
  SAVED_IMAGE_MIME,
  saveToFunnyfyAlbum,
} from '../constants';
import {
  getJobProgressCopy,
  JOB_PROGRESS_PHASE_COUNT,
  resolveCategoryCreatingPhrase,
} from '../utils/jobProgress';
import {
  RATE_PROMPT_DELAY_MS,
  noteSuccessfulGeneration,
  presentRateAppDialog,
  shouldPromptRateApp,
} from '../utils/rateApp';
import styles from '../styles';

export function getImageUrlFromOutput(output) {
  if (!output) return null;
  if (typeof output === 'string') return output;
  if (Array.isArray(output) && output.length > 0) {
    return typeof output[0] === 'string' ? output[0] : output[0]?.url || null;
  }
  if (typeof output === 'object') {
    return output.url || output.outputImageUrl || output.output_image_url || null;
  }
  return null;
}

export default function ResultScreen({
  original,
  result,
  loading,
  job = null,
  failedAttempts = 0,
  onRetry,
  onBack,
  onHome,
  onOpenGallery,
  onTryAnotherStyle,
  onTryAnotherPhoto,
  onRegenerate,
  subscriptionInfo,
  onOpenUsage,
  backHandlerRef,
  style,
  onUnloadableOutput,
  onReportOffensive,
}) {
  const insets = useStableSafeAreaInsets();
  const { showToast, showDialog, closeDialog } = useNotifications();
  const imageUrl = result ? getImageUrlFromOutput(result.output) : null;
  const [mix, setMix] = useState(0);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const [hasBeenSaved, setHasBeenSaved] = useState(false);
  const [localPreviewUri, setLocalPreviewUri] = useState(null);
  const [previewError, setPreviewError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [hasReported, setHasReported] = useState(false);
  const [progressTick, setProgressTick] = useState(0);
  const sliderDemoDoneRef = useRef(false);
  const sliderUserTouchedRef = useRef(false);
  const unloadableReportedRef = useRef(false);
  const skipRatePromptRef = useRef(false);
  const hasResult = !!result && !!imageUrl;
  const maxRetriesReached = !hasResult && failedAttempts >= 3;
  const showRetry = !loading && !hasResult && failedAttempts > 0 && failedAttempts < 3;
  const displayUri = localPreviewUri || imageUrl;
  const showCompare = hasResult && !loading && !!displayUri && !previewError;
  const showLoadingOverlay = (loading && !hasResult) || (hasResult && !displayUri && !previewError);
  const actionsBusy = loading || saving || sharing;
  const previewPending = hasResult && !displayUri && !previewError;
  const saveDisabled = !hasResult || actionsBusy || previewError || previewPending;

  const creatingPhrase = useMemo(() => resolveCategoryCreatingPhrase(style), [style]);

  const progressCopy = useMemo(
    () => getJobProgressCopy(job, {
      creatingPhrase,
      loading: loading && !hasResult,
      now: Date.now(),
    }),
    [job, creatingPhrase, loading, hasResult, progressTick],
  );

  useEffect(() => {
    if (!loading || hasResult || job?.status !== 'processing') return undefined;
    const id = setInterval(() => setProgressTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [loading, hasResult, job?.status]);

  useEffect(() => {
    if (!showCompare) return undefined;
    const jobId = result?.jobId || imageUrl;
    noteSuccessfulGeneration(jobId);
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled || skipRatePromptRef.current) return;
      if (!(await shouldPromptRateApp())) return;
      if (cancelled || skipRatePromptRef.current) return;
      presentRateAppDialog({ showDialog, closeDialog, showToast });
    }, RATE_PROMPT_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showCompare, result?.jobId, imageUrl, showDialog, closeDialog, showToast]);
  useEffect(() => {
    if (hasResult) {
      setMix(0);
      setHasBeenSaved(false);
      setHasReported(false);
      setReporting(false);
      setPreviewError(false);
      unloadableReportedRef.current = false;
      sliderDemoDoneRef.current = false;
      sliderUserTouchedRef.current = false;
      skipRatePromptRef.current = false;
    }
  }, [hasResult, imageUrl]);

  const handleReportPress = useCallback(() => {
    if (!onReportOffensive || reporting || hasReported || !hasResult || loading || previewError) {
      return;
    }
    showDialog({
      title: 'Report this image?',
      message:
        'Flag this result if it looks offensive, inappropriate, or infringes rights. Tell us what went wrong so we can review it.',
      promptPlaceholder: 'Describe the issue (optional)',
      promptMaxLength: 500,
      promptRequired: false,
      cancelLabel: 'Cancel',
      confirmLabel: 'Report',
      onCancel: closeDialog,
      onConfirm: async (payload) => {
        closeDialog();
        setReporting(true);
        const explanation =
          payload && typeof payload === 'object' && typeof payload.text === 'string'
            ? payload.text
            : '';
        try {
          const ok = await onReportOffensive({
            jobId: job?.id || result?.jobId || null,
            reason: 'offensive',
            explanation,
          });
          if (ok !== false) {
            setHasReported(true);
            showToast('Reported', 'Thanks — we’ll review this.', 'success');
          } else {
            showToast('Report failed', 'Could not send the report. Please try again.', 'error');
          }
        } catch (err) {
          console.warn('[ResultScreen] report failed:', err?.message || err);
          showToast('Report failed', 'Could not send the report. Please try again.', 'error');
        } finally {
          setReporting(false);
        }
      },
    });
  }, [
    onReportOffensive,
    reporting,
    hasReported,
    hasResult,
    loading,
    previewError,
    showDialog,
    closeDialog,
    showToast,
    job?.id,
    result?.jobId,
  ]);

  const reportUnloadable = useCallback(
    (reason) => {
      if (unloadableReportedRef.current) return;
      unloadableReportedRef.current = true;
      setPreviewError(true);
      onUnloadableOutput?.({
        reason: reason || 'preview_failed',
        imageUrl,
        jobId: job?.id || result?.jobId || null,
      });
    },
    [imageUrl, job?.id, onUnloadableOutput, result?.jobId],
  );

  // Cache the remote result locally so Android reliably renders the preview.
  useEffect(() => {
    let cancelled = false;

    if (!imageUrl) {
      setLocalPreviewUri(null);
      setPreviewError(false);
      return undefined;
    }

    setLocalPreviewUri(null);
    setPreviewError(false);

    // Temporary cache for on-screen preview only — not the DCIM/Funnyfy save name.
    (async () => {
      try {
        const path = `${FileSystem.cacheDirectory}result_preview_${Date.now()}.png`;
        const dl = await FileSystem.downloadAsync(imageUrl, path);
        if (cancelled) return;
        if (dl.status !== 200) {
          reportUnloadable(`preview_http_${dl.status}`);
          return;
        }
        try {
          const info = await FileSystem.getInfoAsync(dl.uri);
          if (info?.exists && typeof info.size === 'number' && info.size < 5000) {
            reportUnloadable('preview_too_small');
            return;
          }
        } catch {
          // size check is best-effort
        }
        setLocalPreviewUri(dl.uri);
      } catch (err) {
        console.warn('[Result] preview cache failed:', err);
        if (!cancelled) {
          reportUnloadable('preview_download_failed');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [imageUrl, reportUnloadable]);

  const showSavedToast = useCallback((savedPath) => {
    showToast('Saved', savedPath, 'success', {
      actionLabel: 'View in Gallery',
      onAction: () => onOpenGallery?.(),
    });
  }, [onOpenGallery, showToast]);

  useEffect(() => {
    if (!showCompare || canvasWidth <= 0 || sliderDemoDoneRef.current) return undefined;

    let frameId = null;
    let cancelled = false;
    const delayMs = 600;
    const sweepMs = 1400;
    const pauseMs = 400;
    const returnMs = 1200;

    const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);

    const timeoutId = setTimeout(() => {
      if (cancelled || sliderUserTouchedRef.current) return;

      const start = Date.now();
      const totalMs = sweepMs + pauseMs + returnMs;

      const tick = () => {
        if (cancelled || sliderUserTouchedRef.current) return;

        const elapsed = Date.now() - start;
        if (elapsed >= totalMs) {
          setMix(0);
          sliderDemoDoneRef.current = true;
          return;
        }

        let nextMix = 0;
        if (elapsed < sweepMs) {
          nextMix = easeInOut(elapsed / sweepMs);
        } else if (elapsed < sweepMs + pauseMs) {
          nextMix = 1;
        } else {
          const t = (elapsed - sweepMs - pauseMs) / returnMs;
          nextMix = 1 - easeInOut(t);
        }

        setMix(nextMix);
        frameId = requestAnimationFrame(tick);
      };

      frameId = requestAnimationFrame(tick);
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      if (frameId != null) cancelAnimationFrame(frameId);
    };
  }, [showCompare, canvasWidth, imageUrl]);

  const handleShare = async () => {
    skipRatePromptRef.current = true;
    if (!imageUrl || actionsBusy) return;
    setSharing(true);
    try {
      const fileName = getSavedImageFileName();
      const localPath = FileSystem.documentDirectory + fileName;
      const resultDl = await FileSystem.downloadAsync(imageUrl, localPath);
      if (resultDl.status !== 200) {
        throw new Error(`Download failed (${resultDl.status})`);
      }
      await Sharing.shareAsync(resultDl.uri, {
        mimeType: SAVED_IMAGE_MIME,
        dialogTitle: 'Check out my caricature!',
      });
    } catch (err) {
      console.error('Share error:', err);
      showToast('Share failed', 'Could not prepare the image for sharing. Please try again.', 'error');
    } finally {
      setSharing(false);
    }
  };

  const handleDownload = async (opts = {}) => {
    const { silent = false } = opts;
    skipRatePromptRef.current = true;
    if (!imageUrl || loading) return false;
    if (saving) return false;
    setSaving(true);
    try {
      const fileName = getSavedImageFileName();
      const localPath = FileSystem.documentDirectory + fileName;

      if (localPreviewUri?.startsWith('file://')) {
        await FileSystem.copyAsync({ from: localPreviewUri, to: localPath });
      } else {
        const resultDl = await FileSystem.downloadAsync(imageUrl, localPath);
        if (resultDl.status !== 200) {
          throw new Error(`Download failed (${resultDl.status})`);
        }
      }

      let saved = false;
      let savedPath = '';

      const saveResult = await saveToFunnyfyAlbum(localPath);
      if (saveResult?.ok) {
        saved = true;
        savedPath = Platform.OS === 'android'
          ? `Gallery › ${FUNNYFY_FOLDER_NAME} album`
          : 'Photos';
      }

      if (!saved) {
        showToast(
          'Could not save',
          'Allow FunnyFy to save photos to your gallery, then try again.',
          'error',
        );
        return false;
      }

      if (saved) {
        try {
          await saveToGallery({
            imageUrl,
            styleLabel: style?.label || 'Caricature',
            styleId: style?.id,
            mediaAssetId: saveResult.assetId || null,
          });
        } catch (galleryErr) {
          console.warn('[Gallery] in-app save failed (non-fatal):', galleryErr);
        }

        setHasBeenSaved(true);
        if (!silent) {
          showSavedToast(savedPath);
        }
        return true;
      }
      return false;
    } catch (err) {
      console.error('Download/save error:', err);
      if (!silent) {
        showToast(
          'Save failed',
          'Could not download or save the image. Check your connection and try again.',
          'error',
        );
      }
      return false;
    } finally {
      setSaving(false);
    }
  };

  const confirmNavigate = useCallback((navigate, copy) => {
    skipRatePromptRef.current = true;
    const generationInProgress = loading && !hasResult;

    if (generationInProgress) {
      showDialog({
        title: 'Generation in progress',
        message: 'Your caricature is still being created. Please wait for it to finish.',
        hideCancel: true,
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    if (hasResult && !hasBeenSaved) {
      showDialog({
        title: copy?.title || 'Save before leaving?',
        message: copy?.message || 'Your caricature hasn\'t been saved yet. What would you like to do?',
        cancelLabel: 'Cancel',
        neutralLabel: 'Discard',
        neutralDestructive: true,
        confirmLabel: 'Save',
        destructive: false,
        onCancel: closeDialog,
        onNeutral: () => {
          closeDialog();
          navigate();
        },
        onConfirm: async () => {
          closeDialog();
          const didSave = await handleDownload({ silent: true });
          if (didSave) {
            showSavedToast(`Gallery › ${FUNNYFY_FOLDER_NAME} album`);
            setTimeout(() => navigate(), 400);
          } else {
            showToast('Save failed', 'Could not save the image', 'error');
          }
        },
      });
    } else {
      navigate();
    }
  }, [
    loading,
    hasResult,
    hasBeenSaved,
    closeDialog,
    showDialog,
    showToast,
    showSavedToast,
  ]);

  useEffect(() => {
    if (!backHandlerRef) return;
    backHandlerRef.current = () => confirmNavigate(onBack);
    return () => { backHandlerRef.current = null; };
  }, [backHandlerRef, confirmNavigate, onBack]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => showCompare,
        onMoveShouldSetPanResponder: () => showCompare,
        onStartShouldSetPanResponderCapture: () => showCompare,
        onMoveShouldSetPanResponderCapture: () => showCompare,
        onPanResponderGrant: () => {
          sliderUserTouchedRef.current = true;
        },
        onPanResponderMove: (evt) => {
          if (canvasWidth > 0) {
            const newMix = Math.max(0, Math.min(1, evt.nativeEvent.locationX / canvasWidth));
            setMix(newMix);
          }
        },
      }),
    [canvasWidth, showCompare],
  );

  if (!original?.imageUri) {
    return <View style={styles.resultRoot} />;
  }

  return (
    <View style={styles.resultRoot}>
      <View style={[styles.resultHeaderBand, { paddingTop: insets.top + 8 }]}>
        <UploadFlowHeader
          onBack={() => confirmNavigate(onBack)}
          onStylePress={() => confirmNavigate(onBack)}
          style={style}
          subscriptionInfo={subscriptionInfo}
          onOpenUsage={onOpenUsage}
          trailingAction={{
            icon: 'home',
            onPress: () => confirmNavigate(onHome),
          }}
        />
      </View>

      <View style={styles.resultPreviewBand}>
        <View
          style={styles.resultPreviewCard}
          onLayout={(e) => setCanvasWidth(e.nativeEvent.layout.width)}
        >
          <View style={styles.resultCompareCanvas}>
            {displayUri ? (
              <Image
                source={{ uri: displayUri }}
                style={styles.resultCompareImage}
                resizeMode="cover"
                onError={() => reportUnloadable('image_decode_failed')}
              />
            ) : original?.imageUri ? (
              <Image
                source={{ uri: original.imageUri }}
                style={styles.resultCompareImage}
                resizeMode="cover"
              />
            ) : null}

            {showCompare && original?.imageUri ? (
              <View style={[styles.afterMask, { width: `${mix * 100}%` }]}>
                <Image
                  source={{ uri: original.imageUri }}
                  style={[
                    styles.resultCompareImage,
                    canvasWidth > 0 && { width: canvasWidth },
                  ]}
                  resizeMode="cover"
                />
              </View>
            ) : null}

            {showCompare && canvasWidth > 0 ? (
              <View pointerEvents="none" style={styles.sliderHandleContainer}>
                <View style={[styles.sliderLine, { left: canvasWidth * mix - 1 }]} />
                <View style={[styles.sliderKnob, { left: canvasWidth * mix - 18 }]}>
                  <View style={styles.sliderKnobIconRow}>
                    <Feather name="chevron-left" size={14} color="#0F172A" />
                    <Feather name="chevron-right" size={14} color="#0F172A" />
                  </View>
                </View>
              </View>
            ) : null}

            {showLoadingOverlay ? (
              <View style={styles.resultLoadingOverlay}>
                <ActivityIndicator size="large" color="#FFFFFF" />
                <Text style={styles.resultLoadingTitle}>
                  {progressCopy.title}
                </Text>
                <Text style={styles.resultLoadingSubtitle}>
                  {progressCopy.subtitle}
                </Text>
                <View style={styles.resultLoadingDots}>
                  {Array.from({ length: JOB_PROGRESS_PHASE_COUNT }).map((_, index) => (
                    <View
                      key={index}
                      style={[
                        styles.resultLoadingDot,
                        index <= progressCopy.phaseIndex && styles.resultLoadingDotActive,
                      ]}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            {previewError ? (
              <View style={styles.resultLoadingOverlay}>
                <Feather name="image" size={28} color="rgba(255,255,255,0.55)" />
                <Text style={styles.resultLoadingTitle}>Preview unavailable</Text>
                <Text style={styles.resultLoadingSubtitle}>
                  This caricature could not be loaded. Tap Try again — you were not charged.
                </Text>
              </View>
            ) : null}

            {showCompare ? (
              <View style={styles.previewOverlay} {...panResponder.panHandlers} />
            ) : null}

            {showCompare ? (
              <View style={styles.resultCompareHintOverlay} pointerEvents="none">
                <Feather name="move" size={13} color="rgba(255,255,255,0.75)" />
                <Text style={styles.resultCompareHintText}>Drag to compare before & after</Text>
              </View>
            ) : null}

          </View>
        </View>
      </View>

      <View style={[styles.resultActionBand, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {!loading && maxRetriesReached ? (
          <View style={styles.errorRetryContainer}>
            <Text style={styles.errorRetryTitle}>Please try again later</Text>
            <Text style={styles.errorRetrySubtext}>
              Failed generations are not billed. Your usage counter is unchanged.
            </Text>
            <PressScale onPress={onBack} style={styles.retryButton}>
              <Text style={styles.retryButtonText}>Choose another photo</Text>
            </PressScale>
          </View>
        ) : null}

        {showRetry ? (
          <View style={styles.errorRetryContainer}>
            <PressScale onPress={onRetry} style={styles.retryButton} disabled={loading}>
              <Text style={styles.retryButtonText}>Try again</Text>
            </PressScale>
          </View>
        ) : null}

        {/*
          Result actions — one row: Photo, Style, Again, Report, then Save / Share.
          Report is labeled for Play AI-Generated Content policy discoverability.
          Save / Share stay hidden while generating.
        */}
        {hasResult ? (
          <View style={styles.resultAltActionsRow}>
            {onTryAnotherPhoto ? (
              <PressScale
                style={[styles.resultAltAction, loading && styles.buttonDisabled]}
                onPress={() => confirmNavigate(onTryAnotherPhoto)}
                disabled={loading}
                accessibilityLabel="Try another photo"
              >
                <Feather name="image" size={16} color="#FFFFFF" />
                <Text style={styles.resultAltActionText} numberOfLines={1}>Photo</Text>
              </PressScale>
            ) : null}
            {onTryAnotherStyle ? (
              <PressScale
                style={[styles.resultAltAction, loading && styles.buttonDisabled]}
                onPress={() => confirmNavigate(onTryAnotherStyle)}
                disabled={loading}
                accessibilityLabel="Try another style"
              >
                <Feather name="grid" size={16} color="#FFFFFF" />
                <Text style={styles.resultAltActionText} numberOfLines={1}>Style</Text>
              </PressScale>
            ) : null}
            {onRegenerate ? (
              <PressScale
                style={[styles.resultAltAction, loading && styles.buttonDisabled]}
                onPress={() => confirmNavigate(onRegenerate, {
                  title: 'Save this version?',
                  message: 'Regenerating uses another image from your plan and replaces what is on screen.',
                })}
                disabled={loading}
                accessibilityLabel="Regenerate this style"
              >
                <Feather name="refresh-cw" size={16} color="#FFFFFF" />
                <Text style={styles.resultAltActionText} numberOfLines={1}>Again</Text>
              </PressScale>
            ) : null}
            {!loading && !previewError && onReportOffensive ? (
              <PressScale
                style={[
                  styles.resultAltAction,
                  !hasReported && styles.resultAltActionReport,
                  hasReported && styles.resultAltActionSaved,
                  (reporting || hasReported) && styles.buttonDisabled,
                ]}
                onPress={handleReportPress}
                disabled={reporting || hasReported}
                accessibilityLabel={hasReported ? 'Content reported' : 'Report offensive content'}
                accessibilityRole="button"
              >
                {reporting ? (
                  <ActivityIndicator size="small" color="#FCA5A5" />
                ) : (
                  <Feather
                    name={hasReported ? 'check' : 'flag'}
                    size={16}
                    color={hasReported ? '#10B981' : '#EF4444'}
                  />
                )}
                <Text
                  style={[
                    styles.resultAltActionText,
                    !hasReported && styles.resultAltActionReportText,
                    hasReported && styles.resultAltActionSavedText,
                  ]}
                  numberOfLines={1}
                >
                  {reporting ? '…' : hasReported ? 'Reported' : 'Report'}
                </Text>
              </PressScale>
            ) : null}
            {!loading ? (
              <PressScale
                style={[
                  styles.resultAltAction,
                  styles.resultAltActionPrimary,
                  hasBeenSaved && styles.resultAltActionSaved,
                  saveDisabled && styles.buttonDisabled,
                ]}
                onPress={() => handleDownload()}
                disabled={saveDisabled}
                accessibilityLabel={hasBeenSaved ? 'Saved' : 'Save'}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#0F172A" />
                ) : (
                  <Feather
                    name={hasBeenSaved ? 'check' : 'download'}
                    size={16}
                    color={hasBeenSaved ? '#10B981' : '#0F172A'}
                  />
                )}
                <Text
                  style={[
                    styles.resultAltActionText,
                    styles.resultAltActionPrimaryText,
                    hasBeenSaved && styles.resultAltActionSavedText,
                  ]}
                  numberOfLines={1}
                >
                  {saving ? '…' : hasBeenSaved ? 'Saved' : 'Save'}
                </Text>
              </PressScale>
            ) : null}
            {!loading ? (
              <PressScale
                style={[
                  styles.resultAltAction,
                  styles.resultAltActionPrimary,
                  saveDisabled && styles.buttonDisabled,
                ]}
                onPress={handleShare}
                disabled={saveDisabled}
                accessibilityLabel="Share"
              >
                {sharing ? (
                  <ActivityIndicator size="small" color="#0F172A" />
                ) : (
                  <Feather name="share-2" size={16} color="#0F172A" />
                )}
                <Text
                  style={[styles.resultAltActionText, styles.resultAltActionPrimaryText]}
                  numberOfLines={1}
                >
                  {sharing ? '…' : 'Share'}
                </Text>
              </PressScale>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}
