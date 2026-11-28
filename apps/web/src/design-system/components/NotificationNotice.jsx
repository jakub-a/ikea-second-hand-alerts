import { Button } from './Button.jsx';
import { Switch } from './Switch.jsx';
import './components.css';

export const noticeCopy = {
  default: {
    title: 'Get pinged when it shows up',
    body: 'Turn on notifications so we can tell you the moment a match appears.',
    action: 'Turn on'
  },
  denied: {
    title: 'Notifications are blocked',
    body: "Allow them in your browser's site settings, then come back."
  },
  unsupported: {
    title: "This browser can't send notifications."
  },
  ios: {
    title: 'Add this app to your Home Screen to get notifications.'
  },
  granted: {
    title: 'Notifications'
  }
};

function isIosUserAgent(nav) {
  const ua = nav?.userAgent || '';
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  return nav?.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1;
}

function isStandalone(nav, win) {
  if (nav?.standalone === true) return true;
  if (typeof win?.matchMedia !== 'function') return false;
  try {
    return win.matchMedia('(display-mode: standalone)').matches === true;
  } catch (err) {
    return false;
  }
}

export function readNotificationPermission(nav = navigator, win = window) {
  if (isIosUserAgent(nav) && !isStandalone(nav, win)) return 'ios';
  const hasNotification = typeof win?.Notification !== 'undefined';
  const hasPush = typeof win?.PushManager !== 'undefined';
  const hasServiceWorker = Boolean(nav && 'serviceWorker' in nav);
  if (!hasNotification || !hasPush || !hasServiceWorker) return 'unsupported';
  return win.Notification.permission || 'default';
}

function switchBlocked(permission) {
  return permission === 'denied' || permission === 'unsupported' || permission === 'ios';
}

export function NotificationNotice({
  permission,
  placement = 'alerts',
  activeAlertCount = 0,
  enabled = false,
  onEnabledChange,
  onTurnOn
}) {
  const copy = noticeCopy[permission] || noticeCopy.unsupported;

  if (placement === 'alerts') {
    if (activeAlertCount < 1 || permission === 'granted') return null;
    return (
      <section className="notice">
        <h2 className="notice-title">{copy.title}</h2>
        {copy.body ? <p className="notice-body">{copy.body}</p> : null}
        {copy.action ? (
          <Button variant="secondary" onClick={onTurnOn}>
            {copy.action}
          </Button>
        ) : null}
      </section>
    );
  }

  const settingsCopy = permission === 'granted' ? noticeCopy.granted : copy;
  return (
    <section className="settings-section">
      <div className="settings-row">
        <h3>{settingsCopy.title}</h3>
        <Switch
          checked={Boolean(enabled)}
          disabled={switchBlocked(permission)}
          onCheckedChange={(checked) => onEnabledChange?.(checked)}
          aria-label={settingsCopy.title}
        />
      </div>
      {settingsCopy.body ? <p className="settings-note">{settingsCopy.body}</p> : null}
    </section>
  );
}
