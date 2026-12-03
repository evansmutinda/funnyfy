import React, { useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PressScale from './PressScale';
import styles from '../styles';

export const CANCEL_REASONS = [
  { id: 'too_expensive', label: 'Too expensive' },
  { id: 'not_using', label: 'Not using it enough' },
  { id: 'quality', label: "Quality wasn't good enough" },
  { id: 'broken', label: 'Something was broken' },
  { id: 'other', label: 'Something else' },
];

export default function CancelReasonSheet({ visible, onClose, onSkip, onSubmit }) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const scrollRef = useRef(null);
  const [selected, setSelected] = useState([]);
  const [note, setNote] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (visible) {
      setSelected([]);
      setNote('');
      setKeyboardHeight(0);
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return undefined;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      const screenY = event?.endCoordinates?.screenY;
      const windowH = Dimensions.get('window').height;
      const reported = event?.endCoordinates?.height ?? 0;
      const overlap = typeof screenY === 'number' ? Math.max(0, windowH - screenY) : reported;
      setKeyboardHeight(overlap);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || keyboardHeight <= 0) return undefined;
    const id = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 60);
    return () => clearTimeout(id);
  }, [visible, keyboardHeight]);

  const trimmed = note.trim();
  const canSubmit = selected.length > 0 || Boolean(trimmed);

  const toggle = (id) => {
    setSelected((current) => (
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    ));
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    const reasons = selected.length ? selected : ['other'];
    onSubmit({
      reasons,
      reason: reasons.join(','),
      note: trimmed,
    });
  };

  const bottomPad = keyboardHeight > 0 ? 12 : Math.max(insets.bottom, 16);
  const chrome = 10 + 20 + 32 + 37 + 60 + 44 + bottomPad;
  const scrollMaxHeight = Math.max(140, Math.min(340, windowHeight - keyboardHeight - chrome - 12));

  const revealNote = () => {
    requestAnimationFrame(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.cancelReasonBackdrop}>
        <Pressable style={styles.cancelReasonDismiss} onPress={onClose} accessibilityLabel="Close" />
        <View
          style={[
            styles.cancelReasonSheet,
            {
              marginBottom: keyboardHeight,
              paddingBottom: bottomPad,
              maxHeight: Math.max(240, windowHeight - keyboardHeight - 12),
            },
          ]}
        >
          <View style={styles.cancelReasonHandle} />
          <Text style={styles.cancelReasonTitle}>Before you cancel</Text>
          <Text style={styles.cancelReasonMessage}>Help us improve FunnyFy</Text>
          <ScrollView
            ref={scrollRef}
            style={[styles.cancelReasonScroll, { maxHeight: scrollMaxHeight }]}
            keyboardShouldPersistTaps="handled"
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            {CANCEL_REASONS.map((item) => {
              const isOn = selected.includes(item.id);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => toggle(item.id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isOn }}
                  style={({ pressed }) => [
                    styles.cancelReasonRow,
                    isOn && styles.cancelReasonRowOn,
                    pressed && styles.cancelReasonRowPressed,
                  ]}
                >
                  <Text style={styles.cancelReasonRowLabel}>{item.label}</Text>
                  <View style={[styles.cancelReasonMark, isOn && styles.cancelReasonMarkOn]}>
                    {isOn ? <Feather name="check" size={14} color="#121826" /> : null}
                  </View>
                </Pressable>
              );
            })}
            <TextInput
              value={note}
              onChangeText={setNote}
              onFocus={revealNote}
              placeholder="Add a note"
              placeholderTextColor="rgba(255,255,255,0.38)"
              style={styles.cancelReasonInput}
              multiline
              maxLength={500}
            />
          </ScrollView>
          <PressScale
            style={[styles.cancelReasonContinue, !canSubmit && styles.dialogConfirmButtonDisabled]}
            onPress={handleSubmit}
            disabled={!canSubmit}
          >
            <Text style={styles.dialogConfirmText}>Continue</Text>
          </PressScale>
          <Pressable onPress={onSkip} hitSlop={8} style={styles.cancelReasonSkip}>
            <Text style={styles.cancelReasonSkipText}>Skip</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
