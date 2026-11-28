export function HomeIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 10.2 12 3.5l8 6.7V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.8Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="6" stroke="currentColor" strokeWidth="1.6" />
      <path d="m15.8 15.8 4.2 4.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function SettingsIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M10.1 2.8h3.8l.5 2.2a6.7 6.7 0 0 1 1.8 1l2.1-1 1.9 3.3-1.7 1.5a6.8 6.8 0 0 1 0 2.1l1.7 1.5-1.9 3.3-2.1-1a6.7 6.7 0 0 1-1.8 1l-.5 2.2h-3.8l-.5-2.2a6.7 6.7 0 0 1-1.8-1l-2.1 1-1.9-3.3 1.7-1.5a6.8 6.8 0 0 1 0-2.1L3.8 8.3l1.9-3.3 2.1 1a6.7 6.7 0 0 1 1.8-1l.5-2.2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

function TabBadge({ badge }) {
  if (badge == null || badge === false || badge === '' || badge === 0) return null;
  if (badge === true || badge === 'dot') {
    return <span className="tab-badge tab-badge-dot" aria-hidden="true" />;
  }
  return <span className="tab-badge">{badge}</span>;
}

export function TabBar({ tabs, activeId, onChange }) {
  return (
    <nav className="tab-bar" aria-label="Tabs">
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            className={`tab-bar-item${active ? ' tab-bar-item-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => onChange(tab.id)}
          >
            <span className="tab-bar-icon">
              {tab.icon}
              <TabBadge badge={tab.badge} />
            </span>
            <span className="tab-bar-label">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
