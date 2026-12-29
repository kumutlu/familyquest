import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  pairSharedTablet: vi.fn(),
  getSharedTabletRoster: vi.fn(),
  unlockSharedTabletChild: vi.fn(),
  getSharedTabletChildTasks: vi.fn(),
  getSharedTabletChildRewards: vi.fn(),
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

  it('persists a valid private/Tailscale returnUrl, renders Home/Ana Ekran, and locks active child session before navigating back', async () => {
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );

    const onNavigateExternal = vi.fn();
    const expectedUrl = 'http://100.108.118.111:8787/';
    const { unmount } = render(
      <MemoryRouter initialEntries={[`/tablet?returnUrl=${encodeURIComponent(expectedUrl)}`]}>
        <SharedTabletPage onNavigateExternal={onNavigateExternal} />
      </MemoryRouter>,
    );

    const homeBtn = await screen.findByTestId('tablet-home-btn');
    expect(homeBtn).toHaveTextContent('Home');
    expect(localStorage.getItem('queki.sharedTabletReturnUrl.v1')).toBe(expectedUrl);

    // Switch to Turkish -> Ana Ekran
    fireEvent.click(screen.getByTestId('tablet-lang-toggle'));
    expect(homeBtn).toHaveTextContent('Ana Ekran');

    unmount();

    // Subsequent visit without query param still remembers safe returnUrl
    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage onNavigateExternal={onNavigateExternal} />
      </MemoryRouter>,
    );

    const persistedHomeBtn = await screen.findByTestId('tablet-home-btn');
    expect(persistedHomeBtn).toHaveTextContent('Ana Ekran');

    // Unlock a child session, then press Home -> MUST lock server session before returning
    fireEvent.click(await screen.findByTestId('tablet-avatar-c1'));
    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
    }
    await waitFor(() => expect(screen.getByTestId('tablet-tasks-view')).toBeInTheDocument());

    const callOrder: string[] = [];
    apiMocks.lockSharedTabletSession.mockImplementationOnce(async () => {
      callOrder.push('lock');
      return { locked: true };
    });
    onNavigateExternal.mockImplementationOnce(() => {
      callOrder.push('navigate');
    });

    fireEvent.click(persistedHomeBtn);
    await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledWith(expectedUrl));
    expect(apiMocks.lockSharedTabletSession).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['lock', 'navigate']);
  });

  it('rejects untrusted, javascript, and credentialed returnUrl values', async () => {
    const badUrls = [
      'https://evil.example/phish',
      'javascript:alert(1)',
      'http://user:pass@100.108.118.111:8787/',
    ];

    for (const bad of badUrls) {
      localStorage.clear();
      const { unmount } = render(
        <MemoryRouter initialEntries={[`/tablet?returnUrl=${encodeURIComponent(bad)}`]}>
          <SharedTabletPage />
        </MemoryRouter>,
      );

      expect(screen.queryByTestId('tablet-home-btn')).not.toBeInTheDocument();
      expect(localStorage.getItem('queki.sharedTabletReturnUrl.v1')).toBeNull();
      unmount();
    }
  });

  it('falls back to high-contrast initials when an avatar image fails to load', async () => {
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );
    apiMocks.getSharedTabletRoster.mockResolvedValueOnce({
      deviceId: 'dev-1',
      deviceLabel: 'Kitchen Tablet',
      familyName: 'Test Family',
      children: [
        { id: 'c1', displayName: 'Ali', avatarUrl: 'https://invalid.local/broken.png', hasPin: true },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    const img = await screen.findByAltText('AL');
    fireEvent.error(img);

    await waitFor(() => expect(screen.queryByAltText('AL')).not.toBeInTheDocument());
    expect(screen.getByTestId('tablet-avatar-fallback')).toHaveTextContent('AL');
  });

  it('displays and completes both shared and personal tasks together when legacy APIs are missing', async () => {
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );
    apiMocks.unlockSharedTabletChild.mockResolvedValueOnce({
      sessionToken: 'sess-token-12345678901234567890',
      idleTimeoutMs: 30_000,
      child: { id: 'c1', displayName: 'Ali', avatarUrl: null },
      tasks: [
        {
          id: 't-shared',
          title: 'Set the table',
          description: 'Shared family task',
          type: 'daily',
          pointsReward: 10,
          requiresApproval: true,
          status: 'pending',
          completionId: null,
          dueDate: null,
        },
        {
          id: 't-personal',
          title: 'Tidy your room',
          description: 'Personal task',
          type: 'daily',
          pointsReward: 15,
          requiresApproval: false,
          status: 'pending',
          completionId: null,
          dueDate: null,
        },
      ],
    });
    apiMocks.completeSharedTabletTask.mockResolvedValueOnce({
      completionId: 'comp-shared',
      status: 'pending_approval',
      requiresApproval: true,
      alreadyCompleted: false,
    });

    const origWakeLock = (navigator as unknown as { wakeLock?: unknown }).wakeLock;
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: undefined });

    try {
      const onNavigateExternal = vi.fn();
      render(
        <MemoryRouter initialEntries={['/tablet?returnUrl=http%3A%2F%2F100.108.118.111%3A8787%2F']}>
          <SharedTabletPage onNavigateExternal={onNavigateExternal} />
        </MemoryRouter>,
      );

      fireEvent.click(await screen.findByTestId('tablet-avatar-c1'));
      for (const d of ['1', '2', '3', '4']) {
        fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
      }

      await waitFor(() => expect(screen.getByTestId('tablet-tasks-view')).toBeInTheDocument());
      expect(screen.getByText('Set the table')).toBeInTheDocument();
      expect(screen.getByText('Tidy your room')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('tablet-complete-btn-t-shared'));
      await waitFor(() => expect(screen.getByText('Waiting for Parent Approval')).toBeInTheDocument());

      fireEvent.click(screen.getByTestId('tablet-home-btn'));
      await waitFor(() => expect(onNavigateExternal).toHaveBeenCalledWith('http://100.108.118.111:8787/'));
    } finally {
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: origWakeLock });
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: origMatchMedia });
    }
  });

  it('shows read-only Rewards tab in EN/TR with points, affordability, missing points, stock, pending badge, and broken image fallback', async () => {
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );
    apiMocks.unlockSharedTabletChild.mockResolvedValueOnce({
      sessionToken: 'sess-token-12345678901234567890',
      idleTimeoutMs: 30_000,
      availablePoints: 50,
      child: { id: 'c1', displayName: 'Ali', avatarUrl: null },
      tasks: [],
    });
    apiMocks.getSharedTabletChildRewards.mockResolvedValueOnce({
      idleTimeoutMs: 30_000,
      availablePoints: 50,
      child: { id: 'c1', displayName: 'Ali', avatarUrl: null },
      rewards: [
        {
          id: 'r-game',
          title: 'Extra Game Time',
          description: '30 minutes',
          cost: 40,
          icon: 'Gamepad2',
          imageUrl: 'https://invalid.local/broken-reward.png',
          inventory: null,
          availability: 'available',
          affordable: true,
          missingPoints: 0,
          hasPendingRequest: true,
          pendingRequestCount: 1,
        },
        {
          id: 'r-pizza',
          title: 'Pizza Night',
          description: null,
          cost: 100,
          icon: 'Pizza',
          imageUrl: null,
          inventory: 2,
          availability: 'available',
          affordable: false,
          missingPoints: 50,
          hasPendingRequest: false,
          pendingRequestCount: 0,
        },
        {
          id: 'r-oos',
          title: 'Movie Ticket',
          description: null,
          cost: 10,
          icon: 'Ticket',
          imageUrl: null,
          inventory: 0,
          availability: 'out_of_stock',
          affordable: false,
          missingPoints: 0,
          hasPendingRequest: false,
          pendingRequestCount: 0,
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByTestId('tablet-avatar-c1'));
    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
    }

    await waitFor(() => expect(screen.getByTestId('tablet-header-points')).toHaveTextContent('50 pts'));
    fireEvent.click(screen.getByTestId('tablet-tab-rewards'));
    await waitFor(() => expect(screen.getByTestId('tablet-rewards-grid')).toBeInTheDocument());

    expect(screen.getByTestId('tablet-rewards-points-value')).toHaveTextContent('50');
    expect(screen.getByText('Enough points!')).toBeInTheDocument();
    expect(screen.getByText('Need 50 more')).toBeInTheDocument();
    expect(screen.getByText('Out of stock')).toBeInTheDocument();
    expect(screen.getByTestId('tablet-reward-pending-r-game')).toHaveTextContent('Pending request');
    expect(screen.getByText('2 left')).toBeInTheDocument();
    // Strictly view-only: no redeem/spend/request button
    expect(screen.queryByTestId('reward-redeem')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /redeem|get it|talep|harca/i })).not.toBeInTheDocument();

    // Broken reward image falls back to icon
    const img = screen.getByAltText('Extra Game Time');
    fireEvent.error(img);
    await waitFor(() => expect(screen.getByTestId('tablet-reward-icon-r-game')).toBeInTheDocument());

    // Switch to Turkish
    fireEvent.click(screen.getByTestId('tablet-lang-toggle'));
    expect(screen.getByTestId('tablet-tab-tasks')).toHaveTextContent('Görevler');
    expect(screen.getByTestId('tablet-tab-rewards')).toHaveTextContent('Ödüller');
    expect(screen.getByText('Puanın yeterli!')).toBeInTheDocument();
    expect(screen.getByText('50 puan eksik')).toBeInTheDocument();
    expect(screen.getByText('Stokta yok')).toBeInTheDocument();
    expect(screen.getByTestId('tablet-reward-pending-r-game')).toHaveTextContent('Bekleyen talep');
  });

  it('shows empty state when there are no rewards and discards late reward responses after Done lock', async () => {
    localStorage.setItem(
      'queki.sharedTabletDevice.v1',
      JSON.stringify({
        deviceId: 'dev-1',
        deviceToken: 'device-token-12345678901234567890',
        deviceLabel: 'Kitchen Tablet',
        familyName: 'Test Family',
      }),
    );

    let resolveLateRewards!: (value: any) => void;
    const lateRewardsPromise = new Promise((resolve) => {
      resolveLateRewards = resolve;
    });

    apiMocks.getSharedTabletRoster.mockResolvedValue({
      deviceId: 'dev-1',
      deviceLabel: 'Kitchen Tablet',
      familyName: 'Test Family',
      children: [
        { id: 'c1', displayName: 'Ali', avatarUrl: null, hasPin: true },
        { id: 'c2', displayName: 'Ayşe', avatarUrl: null, hasPin: true },
      ],
    });
    apiMocks.unlockSharedTabletChild
      .mockResolvedValueOnce({
        sessionToken: 'sess-ali',
        idleTimeoutMs: 30_000,
        availablePoints: 50,
        child: { id: 'c1', displayName: 'Ali', avatarUrl: null },
        tasks: [],
      })
      .mockResolvedValueOnce({
        sessionToken: 'sess-ayse',
        idleTimeoutMs: 30_000,
        availablePoints: 120,
        child: { id: 'c2', displayName: 'Ayşe', avatarUrl: null },
        tasks: [],
      });
    apiMocks.getSharedTabletChildRewards
      .mockReturnValueOnce(lateRewardsPromise)
      .mockResolvedValueOnce({
        idleTimeoutMs: 30_000,
        availablePoints: 120,
        child: { id: 'c2', displayName: 'Ayşe', avatarUrl: null },
        rewards: [],
      });

    render(
      <MemoryRouter initialEntries={['/tablet']}>
        <SharedTabletPage />
      </MemoryRouter>,
    );

    // Child 1 unlocks and opens Rewards (request stays in flight)
    fireEvent.click(await screen.findByTestId('tablet-avatar-c1'));
    for (const d of ['1', '2', '3', '4']) {
      fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
    }
    await waitFor(() => expect(screen.getByTestId('tablet-tab-rewards')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('tablet-tab-rewards'));

    // Child 1 taps Done BEFORE rewards response arrives
    fireEvent.click(screen.getByTestId('tablet-done-btn'));
    await waitFor(() => expect(screen.getByTestId('tablet-roster-view')).toBeInTheDocument());

    // Child 2 unlocks and opens Rewards (empty state)
    fireEvent.click(await screen.findByTestId('tablet-avatar-c2'));
    for (const d of ['2', '2', '2', '2']) {
      fireEvent.click(screen.getByTestId(`tablet-pin-key-${d}`));
    }
    await waitFor(() => expect(screen.getByTestId('tablet-header-points')).toHaveTextContent('120 pts'));
    fireEvent.click(screen.getByTestId('tablet-tab-rewards'));
    await waitFor(() => expect(screen.getByTestId('tablet-rewards-empty')).toBeInTheDocument());

    // Now resolve Child 1's stale response -> MUST be discarded completely!
    await act(async () => {
      resolveLateRewards({
        idleTimeoutMs: 30_000,
        availablePoints: 50,
        child: { id: 'c1', displayName: 'Ali', avatarUrl: null },
        rewards: [
          {
            id: 'r-stale',
            title: 'Stale Ali Reward',
            description: null,
            cost: 10,
            icon: 'Gift',
            imageUrl: null,
            inventory: null,
            availability: 'available',
            affordable: true,
            missingPoints: 0,
            hasPendingRequest: true,
            pendingRequestCount: 1,
          },
        ],
      });
      await Promise.resolve();
    });

    expect(screen.queryByText('Stale Ali Reward')).not.toBeInTheDocument();
    expect(screen.getByTestId('tablet-rewards-points-value')).toHaveTextContent('120');
    expect(screen.getByTestId('tablet-rewards-empty')).toBeInTheDocument();
  });
});
