import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  pairSharedTablet: vi.fn(),
  getSharedTabletRoster: vi.fn(),
  unlockSharedTabletChild: vi.fn(),
  getSharedTabletChildTasks: vi.fn(),
  completeSharedTabletTask: vi.fn(),
  lockSharedTabletSession: vi.fn(),
}));

vi.mock('../lib/sharedTabletApi', async () => {
  const actual = await vi.importActual<typeof import('../lib/sharedTabletApi')>('../lib/sharedTabletApi');
  return {
    ...actual,
    ...apiMocks,
  };
});

import { SharedTabletPage } from './SharedTabletPage';

describe('SharedTabletPage (kitchen shared tablet mode)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    apiMocks.pairSharedTablet.mockResolvedValue({
      deviceId: 'dev-1',
      deviceToken: 'device-token-12345678901234567890',
      deviceLabel: 'Kitchen Tablet',
      familyName: 'Test Family',
    });
    apiMocks.getSharedTabletRoster.mockResolvedValue({
      deviceId: 'dev-1',
      deviceLabel: 'Kitchen Tablet',
      familyName: 'Test Family',
      children: [
        { id: 'c1', displayName: 'Ali', avatarUrl: null, hasPin: true },
        { id: 'c2', displayName: 'Ayşe', avatarUrl: null, hasPin: false },
      ],
    });
    apiMocks.unlockSharedTabletChild.mockResolvedValue({
      sessionToken: 'sess-token-12345678901234567890',
      idleTimeoutMs: 30_000,
      child: { id: 'c1', displayName: 'Ali', avatarUrl: null },
      tasks: [
        {
          id: 't1',
          title: 'Tidy your room',
          description: 'Put toys back in the basket',
          type: 'daily',
          pointsReward: 15,
          requiresApproval: true,
          status: 'pending',
          completionId: null,
          dueDate: null,
        },
      ],
    });
    apiMocks.completeSharedTabletTask.mockResolvedValue({
      completionId: 'comp-1',
      status: 'pending_approval',
      requiresApproval: true,
      alreadyCompleted: false,
    });
    apiMocks.lockSharedTabletSession.mockResolvedValue({ locked: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (document as { fullscreenElement?: Element | null }).fullscreenElement;
    delete (document.documentElement as { requestFullscreen?: unknown }).requestFullscreen;
    delete (document as { exitFullscreen?: unknown }).exitFullscreen;
  });

  it('defaults to English, pairs, unlocks with 4-digit PIN, marks task done, and locks on Done', async () => {
    render(
      <MemoryRouter initialEntries={['/tablet?pair=ABCD2345']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('tablet-pairing-view')).toBeInTheDocument();
    expect(screen.getByText('One-Time Pairing')).toBeInTheDocument();
    expect(screen.getByTestId('tablet-pair-code-input')).toHaveValue('ABCD2345');

    fireEvent.click(screen.getByTestId('tablet-pair-submit'));
    await waitFor(() => expect(screen.getByTestId('tablet-roster-view')).toBeInTheDocument());
    expect(screen.getByText("Who's signing in?")).toBeInTheDocument();

    fireEvent.click(await screen.findByTestId('tablet-avatar-c1'));
    expect(screen.getByTestId('tablet-pin-view')).toBeInTheDocument();

    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
    }

    await waitFor(() => expect(screen.getByTestId('tablet-tasks-view')).toBeInTheDocument());
    expect(screen.getByText('Tidy your room')).toBeInTheDocument();
    expect(screen.getByTestId('tablet-complete-btn-t1')).toHaveTextContent('Done!');

    fireEvent.click(screen.getByTestId('tablet-complete-btn-t1'));
    await waitFor(() => expect(screen.getByText('Waiting for Parent Approval')).toBeInTheDocument());
    expect(apiMocks.completeSharedTabletTask).toHaveBeenCalledWith(
      'device-token-12345678901234567890',
      'sess-token-12345678901234567890',
      't1',
    );

    // Ensure sessionToken is NEVER persisted in localStorage
    expect(JSON.stringify(localStorage)).not.toContain('sess-token');

    fireEvent.click(screen.getByTestId('tablet-done-btn'));
    await waitFor(() => expect(screen.getByTestId('tablet-roster-view')).toBeInTheDocument());
    expect(apiMocks.lockSharedTabletSession).toHaveBeenCalledTimes(1);
  });

  it('switches to Turkish via language toggle and persists the choice', async () => {
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );

    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Who's signing in?")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('tablet-lang-toggle'));
    expect(screen.getByText('Kim giriş yapıyor?')).toBeInTheDocument();
    expect(localStorage.getItem('queki.sharedTabletLang.v1')).toBe('tr');

    fireEvent.click(await screen.findByTestId('tablet-avatar-c1'));
    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
    }
    await waitFor(() => expect(screen.getByTestId('tablet-complete-btn-t1')).toHaveTextContent('Yaptım'));
    expect(screen.getByTestId('tablet-done-btn')).toHaveTextContent('Bitti');
  });

  it('auto-locks and returns to shared avatar roster after 30 seconds of inactivity', async () => {
    vi.useFakeTimers();
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );

    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('tablet-avatar-c1')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('tablet-avatar-c1'));
    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
    }

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('tablet-tasks-view')).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(31_000);
      await Promise.resolve();
    });

    expect(screen.getByTestId('tablet-roster-view')).toBeInTheDocument();
    expect(apiMocks.lockSharedTabletSession).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('tablet-notice')).toHaveTextContent(/30 seconds/);
  });

  it('toggles fullscreen in EN/TR, respects explicit exit, and skips auto-fullscreen on pairing inputs', async () => {
    let fsEl: Element | null = null;
    const requestFullscreen = vi.fn(async () => {
      fsEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    const exitFullscreen = vi.fn(async () => {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fsEl,
    });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      value: exitFullscreen,
    });

    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    const toggle = screen.getByTestId('tablet-fullscreen-toggle');
    expect(toggle).toHaveTextContent('Fullscreen');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    // Tapping inside pairing input must NOT trigger fullscreen
    fireEvent.click(screen.getByTestId('tablet-pair-code-input'));
    expect(requestFullscreen).not.toHaveBeenCalled();

    // Switching language updates fullscreen button label
    fireEvent.click(screen.getByTestId('tablet-lang-toggle'));
    await waitFor(() => expect(requestFullscreen).toHaveBeenCalledTimes(1));
    expect(toggle).toHaveTextContent('Çık');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    // Explicit exit prevents auto-re-entry on subsequent container taps
    fireEvent.click(toggle);
    await waitFor(() => expect(exitFullscreen).toHaveBeenCalledTimes(1));
    expect(toggle).toHaveTextContent('Tam Ekran');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('shared-tablet-page'));
    expect(requestFullscreen).toHaveBeenCalledTimes(1);

    // Explicit button click re-enters fullscreen
    fireEvent.click(toggle);
    await waitFor(() => expect(requestFullscreen).toHaveBeenCalledTimes(2));
    expect(toggle).toHaveTextContent('Çık');
  });

  it('automatically enters fullscreen on first non-input interaction', async () => {
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );

    const requestFullscreen = vi.fn(async () => {});
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => null,
    });
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });

    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    const avatar = await screen.findByTestId('tablet-avatar-c1');
    fireEvent.click(avatar);
    await waitFor(() => expect(requestFullscreen).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('tablet-pin-view')).toBeInTheDocument();
  });
});
