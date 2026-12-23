import React from 'react';
import type { ConfirmCopy } from '../services/obsPanel';
import { ConfirmSheet } from './ConfirmSheet';

type Props = {
  /** The copy to show, or null while the sheet is closed. */
  copy: ConfirmCopy | null;
  onCancel: () => void;
  onConfirm: () => void;
};

/** Asks before OBS starts or ends a stream, because other people see it happen. */
export const ObsConfirmSheet = ({ copy, onCancel, onConfirm }: Props) => (
  <ConfirmSheet
    visible={copy !== null}
    icon="radio"
    title={copy?.title ?? ''}
    body={copy?.body ?? ''}
    confirmLabel={copy?.confirmLabel ?? ''}
    tone={copy?.tone ?? 'default'}
    onCancel={onCancel}
    onConfirm={onConfirm}
  />
);
