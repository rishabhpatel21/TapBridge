import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LauncherCategory, LauncherItem, LauncherKind, IconSpec } from '../types/launcher';
import { DEFAULT_CATEGORY, itemCategory } from '../services/launcherCategories';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { Icon } from './Icon';
import { IconPicker } from './IconPicker';
import { createId } from '../utils/id';
import { buildWebsiteIcon } from '../utils/website';
import { POPULAR_SITES } from '../services/popularSites';
import { normalizeWebsiteTarget } from '../services/websiteTarget';
import { useConnectionContext } from '../state/ConnectionContext';
import { AppPickerModal } from './AppPickerModal';
import { useLauncherItemsContext } from '../state/LauncherItemsContext';

const SHEET_MAX_HEIGHT = '92%';

const defaultIcon: IconSpec = { set: 'Ionicons', name: 'apps', color: '#7fe5ff' };
const defaultWebsiteIcon: IconSpec = { set: 'Ionicons', name: 'globe-outline', color: '#7fe5ff' };

type Props = {
  visible: boolean;
  initialItem?: LauncherItem;
  onClose: () => void;
  onSave: (item: LauncherItem) => void;
  onDelete?: (item: LauncherItem) => void;
};

export const AddEditModal = ({ visible, initialItem, onClose, onSave, onDelete }: Props) => {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<LauncherKind>('app');
  const [category, setCategory] = useState<LauncherCategory>(DEFAULT_CATEGORY);
  const [target, setTarget] = useState('');
  const [icon, setIcon] = useState<IconSpec>(defaultIcon);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [showAppPicker, setShowAppPicker] = useState(false);
  const [iconTouched, setIconTouched] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { status, apps, appsLoading, iconsLoading, iconsTotal, appsError, requestApps } =
    useConnectionContext();
  const { groups } = useLauncherItemsContext();

  useEffect(() => {
    if (initialItem) {
      setName(initialItem.name);
      setKind(initialItem.kind);
      setCategory(itemCategory(initialItem, groups));
      setTarget(initialItem.target);
      setIcon(initialItem.icon ?? defaultIcon);
      if ('uri' in initialItem.icon && initialItem.icon.auto) {
        setIconTouched(false);
      } else {
        setIconTouched(true);
      }
    } else {
      setName('');
      setKind('app');
      setCategory(DEFAULT_CATEGORY);
      setTarget('');
      setIcon(defaultIcon);
      setIconTouched(false);
    }
    setTargetError(null);
  }, [initialItem, visible]);

  const title = useMemo(() => (initialItem ? 'Edit tile' : 'New shortcut'), [initialItem]);

  const handleSave = () => {
    const trimmedName = name.trim() || 'Untitled';
    let trimmedTarget = target.trim();
    if (kind === 'website') {
      const checked = normalizeWebsiteTarget(trimmedTarget);
      if (!checked.ok) {
        setTargetError(checked.error);
        return;
      }
      trimmedTarget = checked.url;
    }
    let nextIcon = icon;
    if (kind === 'website' && !iconTouched) {
      nextIcon = buildWebsiteIcon(trimmedTarget) ?? defaultWebsiteIcon;
    }
    const item: LauncherItem = {
      id: initialItem?.id ?? createId(),
      name: trimmedName,
      kind,
      target: trimmedTarget,
      icon: nextIcon,
      category
    };
    onSave(item);
    onClose();
  };

  const handlePickSite = (site: { name: string; url: string }) => {
    setTarget(site.url);
    setTargetError(null);
    if (!name.trim()) setName(site.name);
    if (!iconTouched) setIcon(buildWebsiteIcon(site.url) ?? defaultWebsiteIcon);
  };

  const handleSelectApp = (app: {
    id: string;
    name: string;
    target: string;
    icon?: { dataUri?: string };
  }) => {
    const iconSpec: IconSpec =
      app.icon?.dataUri && app.icon.dataUri.length > 0
        ? { type: 'image', uri: app.icon.dataUri }
        : defaultIcon;

    onSave({
      id: app.id,
      name: app.name,
      kind: 'app',
      target: app.target,
      icon: iconSpec,
      category
    });
    setShowAppPicker(false);
    onClose();
  };

  useEffect(() => {
    if (kind !== 'website') return;
    if (iconTouched) return;
    const auto = buildWebsiteIcon(target);
    if (auto) {
      setIcon(auto);
    } else {
      setIcon(defaultWebsiteIcon);
    }
  }, [kind, target, iconTouched]);

  return (
    <Modal visible={visible} transparent animationType="slide">
      {/* Padding on both platforms: Android runs edge-to-edge, so the OS no longer resizes the window. */}
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.sheetContent}
          >
            <View style={styles.header}>
              <Text style={styles.title}>{title}</Text>
              <Pressable onPress={onClose} accessibilityLabel="Close">
                <Ionicons name="close" size={20} color={colors.textPrimary} />
              </Pressable>
            </View>

            <View style={styles.nameRow}>
              <Pressable
                style={styles.bigIcon}
                onPress={() => setShowIconPicker(true)}
                accessibilityLabel="Choose icon"
              >
                <Icon icon={icon} size={28} />
              </Pressable>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Brave Browser"
                placeholderTextColor={colors.textSecondary}
                style={[styles.input, styles.nameInput]}
              />
            </View>

            <View style={styles.formRow}>
              <Text style={styles.label}>Tab</Text>
              <View style={styles.segmented}>
                {groups.map(({ id, name: label }) => (
                  <Pressable
                    key={id}
                    style={[styles.segment, category === id && styles.segmentActive]}
                    onPress={() => setCategory(id)}
                  >
                    <Text style={[styles.segmentText, category === id && styles.segmentTextActive]}>
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.formRow}>
              <Text style={styles.label}>Type</Text>
              <View style={styles.segmented}>
                {(['app', 'website'] as LauncherKind[]).map((value) => (
                  <Pressable
                    key={value}
                    style={[styles.segment, kind === value && styles.segmentActive]}
                    onPress={() => {
                      setKind(value);
                      if (value === 'website' && !iconTouched) {
                        setIcon(defaultWebsiteIcon);
                      }
                      if (value === 'app' && !iconTouched) {
                        setIcon(defaultIcon);
                      }
                    }}
                  >
                    <View style={styles.segmentContent}>
                      <Ionicons
                        name={value === 'app' ? 'apps' : 'globe-outline'}
                        size={16}
                        color={kind === value ? colors.textPrimary : colors.textSecondary}
                      />
                      <Text
                        style={[styles.segmentText, kind === value && styles.segmentTextActive]}
                      >
                        {value === 'app' ? 'App' : 'Website'}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>

            {!initialItem && kind === 'app' ? (
              <View style={styles.formRow}>
                <Text style={styles.label}>Installed Apps</Text>
                {status === 'connected' ? (
                  <Pressable
                    style={styles.iconSelect}
                    onPress={() => {
                      requestApps(true);
                      setShowAppPicker(true);
                    }}
                  >
                    <Ionicons name="desktop-outline" size={18} color={colors.textPrimary} />
                    <Text style={styles.iconText}>Browse on PC</Text>
                  </Pressable>
                ) : (
                  <Text style={styles.helper}>Connect to your PC to browse installed apps.</Text>
                )}
              </View>
            ) : null}

            {kind === 'website' && !initialItem ? (
              <View style={styles.formRow}>
                <Text style={styles.label}>Popular sites</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  {POPULAR_SITES.map((site) => (
                    <Pressable
                      key={site.id}
                      style={[styles.siteChip, target === site.url && styles.segmentActive]}
                      onPress={() => handlePickSite(site)}
                      accessibilityRole="button"
                      accessibilityLabel={`Use ${site.name}`}
                    >
                      <Text style={styles.segmentText}>{site.name}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.formRow}>
              <Text style={styles.label}>
                {kind === 'app' ? 'Command / Path' : 'Website address'}
              </Text>
              <TextInput
                value={target}
                onChangeText={(value) => {
                  setTarget(value);
                  setTargetError(null);
                }}
                placeholder={kind === 'app' ? 'C:/Program Files/App/app.exe' : 'example.com'}
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType={kind === 'website' ? 'url' : 'default'}
                style={styles.input}
              />
              {targetError ? <Text style={styles.errorText}>{targetError}</Text> : null}
            </View>

            <View style={styles.formRow}>
              <Text style={styles.label}>Icon</Text>
              <Pressable style={styles.iconSelect} onPress={() => setShowIconPicker(true)}>
                <View style={styles.iconPreview}>
                  <Icon icon={icon} size={22} />
                </View>
                <Text style={styles.iconText}>Choose icon</Text>
              </Pressable>
            </View>

            <Pressable style={styles.saveButton} onPress={handleSave}>
              <Text style={styles.saveText}>{initialItem ? 'Save changes' : 'Add shortcut'}</Text>
            </Pressable>
            {initialItem && onDelete ? (
              <Pressable style={styles.removeButton} onPress={() => onDelete(initialItem)}>
                <Text style={styles.removeText}>Remove from home screen</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <IconPicker
        visible={showIconPicker}
        onClose={() => setShowIconPicker(false)}
        onSelect={(nextIcon) => {
          setIconTouched(true);
          setIcon(nextIcon);
        }}
      />
      <AppPickerModal
        visible={showAppPicker}
        apps={apps}
        loading={appsLoading}
        iconsLoading={iconsLoading}
        iconsTotal={iconsTotal}
        error={appsError}
        onClose={() => setShowAppPicker(false)}
        onRefresh={() => requestApps(true, true)}
        onSelect={handleSelectApp}
      />
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.5)',
      justifyContent: 'flex-end'
    },
    sheet: {
      backgroundColor: colors.panel,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      maxHeight: SHEET_MAX_HEIGHT
    },
    sheetContent: {
      paddingBottom: spacing.lg
    },
    handle: {
      alignSelf: 'center',
      width: 48,
      height: 5,
      borderRadius: radius.pill,
      backgroundColor: colors.outline,
      marginBottom: spacing.md
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.md
    },
    title: {
      ...typography.title,
      color: colors.textPrimary
    },
    formRow: {
      marginBottom: spacing.md
    },
    label: {
      ...typography.caption,
      color: colors.textSecondary,
      marginBottom: 8,
      textTransform: 'uppercase'
    },
    input: {
      ...typography.body,
      height: 48,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.glass,
      paddingHorizontal: spacing.md,
      color: colors.textPrimary
    },
    segmented: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      backgroundColor: colors.glass,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      overflow: 'hidden'
    },
    segment: {
      flexGrow: 1,
      flexBasis: '30%',
      paddingVertical: 10,
      alignItems: 'center'
    },
    segmentContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6
    },
    segmentActive: {
      backgroundColor: colors.glassStrong
    },
    segmentText: {
      ...typography.body,
      color: colors.textSecondary
    },
    segmentTextActive: {
      color: colors.textPrimary
    },
    iconSelect: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.sm,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.glass,
      gap: spacing.sm
    },
    iconPreview: {
      height: 36,
      width: 36,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassStrong,
      marginRight: spacing.sm
    },
    iconText: {
      ...typography.body,
      color: colors.textPrimary
    },
    siteChip: {
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      marginRight: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass
    },
    errorText: {
      ...typography.caption,
      color: colors.danger
    },
    helper: {
      ...typography.caption,
      color: colors.textSecondary
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.md
    },
    bigIcon: {
      height: 64,
      width: 64,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassStrong,
      borderWidth: 1,
      borderColor: colors.outline
    },
    nameInput: {
      flex: 1
    },
    saveButton: {
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      marginTop: spacing.sm
    },
    saveText: {
      ...typography.subtitle,
      color: colors.onAccent
    },
    removeButton: {
      alignItems: 'center',
      paddingVertical: spacing.md
    },
    removeText: {
      ...typography.subtitle,
      color: colors.danger
    }
  });
