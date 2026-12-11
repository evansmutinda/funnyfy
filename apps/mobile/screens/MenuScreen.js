import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import PressScale from '../components/PressScale';
import { APP_NAME } from '../constants';
import useStableSafeAreaInsets from '../hooks/useStableSafeAreaInsets';
import styles from '../styles';

const ITEMS = [
  { id: 'gallery', label: 'My Gallery', icon: 'image' },
  { id: 'usage', label: 'Usage', icon: 'bar-chart-2' },
  { id: 'subscription', label: 'Subscription', icon: 'credit-card' },
  { id: 'share-app', label: 'Share app', icon: 'share-2' },
  { id: 'rate-app', label: 'Rate this app', icon: 'star', iconColor: '#F5C542' },
  { id: 'request-style', label: 'Request a style', icon: 'plus-circle' },
  { id: 'privacy', label: 'Privacy Policy', icon: 'shield' },
  { id: 'terms', label: 'Terms & Conditions', icon: 'file-text' },
  { id: 'contact', label: 'Contact us', icon: 'mail' },
];

/** Single source of truth — same file bump-version.js updates. */
const APP_VERSION = require('../version.json').version;

const VERSION_TAP_TARGET = 7;
const VERSION_TAP_WINDOW_MS = 3500;

function formatUserIdPreview(userId) {
  if (!userId || userId.length <= 16) return userId || '';
  return `${userId.slice(0, 8)}…${userId.slice(-4)}`;
}

export default function MenuScreen({
  onBack,
  onSelect,
  userId,
  onUserIdCopied,
  onRedeemUnlock,
}) {
  const insets = useStableSafeAreaInsets();
  const versionTapsRef = useRef({ count: 0, resetAt: 0 });
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [unlockCode, setUnlockCode] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  const handleCopyUserId = async () => {
    if (!userId) return;
    try {
      await Clipboard.setStringAsync(String(userId));
      onUserIdCopied?.();
    } catch (err) {
      console.warn('[Menu] Failed to copy user id:', err?.message || err);
    }
  };

  const handleVersionPress = () => {
    const now = Date.now();
    const state = versionTapsRef.current;
    if (now > state.resetAt) {
      state.count = 0;
    }
    state.count += 1;
    state.resetAt = now + VERSION_TAP_WINDOW_MS;
    if (state.count >= VERSION_TAP_TARGET) {
      state.count = 0;
      setUnlockError('');
      setUnlockCode('');
      setUnlockOpen(true);
    }
  };

  const handleUnlockSubmit = async () => {
    if (!onRedeemUnlock || unlockBusy) return;
    const code = String(unlockCode || '').trim();
    if (code.length < 4) {
      setUnlockError('Enter the code from the review instructions.');
      return;
    }
    setUnlockBusy(true);
    setUnlockError('');
    try {
      const result = await onRedeemUnlock(code);
      if (result?.ok) {
        setUnlockOpen(false);
        setUnlockCode('');
      } else {
        setUnlockError(result?.message || 'Invalid code.');
      }
    } catch (err) {
      setUnlockError(err?.message || 'Could not unlock. Try again.');
    } finally {
      setUnlockBusy(false);
    }
  };

  return (
    <View style={styles.menuRoot}>
      <View style={[styles.menuHeaderBand, { paddingTop: Math.max(insets.top, 8) }]}>
        <View style={styles.menuHeaderRow}>
          <PressScale onPress={onBack} style={styles.uploadCircleButton}>
            <Feather name="chevron-left" size={22} color="#FFFFFF" />
          </PressScale>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 8),
        }}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={styles.menuBrand}
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${APP_NAME}, version ${APP_VERSION}`}
        >
          <Image
            source={require('../assets/logo-mark.png')}
            style={styles.menuLogo}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
          <Text style={styles.menuAppName} allowFontScaling={false}>
            {APP_NAME}
          </Text>
          <PressScale onPress={handleVersionPress} hitSlop={12}>
            <Text style={styles.menuVersion}>{`v${APP_VERSION}`}</Text>
          </PressScale>
        </View>

        <View style={styles.menuList}>
          {ITEMS.map((item) => (
            <PressScale
              key={item.id}
              style={styles.menuItem}
              onPress={() => onSelect(item.id)}
            >
              <Feather
                name={item.icon}
                size={20}
                color={item.iconColor || '#FFFFFF'}
                style={styles.menuItemIcon}
              />
              <Text style={styles.menuItemText}>{item.label}</Text>
              <Feather name="chevron-right" size={18} color="rgba(255,255,255,0.45)" />
            </PressScale>
          ))}

          {userId ? (
            <PressScale
              style={styles.menuUserIdRow}
              onPress={handleCopyUserId}
              accessibilityLabel="Copy user ID"
              accessibilityHint="Copies your user ID for support requests"
            >
              <Feather name="hash" size={18} color="rgba(255,255,255,0.55)" style={styles.menuItemIcon} />
              <View style={styles.menuUserIdTextBlock}>
                <Text style={styles.menuUserIdLabel}>User ID</Text>
                <Text style={styles.menuUserIdValue} numberOfLines={1} ellipsizeMode="middle">
                  {formatUserIdPreview(userId)}
                </Text>
              </View>
              <Feather name="copy" size={18} color="rgba(255,255,255,0.55)" />
            </PressScale>
          ) : null}
        </View>
      </ScrollView>

      <Modal
        visible={unlockOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !unlockBusy && setUnlockOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.65)',
            justifyContent: 'center',
            paddingHorizontal: 24,
          }}
        >
          <View
            style={{
              backgroundColor: '#1A1A1E',
              borderRadius: 16,
              padding: 20,
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.08)',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '600', marginBottom: 8 }}>
              Access code
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 14, marginBottom: 14 }}>
              Enter the code from the store review instructions.
            </Text>
            <TextInput
              value={unlockCode}
              onChangeText={setUnlockCode}
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!unlockBusy}
              placeholder="CODE"
              placeholderTextColor="rgba(255,255,255,0.35)"
              style={{
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.16)',
                borderRadius: 10,
                paddingHorizontal: 14,
                paddingVertical: 12,
                color: '#FFFFFF',
                fontSize: 16,
                letterSpacing: 1,
                marginBottom: 10,
              }}
            />
            {unlockError ? (
              <Text style={{ color: '#FF7A7A', fontSize: 13, marginBottom: 10 }}>{unlockError}</Text>
            ) : null}
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10 }}>
              <PressScale
                onPress={() => !unlockBusy && setUnlockOpen(false)}
                style={{ paddingVertical: 10, paddingHorizontal: 14 }}
              >
                <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 15 }}>Cancel</Text>
              </PressScale>
              <PressScale
                onPress={handleUnlockSubmit}
                style={{
                  paddingVertical: 10,
                  paddingHorizontal: 16,
                  backgroundColor: '#3B82F6',
                  borderRadius: 10,
                  minWidth: 88,
                  alignItems: 'center',
                }}
              >
                {unlockBusy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '600' }}>Unlock</Text>
                )}
              </PressScale>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
