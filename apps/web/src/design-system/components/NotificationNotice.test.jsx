import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { NotificationNotice, readNotificationPermission } from './NotificationNotice.jsx';

afterEach(() => {
  cleanup();
});

describe('NotificationNotice', () => {
  it('shows the default copy and a secondary turn on button', () => {
    render(<NotificationNotice permission="default" activeAlertCount={1} onTurnOn={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Get pinged when it shows up' })).toBeInTheDocument();
    expect(
      screen.getByText('Turn on notifications so we can tell you the moment a match appears.')
    ).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Turn on' });
    expect(button).toHaveClass('ds-button-secondary');
    expect(button).not.toHaveClass('ds-button-primary');
  });

  it('shows the denied copy without a button', () => {
    render(<NotificationNotice permission="denied" activeAlertCount={1} />);
    expect(screen.getByRole('heading', { name: 'Notifications are blocked' })).toBeInTheDocument();
    expect(
      screen.getByText("Allow them in your browser's site settings, then come back.")
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('explains when the browser cannot send notifications', () => {
    render(<NotificationNotice permission="unsupported" activeAlertCount={1} />);
    expect(screen.getByRole('heading', { name: "This browser can't send notifications." })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('renders nothing on Alerts when permission is granted', () => {
    const { container } = render(<NotificationNotice permission="granted" activeAlertCount={2} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when there are no active alerts', () => {
    const { container } = render(<NotificationNotice permission="default" activeAlertCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('disables the settings switch and repeats the denied text under it', () => {
    render(
      <NotificationNotice placement="settings" permission="denied" enabled onEnabledChange={() => {}} />
    );
    expect(screen.getByRole('switch', { name: 'Notifications are blocked' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(
      screen.getByText("Allow them in your browser's site settings, then come back.")
    ).toBeInTheDocument();
  });

  it('leaves the settings switch on when permission is granted', () => {
    render(<NotificationNotice placement="settings" permission="granted" enabled onEnabledChange={() => {}} />);
    expect(screen.getByRole('switch', { name: 'Notifications' })).toBeChecked();
    expect(screen.queryByText(/Get pinged/)).not.toBeInTheDocument();
  });
});

describe('readNotificationPermission', () => {
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1';

  it('asks for the home screen when iOS is not installed', () => {
    const nav = { userAgent: iphone, standalone: false, maxTouchPoints: 5 };
    const win = { matchMedia: () => ({ matches: false }) };
    expect(readNotificationPermission(nav, win)).toBe('ios');
  });

  it('reads the real permission once the iOS app is installed', () => {
    const nav = { userAgent: iphone, standalone: true, maxTouchPoints: 5, serviceWorker: {} };
    const win = {
      matchMedia: () => ({ matches: true }),
      Notification: { permission: 'granted' },
      PushManager: function PushManager() {}
    };
    expect(readNotificationPermission(nav, win)).toBe('granted');
  });

  it('is unsupported when push or the service worker is missing', () => {
    const nav = { userAgent: 'Mozilla/5.0', platform: 'Linux', maxTouchPoints: 0 };
    const win = { Notification: { permission: 'default' }, matchMedia: () => ({ matches: false }) };
    expect(readNotificationPermission(nav, win)).toBe('unsupported');
  });
});
