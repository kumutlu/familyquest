import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NotificationPreferencesSection } from './NotificationPreferencesSection'

const { updateDocMock, docMock } = vi.hoisted(() => ({
  updateDocMock: vi.fn(async (_ref: unknown, data: Record<string, unknown>) => {
    // Reproduce Firestore JS SDK's strict rejection of `undefined` anywhere in payload!
    function assertNoUndefined(val: unknown, path: string): void {
      if (val === undefined) {
        throw new Error(
          `Function updateDoc() called with invalid data. Unsupported field value: undefined (found in field ${path})`,
        )
      }
      if (val && typeof val === 'object') {
        for (const k of Object.keys(val as Record<string, unknown>)) {
          assertNoUndefined((val as Record<string, unknown>)[k], path ? `${path}.${k}` : k)
        }
      }
    }
    assertNoUndefined(data, '')
  }),
  docMock: vi.fn((_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` })),
}))

vi.mock('firebase/firestore', () => ({
  doc: docMock,
  updateDoc: updateDocMock,
}))

vi.mock('../../lib/firebase', () => ({
  db: { __mockDb: true },
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}))

describe('NotificationPreferencesSection — Firestore serialization & weatherLocation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('saves cleanly when existing preferences are absent and both City and Postal area are empty', async () => {
    render(
      <NotificationPreferencesSection
        familyId="fam-1"
        currentUserRole="owner"
        existing={undefined}
      />,
    )

    // Enable master toggle while leaving City and Postal area completely untouched
    fireEvent.click(screen.getByRole('switch', { name: 'Notifications' }))
    fireEvent.click(screen.getByTestId('save-notification-prefs'))

    await waitFor(() => {
      expect(updateDocMock).toHaveBeenCalledTimes(1)
    })

    const [, payload] = updateDocMock.mock.calls[0] as [unknown, { notificationPreferences: Record<string, unknown> }]
    expect(payload.notificationPreferences.enabled).toBe(true)
    expect('weatherLocation' in payload.notificationPreferences).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent('Saved.')
  })

  it('saves partial weather location when only City is entered', async () => {
    render(
      <NotificationPreferencesSection
        familyId="fam-1"
        currentUserRole="parent"
        existing={{ enabled: true }}
      />,
    )

    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Nottingham' } })
    fireEvent.click(screen.getByTestId('save-notification-prefs'))

    await waitFor(() => {
      expect(updateDocMock).toHaveBeenCalledTimes(1)
    })

    const [, payload] = updateDocMock.mock.calls[0] as [unknown, { notificationPreferences: Record<string, any> }]
    expect(payload.notificationPreferences.weatherLocation).toEqual({
      countryCode: 'GB',
      timezone: 'Europe/London',
      city: 'Nottingham',
    })
    expect('postalArea' in payload.notificationPreferences.weatherLocation).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('saves partial weather location when only Postal area is entered', async () => {
    render(
      <NotificationPreferencesSection
        familyId="fam-1"
        currentUserRole="parent"
        existing={{ enabled: true }}
      />,
    )

    fireEvent.change(screen.getByLabelText('Postal area'), { target: { value: 'NG6' } })
    fireEvent.click(screen.getByTestId('save-notification-prefs'))

    await waitFor(() => {
      expect(updateDocMock).toHaveBeenCalledTimes(1)
    })

    const [, payload] = updateDocMock.mock.calls[0] as [unknown, { notificationPreferences: Record<string, any> }]
    expect(payload.notificationPreferences.weatherLocation).toEqual({
      countryCode: 'GB',
      timezone: 'Europe/London',
      postalArea: 'NG6',
    })
    expect('city' in payload.notificationPreferences.weatherLocation).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('saves completed weather location (City + Postal area) and preserves existing preferences when editing', async () => {
    render(
      <NotificationPreferencesSection
        familyId="fam-1"
        currentUserRole="owner"
        existing={{
          enabled: true,
          intensity: 'normal',
          quietHours: { start: '21:15', end: '07:30' },
          morningBrief: true,
          weather: true,
          questReminders: false,
          surgeAlerts: true,
          streakAlerts: false,
          familyProgress: true,
          seasonalEvents: false,
          weatherLocation: {
            countryCode: 'TR',
            timezone: 'Europe/Istanbul',
            city: 'Istanbul',
            postalArea: '34000',
          },
        }}
      />,
    )

    // Toggle intensity from normal -> low without touching weatherLocation
    fireEvent.click(screen.getByRole('radio', { name: 'low' }))
    fireEvent.click(screen.getByTestId('save-notification-prefs'))

    await waitFor(() => {
      expect(updateDocMock).toHaveBeenCalledTimes(1)
    })

    const [, payload] = updateDocMock.mock.calls[0] as [unknown, { notificationPreferences: Record<string, any> }]
    expect(payload.notificationPreferences).toEqual({
      enabled: true,
      intensity: 'low',
      quietHours: { start: '21:15', end: '07:30' },
      morningBrief: true,
      weather: true,
      questReminders: false,
      surgeAlerts: true,
      streakAlerts: false,
      familyProgress: true,
      seasonalEvents: false,
      weatherLocation: {
        countryCode: 'TR',
        timezone: 'Europe/Istanbul',
        city: 'Istanbul',
        postalArea: '34000',
      },
    })
  })

  it('clears a previously saved weatherLocation by omitting it when both City and Postal area are emptied, preserving other preferences', async () => {
    render(
      <NotificationPreferencesSection
        familyId="fam-1"
        currentUserRole="owner"
        existing={{
          enabled: true,
          intensity: 'low',
          quietHours: { start: '22:00', end: '07:00' },
          morningBrief: true,
          weather: true,
          questReminders: false,
          surgeAlerts: true,
          streakAlerts: true,
          familyProgress: false,
          seasonalEvents: true,
          weatherLocation: {
            countryCode: 'GB',
            timezone: 'Europe/London',
            city: 'Nottingham',
            postalArea: 'NG6',
          },
        }}
      />,
    )

    fireEvent.change(screen.getByLabelText('City'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Postal area'), { target: { value: '' } })
    fireEvent.click(screen.getByTestId('save-notification-prefs'))

    await waitFor(() => {
      expect(updateDocMock).toHaveBeenCalledTimes(1)
    })

    const [, payload] = updateDocMock.mock.calls[0] as [unknown, { notificationPreferences: Record<string, any> }]
    expect('weatherLocation' in payload.notificationPreferences).toBe(false)
    expect(payload.notificationPreferences).toEqual({
      enabled: true,
      intensity: 'low',
      quietHours: { start: '22:00', end: '07:00' },
      morningBrief: true,
      weather: true,
      questReminders: false,
      surgeAlerts: true,
      streakAlerts: true,
      familyProgress: false,
      seasonalEvents: true,
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
