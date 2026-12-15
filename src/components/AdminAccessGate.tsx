import React from 'react';
import { AuthUser } from '../types/platform';
import { UniversalLampLoginGate } from './UniversalLampLoginGate';

interface AdminAccessGateProps {
  currentUser: AuthUser | null;
  needsAdminSetup: boolean;
  ownerEmail?: string;
  onOpenSignIn?: (mode: 'login' | 'admin-claim') => void;
  onAuthenticated?: (user: AuthUser) => Promise<void> | void;
  onOpenUserPanel: () => void;
  onSwitchAccount?: () => Promise<void> | void;
  onBackToStorefront: () => void;
}

export const AdminAccessGate: React.FC<AdminAccessGateProps> = ({
  currentUser,
  needsAdminSetup,
  ownerEmail = 'ranagohan0@gmail.com',
  onAuthenticated,
  onOpenUserPanel,
  onSwitchAccount,
  onBackToStorefront,
}) => {
  return (
    <UniversalLampLoginGate
      currentUser={currentUser}
      needsAdminSetup={needsAdminSetup}
      ownerEmail={ownerEmail}
      requireStaff={true}
      onAuthenticated={onAuthenticated || (() => undefined)}
      onOpenUserPanel={onOpenUserPanel}
      onSwitchAccount={onSwitchAccount}
      onBackToStorefront={onBackToStorefront}
    />
  );
};
