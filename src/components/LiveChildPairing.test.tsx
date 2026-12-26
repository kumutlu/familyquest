import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LiveChildPairing } from './LiveChildPairing';
import { pairingToken } from './ChildPairCamera';

const mocks = vi.hoisted(() => ({ approve: vi.fn(), reject: vi.fn() }));
vi.mock('../lib/childQrOnboardingApi', () => ({
  approveChildQrJoinRequest: mocks.approve, rejectChildQrJoinRequest: mocks.reject,
}));
vi.mock('../store/useStore', () => ({
  useStore: (select: (state: unknown) => unknown) => select({
    currentUser: { familyId: 'home' },
    childQrJoinRequests: [
      { familyId: 'home', targetChildId: 'one', qrSessionId: 'session', requestId: 'idABC234', status: 'pending', requesterDeviceLabel: 'iPhone' },
    ],
  }),
}));
function show(sessionId = 'session', childId = 'one') {
  render(<LiveChildPairing sessionId={sessionId} childId={childId} name="One" onClose={vi.fn()}>QR</LiveChildPairing>);
}
describe('Parent device confirmation', () => {
  it('never prompts for another child or session', () => {
    show('session', 'two');
    show('older');
    expect(screen.queryByText('Approve')).toBeNull();
  });
  it('shows the same short code and waits for explicit approval', async () => {
    show();
    expect(screen.getByText('ABC234')).toBeInTheDocument();
    expect(mocks.approve).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Approve'));
    await screen.findByText('Device approved.');
    expect(mocks.approve).toHaveBeenCalledWith('home', 'idABC234', 'one');
  });
  it('rejects without binding', async () => {
    show();
    fireEvent.click(screen.getByText('Reject'));
    await screen.findByText('Request rejected.');
    expect(mocks.reject).toHaveBeenCalledWith('home', 'idABC234');
  });
  it('accepts only local Queki camera links', () => {
    const token = 'a'.repeat(64);
    const path = '/join-qr?token=' + token;
    expect(pairingToken(location.origin + path)).toBe(token);
    expect(pairingToken('https://example.org' + path)).toBeNull();
    expect(pairingToken(location.origin + path + 'XYZ')).toBeNull();
  });
});
