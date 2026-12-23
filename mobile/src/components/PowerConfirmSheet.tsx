import React from 'react';
import { powerConfirmCopy } from '../services/systemActions';
import { ConfirmSheet } from './ConfirmSheet';

type PowerAction = 'system.lock' | 'system.sleep';

type Props = {
  action: PowerAction | null;
  pcName: string;
  onCancel: () => void;
  onConfirm: (action: PowerAction) => void;
};

export const PowerConfirmSheet = ({ action, pcName, onCancel, onConfirm }: Props) => {
  const copy = action ? powerConfirmCopy(action, pcName) : null;
  return (
    <ConfirmSheet
      visible={action !== null}
      icon={action === 'system.lock' ? 'lock-closed' : 'moon'}
      title={copy?.title ?? ''}
      body={copy?.body ?? ''}
      confirmLabel={copy?.confirmLabel ?? ''}
      onCancel={onCancel}
      onConfirm={() => action && onConfirm(action)}
    />
  );
};
