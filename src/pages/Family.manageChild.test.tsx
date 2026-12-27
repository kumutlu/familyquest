import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Family } from './Family';
import { useStore } from '../store/useStore';
import i18n from '../i18n/config';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';

vi.mock('../store/useStore', () => ({
  useStore: vi.fn(),
}));

vi.mock('../lib/api', () => ({
  createChallenge: vi.fn().mockResolvedValue({}),
  claimChallenge: vi.fn().mockResolvedValue({}),
}));

vi.mock('../components/bulletin/FamilyBulletin', () => ({
  FamilyBulletin: () => null,
}));

vi.mock('../components/family/ManageChildDialog', () => ({
  ManageChildDialog: ({ member, onClose }: any) => (
    <div data-testid="manage-child-dialog" data-child-id={member.id}>
      <span>Managing {member.displayName}</span>
      <button onClick={onClose}>Close Dialog</button>
    </div>
  ),
}));

describe('Family Page Manage Child Integration', () => {
  const mockParentUser = {
    id: 'parent-1',
    familyId: 'family-1',
    displayName: 'Super Parent',
    role: 'owner',
  };

  const mockChildUser = {
    id: 'child-1',
    familyId: 'family-1',
    displayName: 'Little Explorer',
    role: 'child',
    level: 2,
    lifetimeXP: 180,
    isManaged: true,
  };

  beforeEach(async () => {
    await i18n.loadNamespaces(['family', 'familyWorld', 'common']);
    await i18n.changeLanguage('en');
    vi.clearAllMocks();
    (useStore as any).mockReturnValue({
      loading: false,
      currentUser: mockParentUser,
      familyMembers: [mockParentUser, mockChildUser],
      tasks: [],
      taskCompletions: [],
      challenges: [],
      gamificationSummaries: [],
      walletTransactions: [],
      childWallets: [],
    });
  });

  it('opens the selected child QR directly from the bottom sheet', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><Family /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: /View Little Explorer/i }));
    await user.click(screen.getByRole('button', { name: 'Connect with QR' }));
    expect(screen.getByTestId('profile-qr')).toHaveTextContent('existing_child_device_bind/Little Explorer/child-1');
    expect(screen.queryByTestId('manage-child-dialog')).toBeNull();
  });

  it.each([
    { isManaged: false },
    { hasLogin: true, loginEnabled: false },
  ])('does not offer an invalid QR from either entry for %o', async flags => {
    const user = userEvent.setup();
    const store = (useStore as any)();
    (useStore as any).mockReturnValue({ ...store, familyMembers: [mockParentUser, { ...mockChildUser, ...flags }] });
    render(<MemoryRouter><Family /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: /View Little Explorer/i }));
    expect(screen.getByRole('button', { name: /Manage child/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /QR/i })).toBeNull();
  });

  it('clicking child avatar opens MemberDetailSheet and tapping Manage Member opens ManageChildDialog without navigating away', async () => {
    const user = userEvent.setup();
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/family']}>
          <Family />
        </MemoryRouter>,
      );
    });

    // Click child in family world
    const childButton = await screen.findByRole('button', { name: /View Little Explorer/i });
    await user.click(childButton);

    // MemberDetailSheet opens
    const manageButton = screen.getByRole('button', { name: /Manage child/i });
    expect(manageButton).toBeInTheDocument();

    await user.click(manageButton);

    // ManageChildDialog opens directly with the child
    const dialog = screen.getByTestId('manage-child-dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute('data-child-id', 'child-1');
  });
});

vi.mock('../components/ConnectChildDeviceQrModal', () => ({
  ConnectChildDeviceQrModal: ({ targetChildId, targetChildName, intent }: any) =>
    <div data-testid="profile-qr">{intent}/{targetChildName}/{targetChildId}</div>,
}));

it('targets Nimbus only, excluding archived siblings', async () => {
  const user = userEvent.setup();
  const currentUser = { id: 'p', role: 'parent', familyId: 'f', displayName: 'Deniz' };
  const child = { id: 'n', familyId: 'f', displayName: 'Nimbus', role: 'child', isManaged: true };
  (useStore as any).mockReturnValue({ loading: false, currentUser,
    familyMembers: [currentUser, { ...child, id: 'b', displayName: 'Other' }, child,
      { ...child, id: 'old', displayName: 'Old', lifecycle: 'archived' }],
    tasks: [], taskCompletions: [], challenges: [], gamificationSummaries: [], walletTransactions: [], childWallets: [] });
  render(<MemoryRouter><Family /></MemoryRouter>);
  expect(screen.queryByText('Show QR code for Old')).toBeNull();
  await user.click(await screen.findByText('Show QR code for Nimbus'));
  expect(screen.getByTestId('profile-qr')).toHaveTextContent('existing_child_device_bind/Nimbus/n');
});
