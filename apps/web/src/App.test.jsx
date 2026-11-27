import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from './App.jsx';

function jsonResponse(body, ok = true) {
  return {
    ok,
    json: async () => body
  };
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
    expect(screen.getByRole('button', { name: 'Listings' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'IKEA As-Is Watch' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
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
    fireEvent.change(screen.getByPlaceholderText('Enter one IKEA product name, e.g. Trådfri or Billy'), {
      target: { value: 'tradfri' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByRole('link', { name: 'Open TRÅDFRI on IKEA' })).toBeInTheDocument();
  });
});
