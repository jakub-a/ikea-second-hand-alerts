import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TabBar } from './TabBar.jsx';

const icon = <svg aria-hidden="true" />;

describe('TabBar', () => {
  it('marks the active tab and renders a dot or count badge', () => {
    const onChange = vi.fn();
    render(
      <TabBar
        activeId="home"
        onChange={onChange}
        tabs={[
          { id: 'home', label: 'Home', icon },
          { id: 'listings', label: 'Search', icon, badge: 4 },
          { id: 'settings', label: 'Settings', icon, badge: 'dot' }
        ]}
      />
    );

    expect(screen.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: /Search/ })).toHaveTextContent('4');
    expect(document.querySelector('.tab-badge-dot')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onChange).toHaveBeenCalledWith('settings');
  });

  it('omits an empty badge', () => {
    const { container } = render(
      <TabBar
        activeId="home"
        onChange={() => {}}
        tabs={[{ id: 'home', label: 'Home', icon, badge: 0 }]}
      />
    );
    expect(container.querySelector('.tab-badge')).not.toBeInTheDocument();
  });
});
