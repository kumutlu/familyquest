import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  approve: vi.fn(),
  reject: vi.fn(),
  state: {
    currentUser: { id: 'mum', familyId: 'home', role: 'owner' },
    familyMembers: [{ id: 'efe', displayName: 'Efe', role: 'child', isManaged: true }],
    childQrJoinRequests: [] as any[],
  },
}));

vi.mock('../lib/childQrOnboardingApi', () => ({
  approveChildQrJoinRequest: (...args: any[]) => mocks.approve(...args),
  rejectChildQrJoinRequest: (...args: any[]) => mocks.reject(...args),
}));

vi.mock('../store/useStore', () => ({
  useStore: (select: (s: unknown) => unknown) => select(mocks.state),
}));

vi.mock('../lib/activePairingSession', () => ({
  useIsPairingSessionActive: (sid?: string) => sid === 'active-modal-session',
}));

import { GlobalChildPairingPrompt } from './GlobalChildPairingPrompt';
import { isTargetNotInFamilyError, mapMemberLifecycleErrorKey } from '../lib/memberLifecycleApi';
import { isActiveMember } from '../lib/roles';

describe('GlobalChildPairingPrompt', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.state = {
      currentUser: { id: 'mum', familyId: 'home', role: 'owner' },
      familyMembers: [{ id: 'efe', displayName: 'Efe', role: 'child', isManaged: true }],
      childQrJoinRequests: [
        {
          id: 'req-123456',
          requestId: 'req-123456',
          qrSessionId: 'bg-session',
          familyId: 'home',
          intent: 'existing_child_device_bind',
          targetChildId: 'efe',
          status: 'pending',
          requesterDeviceLabel: 'iPhone',
          expiresAtMs: Date.now() + 60_000,
        },
      ],
    };
  });

  it('shows device-specific approval prompt with matching verification code without reload', async () => {
    mocks.approve.mockResolvedValue({ status: 'approved' });
    render(
      <MemoryRouter initialEntries={['/']}>
        <GlobalChildPairingPrompt />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('global-child-pairing-prompt')).toBeInTheDocument();
    expect(screen.getByText(/Allow this iPhone to access Efe/i)).toBeInTheDocument();
    expect(screen.getByText('123456')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('global-pairing-approve-button'));
    await waitFor(() => {
      expect(mocks.approve).toHaveBeenCalledWith('home', 'req-123456', 'efe');
    });
  });

  it('hides prompt when on /review, when modal already owns session, or when target child is archived/deleted', () => {
    const { rerender } = render(
      <MemoryRouter initialEntries={['/review']}>
        <GlobalChildPairingPrompt />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('global-child-pairing-prompt')).toBeNull();

    mocks.state.childQrJoinRequests[0].qrSessionId = 'active-modal-session';
    rerender(
      <MemoryRouter initialEntries={['/']}>
        <GlobalChildPairingPrompt />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('global-child-pairing-prompt')).toBeNull();

    mocks.state.childQrJoinRequests[0].qrSessionId = 'bg-session';
    mocks.state.familyMembers = [{ id: 'efe', displayName: 'Efe', role: 'child', isManaged: true, lifecycle: 'archived' } as any];
    rerender(
      <MemoryRouter initialEntries={['/']}>
        <GlobalChildPairingPrompt />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('global-child-pairing-prompt')).toBeNull();
  });

  it('maps TARGET_NOT_IN_FAMILY without exposing raw codes and filters inactive members', () => {
    expect(isTargetNotInFamilyError({ message: 'functions/not-found: TARGET_NOT_IN_FAMILY' })).toBe(true);
    expect(mapMemberLifecycleErrorKey({ message: 'TARGET_NOT_IN_FAMILY' })).toBe(
      'settings:familySettings.lifecycleErrors.targetNotInFamily',
    );
    expect(mapMemberLifecycleErrorKey({ message: 'WEIRD_INTERNAL_XYZ' })).toBe(
      'settings:familySettings.lifecycleErrors.generic',
    );
    expect(isActiveMember({ id: 'a' })).toBe(true);
    expect(isActiveMember({ id: 'a', lifecycle: 'archived' })).toBe(false);
    expect(isActiveMember({ id: 'a', lifecycle: 'removed' })).toBe(false);
    expect(isActiveMember({ id: 'a', status: 'deleted' })).toBe(false);
    expect(isActiveMember({ id: 'a', disabled: true })).toBe(false);
  });
});
