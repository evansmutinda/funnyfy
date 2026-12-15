import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import PressScale from './PressScale';
import styles from '../styles';

export default function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  neutralLabel = null,
  checkboxLabel = null,
  promptPlaceholder = null,
  promptMaxLength = 500,
  promptRequired = false,
  promptMultiline = true,
  destructive = false,
  neutralDestructive = false,
  hideCancel = false,
  stackActions = false,
  onConfirm,
  onCancel,
  onNeutral,
}) {
  const [checked, setChecked] = useState(false);
  const [promptText, setPromptText] = useState('');
  const promptEnabled = typeof promptPlaceholder === 'string';
  const trimmedPrompt = promptText.trim();
  const confirmDisabled = promptRequired && promptEnabled && !trimmedPrompt;

  useEffect(() => {
    if (visible) {
      setChecked(false);
      setPromptText('');
    }
  }, [visible]);

  const handleBackdropPress = () => {
    if (hideCancel) return;
    onCancel?.();
  };

  const handleRequestClose = () => {
    if (hideCancel) return;
    onCancel?.();
  };

  const handleConfirm = () => {
    if (confirmDisabled) return;
    if (promptEnabled) {
      onConfirm?.({
        checked: checkboxLabel ? checked : undefined,
        text: trimmedPrompt,
      });
      return;
    }
    onConfirm?.(checkboxLabel ? checked : undefined);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleRequestClose}
    >
      <KeyboardAvoidingView
        style={styles.dialogKeyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity
          style={styles.dialogBackdrop}
          activeOpacity={1}
          onPress={handleBackdropPress}
        >
          <View style={styles.dialogCard} onStartShouldSetResponder={() => true}>
            {title ? <Text style={styles.dialogTitle}>{title}</Text> : null}
            {message ? (
              <Text
                style={[
                  styles.dialogMessage,
                  promptEnabled && styles.dialogMessageWithPrompt,
                ]}
              >
                {message}
              </Text>
            ) : null}
            {promptEnabled ? (
              <TextInput
                value={promptText}
                onChangeText={setPromptText}
                placeholder={promptPlaceholder}
                placeholderTextColor="rgba(255,255,255,0.38)"
                style={styles.dialogPromptInput}
                multiline={promptMultiline}
                maxLength={promptMaxLength}
                textAlignVertical={promptMultiline ? 'top' : 'center'}
                accessibilityLabel={promptPlaceholder}
              />
            ) : null}
            {checkboxLabel ? (
              <Pressable
                style={styles.dialogCheckboxRow}
                onPress={() => setChecked((value) => !value)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
              >
                <Feather
                  name={checked ? 'check-square' : 'square'}
                  size={20}
                  color={checked ? '#A5B4FC' : '#9CA3AF'}
                />
                <Text style={styles.dialogCheckboxLabel}>{checkboxLabel}</Text>
              </Pressable>
            ) : null}
            <View style={[
              styles.dialogActionsRow,
              (hideCancel || stackActions) && styles.dialogActionsStack,
            ]}>
              {!hideCancel ? (
                <PressScale style={styles.dialogCancelButton} onPress={onCancel}>
                  <Text style={styles.dialogCancelText}>{cancelLabel}</Text>
                </PressScale>
              ) : null}
              {neutralLabel ? (
                <PressScale
                  style={[styles.dialogNeutralButton, neutralDestructive && styles.dialogNeutralDestructive]}
                  onPress={onNeutral}
                >
                  <Text style={[styles.dialogNeutralText, neutralDestructive && styles.dialogNeutralTextDestructive]}>
                    {neutralLabel}
                  </Text>
                </PressScale>
              ) : null}
              <PressScale
                style={[
                  styles.dialogConfirmButton,
                  hideCancel && styles.dialogConfirmButtonFull,
                  destructive && styles.dialogConfirmDestructive,
                  confirmDisabled && styles.dialogConfirmButtonDisabled,
                ]}
                onPress={handleConfirm}
                disabled={confirmDisabled}
              >
                <Text style={[styles.dialogConfirmText, destructive && styles.dialogConfirmTextDestructive]}>
                  {confirmLabel}
                </Text>
              </PressScale>
            </View>
          </View>
        </TouchableOpacity>
      </KeyboardAvoidingView>
    </Modal>
  );
}
