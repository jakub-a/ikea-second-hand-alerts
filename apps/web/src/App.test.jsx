import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App.jsx';

function jsonResponse(body, ok = true) {
  return {
    ok,
    json: async () => body
  };
}

function clickProductSearch() {
  fireEvent.click(document.querySelector('.search-button'));
}

function tabs() {
  return screen.getByRole('navigation', { name: 'Tabs' });
}

describe('App', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => ({})
      }))
    );
  });

  it('renders default listings tab', () => {
    render(<App />);
    expect(within(tabs()).getByRole('button', { name: 'Search' })).toHaveClass('tab-bar-item-active');
    expect(within(tabs()).getByRole('button', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'IKEA As-Is Watch' })).toBeInTheDocument();
    expect(document.querySelector('.search-button')).toBeInTheDocument();
  });

  it('keeps Home, Search, and Settings inside the shared page', () => {
    render(<App />);
    const page = document.querySelector('.page');
    expect(page).toContainElement(screen.getByRole('heading', { name: 'IKEA As-Is Watch' }));

    fireEvent.click(within(tabs()).getByRole('button', { name: 'Home' }));
    const homeHeader = screen.getByRole('heading', { name: 'Home' }).closest('header');
    expect(document.querySelector('.page')).toContainElement(homeHeader);
    expect(homeHeader).toHaveClass('page-header');

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(document.querySelector('.page')).toContainElement(screen.getByRole('heading', { name: 'Settings' }));
    expect(document.querySelector('.page')).toContainElement(screen.getByRole('heading', { name: 'Alerts' }));
    expect(screen.getByRole('heading', { name: 'Settings' }).closest('header')).toHaveClass('page-header');
  });

  it('shows the denied notice for an active alert and hides it when nothing is active', () => {
    vi.stubGlobal('Notification', {
      permission: 'denied',
      requestPermission: vi.fn(async () => 'denied')
    });
    vi.stubGlobal('PushManager', function PushManager() {});
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve({}) }
    });
    localStorage.setItem(
      'ikea-alerts',
      JSON.stringify([
        {
          id: 'paused',
          name: 'kallax',
          keywords: ['kallax'],
          storeIds: ['294'],
          active: false,
          unreadCount: 0
        }
      ])
    );

    const paused = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(document.querySelector('.notice')).not.toBeInTheDocument();
    expect(screen.queryByText('Notifications need permission. Toggle off and on to allow.')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Kallax' })).toBeInTheDocument();
    paused.unmount();

    localStorage.setItem(
      'ikea-alerts',
      JSON.stringify([
        {
          id: 'live',
          name: 'kallax',
          keywords: ['kallax'],
          storeIds: ['294'],
          active: true,
          unreadCount: 0
        }
      ])
    );
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const notice = document.querySelector('.notice');
    expect(notice).not.toBeNull();
    expect(document.querySelector('.page')).toContainElement(notice);
    expect(within(notice).getByRole('heading', { name: 'Notifications are blocked' })).toBeInTheDocument();
    expect(within(notice).queryByRole('button', { name: 'Turn on' })).not.toBeInTheDocument();
    expect(screen.queryByText('denied')).not.toBeInTheDocument();
    vi.unstubAllGlobals();
    delete navigator.serviceWorker;
  });

  it('shows TRÅDFRI when the keyword is tradfri', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/api/items')) {
          return jsonResponse({
            content: [
              {
                id: 'offer-tradfri',
                title: 'TRÅDFRI',
                description: 'LED bulb',
                storeId: '294'
              }
            ]
          });
        }
        return jsonResponse({}, false);
      })
    );

    render(<App />);
    fireEvent.change(screen.getByPlaceholderText('Search IKEA products'), {
      target: { value: 'tradfri' }
    });
    clickProductSearch();

    expect(await screen.findByRole('link', { name: 'Open TRÅDFRI on IKEA' })).toBeInTheDocument();
  });

  it('keeps a failed alert snapshot so the next load does not badge its current items', async () => {
    const snapshotKey = 'ikea-alert-offer-snapshot-v1';
    localStorage.setItem(
      'ikea-alerts',
      JSON.stringify([
        {
          id: 'alert-a',
          name: 'Lamp',
          active: true,
          storeIds: ['294'],
          keywords: ['lamp'],
          unreadCount: 0,
          hasNewItems: false
        },
        {
          id: 'alert-b',
          name: 'Shelf',
          active: true,
          storeIds: ['203'],
          keywords: ['billy'],
          unreadCount: 0,
          hasNewItems: false
        }
      ])
    );
    localStorage.setItem(
      snapshotKey,
      JSON.stringify({
        'alert-a': ['lamp-1'],
        'alert-b': ['billy-1']
      })
    );

    let shelfFetchFails = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const href = String(url);
        if (!href.includes('/api/items')) return jsonResponse({}, false);
        const storeIds = new URL(href, 'http://localhost').searchParams.get('storeIds');
        if (storeIds === '203') {
          if (shelfFetchFails) return jsonResponse({}, false);
          return jsonResponse({
            content: [{ id: 'billy-1', title: 'BILLY', storeId: '203' }]
          });
        }
        return jsonResponse({
          content: [
            { id: 'lamp-1', title: 'Lamp', storeId: '294' },
            { id: 'lamp-2', title: 'Lamp new', storeId: '294' }
          ]
        });
      })
    );

    const first = render(<App />);
    await waitFor(() => {
      const snapshot = JSON.parse(localStorage.getItem(snapshotKey));
      expect(snapshot['alert-a']).toEqual(['lamp-1', 'lamp-2']);
    });
    expect(JSON.parse(localStorage.getItem(snapshotKey))['alert-b']).toEqual(['billy-1']);
    first.unmount();

    shelfFetchFails = false;
    const saved = JSON.parse(localStorage.getItem(snapshotKey));
    saved['alert-a'] = ['lamp-1', 'lamp-2', 'marker'];
    localStorage.setItem(snapshotKey, JSON.stringify(saved));

    render(<App />);
    await waitFor(() => {
      const snapshot = JSON.parse(localStorage.getItem(snapshotKey));
      expect(snapshot['alert-a']).toEqual(['lamp-1', 'lamp-2']);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Shelf' }).closest('.alert-card')).not.toHaveTextContent(
      'New items'
    );
  });

  it('keeps alert test buttons behind debug mode and versions behind Advanced', () => {
    localStorage.setItem(
      'ikea-alerts',
      JSON.stringify([
        {
          id: 'a1',
          name: 'kallax',
          keywords: ['kallax'],
          storeIds: ['294'],
          active: true,
          unreadCount: 0
        }
      ])
    );

    const first = render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.queryByRole('button', { name: 'Test' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Settings' }).parentElement).not.toHaveTextContent(/App /);
    expect(screen.queryByText('App version')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(screen.getByText('App version')).toBeInTheDocument();
    expect(screen.getByText('Worker version')).toBeInTheDocument();
    expect(screen.getByText('Worker status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send test notification' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Run alert check/i })).not.toBeInTheDocument();
    first.unmount();

    localStorage.setItem('ikea-debug-mode', 'true');
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('button', { name: 'Test' })).toBeInTheDocument();
  });

  it('shows a listings error when search fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/api/items')) return jsonResponse({}, false);
        return jsonResponse({}, false);
      })
    );

    render(<App />);
    fireEvent.change(screen.getByPlaceholderText('Search IKEA products'), {
      target: { value: 'billy' }
    });
    clickProductSearch();

    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load offers');
    expect(within(tabs()).getByRole('button', { name: 'Search' })).toHaveClass('tab-bar-item-active');
  });

  it('loads listings when the API returns JSON with a text/plain content type', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/api/items')) {
          return {
            ok: true,
            headers: { get: () => 'text/plain;charset=UTF-8' },
            json: async () => ({
              content: [{ id: 'billy-1', title: 'BILLY', description: 'shelf', storeId: '294' }]
            })
          };
        }
        return jsonResponse({}, false);
      })
    );

    render(<App />);
    fireEvent.change(screen.getByPlaceholderText('Search IKEA products'), {
      target: { value: 'billy' }
    });
    clickProductSearch();

    expect(await screen.findByRole('link', { name: 'Open BILLY on IKEA' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a listings error when search returns non-JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/api/items')) {
          return {
            ok: true,
            headers: {
              get: (name) => (String(name).toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null)
            },
            json: async () => {
              throw new SyntaxError("Unexpected token '<'");
            }
          };
        }
        return jsonResponse({}, false);
      })
    );

    render(<App />);
    fireEvent.change(screen.getByPlaceholderText('Search IKEA products'), {
      target: { value: 'billy' }
    });
    clickProductSearch();

    expect(await screen.findByRole('alert')).toHaveTextContent('Search returned a non-JSON response.');
  });

  describe('VAPID public key fallback', () => {
    const publicKey = 'dGVzdC1wdWJsaWMta2V5';

    function decodePublicKey(value) {
      const padding = '='.repeat((4 - (value.length % 4)) % 4);
      const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
      const raw = window.atob(base64);
      return Array.from(raw, (char) => char.charCodeAt(0));
    }

    function installPush(subscribe) {
      vi.stubGlobal('Notification', {
        permission: 'granted',
        requestPermission: vi.fn(async () => 'granted')
      });
      vi.stubGlobal('PushManager', function PushManager() {});
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: {
          ready: Promise.resolve({
            pushManager: {
              subscribe,
              getSubscription: async () => null
            }
          }),
          addEventListener() {},
          removeEventListener() {}
        }
      });
    }

    afterEach(() => {
      cleanup();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      delete navigator.serviceWorker;
    });

    it('subscribes with the worker public key when the build variable is missing', async () => {
      vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '');
      const subscribe = vi.fn(async () => ({ endpoint: 'https://push.example/sub' }));
      installPush(subscribe);
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => {
          const href = String(url);
          if (href.includes('/api/meta')) return jsonResponse({ versionId: 'test', publicKey });
          if (href.includes('/api/subscribe') || href.includes('/api/alerts')) return jsonResponse({ ok: true });
          return jsonResponse({}, false);
        })
      );

      render(<App />);

      await waitFor(() => {
        expect(subscribe).toHaveBeenCalledTimes(1);
      });
      expect(Array.from(subscribe.mock.calls[0][0].applicationServerKey)).toEqual(decodePublicKey(publicKey));
      expect(subscribe.mock.calls[0][0].userVisibleOnly).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
      expect(screen.getByText('Push alerts enabled.')).toBeInTheDocument();
    });

    it('shows an error when the build variable and the worker both omit the key', async () => {
      vi.stubEnv('VITE_VAPID_PUBLIC_KEY', '');
      const subscribe = vi.fn();
      installPush(subscribe);
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => {
          if (String(url).includes('/api/meta')) return jsonResponse({ versionId: 'test', publicKey: null });
          return jsonResponse({}, false);
        })
      );

      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

      expect(
        await screen.findByText(
          'Push alerts are unavailable. No VAPID public key was set for the app or returned by the worker.'
        )
      ).toBeInTheDocument();
      expect(subscribe).not.toHaveBeenCalled();
    });
  });

  it('treats offers already listed at alert creation as seen', async () => {
    const snapshotKey = 'ikea-alert-offer-snapshot-v1';
    let offers = [
      { id: 'billy-1', title: 'BILLY shelf', description: 'white', storeId: '294' },
      { id: 'billy-2', title: 'BILLY bookcase', description: 'oak', storeId: '294' }
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (String(url).includes('/api/items')) {
          return jsonResponse({ content: offers.map((offer) => ({ ...offer })) });
        }
        return jsonResponse({}, false);
      })
    );

    const view = render(<App />);
    fireEvent.change(screen.getByPlaceholderText('Search IKEA products'), {
      target: { value: 'billy' }
    });
    clickProductSearch();
    await screen.findByRole('link', { name: 'Open BILLY shelf on IKEA' });
    fireEvent.click(screen.getByRole('button', { name: /Save alert/ }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      const snapshot = JSON.parse(localStorage.getItem(snapshotKey));
      const stored = JSON.parse(localStorage.getItem('ikea-alerts'));
      expect(snapshot[stored[0].id]).toEqual(['billy-1', 'billy-2']);
    });

    const stored = JSON.parse(localStorage.getItem('ikea-alerts'));
    const snapshot = JSON.parse(localStorage.getItem(snapshotKey));
    snapshot[stored[0].id] = ['billy-1', 'billy-2', 'marker'];
    localStorage.setItem(snapshotKey, JSON.stringify(snapshot));
    view.unmount();

    render(<App />);
    await waitFor(() => {
      const nextSnapshot = JSON.parse(localStorage.getItem(snapshotKey));
      const nextAlerts = JSON.parse(localStorage.getItem('ikea-alerts'));
      expect(nextSnapshot[nextAlerts[0].id]).toEqual(['billy-1', 'billy-2']);
      expect(nextAlerts[0].unreadCount).toBe(0);
      expect(nextAlerts[0].hasNewItems).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Billy' })).toBeInTheDocument();
    expect(screen.queryByText(/New items/)).not.toBeInTheDocument();

    offers = [...offers, { id: 'billy-3', title: 'BILLY door', description: 'glass', storeId: '294' }];
    cleanup();
    render(<App />);
    await waitFor(() => {
      const nextAlerts = JSON.parse(localStorage.getItem('ikea-alerts'));
      expect(nextAlerts[0].unreadCount).toBe(1);
      expect(nextAlerts[0].hasNewItems).toBe(true);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByText('New items (1)')).toBeInTheDocument();
  });

  it('shows a centered create action and no header button when there are no alerts', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));

    const header = screen.getByRole('banner');
    expect(within(header).queryByRole('button', { name: '+ New alert' })).not.toBeInTheDocument();
    const empty = screen.getByRole('heading', { name: 'No alerts yet' }).closest('.alerts-empty');
    expect(empty).not.toBeNull();
    expect(within(empty).getByRole('button', { name: '+ New alert' })).toBeInTheDocument();
    expect(within(empty).getByText("Create one and we'll do the checking.")).toBeInTheDocument();
  });

  it('keeps save disabled until the hunt has text, then Enter adds it on top and seeds current matches', async () => {
    localStorage.setItem(
      'ikea-alerts',
      JSON.stringify([
        {
          id: 'old',
          name: 'Lamp',
          keywords: ['lamp'],
          storeIds: ['294'],
          active: true,
          unreadCount: 0,
          hasNewItems: false
        }
      ])
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const href = String(url);
        if (!href.includes('/api/items')) return jsonResponse({}, false);
        const query = new URL(href, 'http://local').searchParams.get('query') || '';
        if (query === 'kallax') {
          return jsonResponse({
            content: [{ id: 'kallax-1', title: 'KALLAX', description: 'white', storeId: '294' }]
          });
        }
        return jsonResponse({ content: [] });
      })
    );

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await waitFor(() => {
      const snapshot = JSON.parse(localStorage.getItem('ikea-alert-offer-snapshot-v1') || '{}');
      expect(snapshot.old).toEqual([]);
    });

    fireEvent.click(screen.getByRole('button', { name: '+ New alert' }));
    const dialog = await screen.findByRole('dialog', { name: 'New alert' });
    const save = within(dialog).getByRole('button', { name: 'Save alert' });
    expect(save).toBeDisabled();
    expect(within(dialog).getByText('In Wrocław · change in Settings')).toBeInTheDocument();
    const input = within(dialog).getByLabelText('What are you hunting?');
    fireEvent.change(input, { target: { value: '   ' } });
    expect(save).toBeDisabled();
    fireEvent.change(input, { target: { value: 'kallax' } });
    expect(input).toHaveValue('kallax');
    expect(save).toBeEnabled();
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const stored = JSON.parse(localStorage.getItem('ikea-alerts'));
      expect(stored.map((item) => item.name)).toEqual(['kallax', 'Lamp']);
      const snapshot = JSON.parse(localStorage.getItem('ikea-alert-offer-snapshot-v1'));
      expect(snapshot[stored[0].id]).toEqual(['kallax-1']);
      expect(snapshot.old).toEqual([]);
    });
    expect(screen.getAllByRole('heading', { level: 3 })[0]).toHaveTextContent('Kallax');
  });

  it('closes the new alert sheet on Escape without creating an alert', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: '+ New alert' }));
    const dialog = await screen.findByRole('dialog', { name: 'New alert' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(localStorage.getItem('ikea-alerts')).toBeNull();
  });
});
