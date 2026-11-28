import React, { useEffect, useState } from 'react';
import './design-system.css';

const GROUPS = [
  { id: 'color', title: 'Color', test: (name) => name.startsWith('--color-') },
  { id: 'type', title: 'Type', test: (name) => name === '--font' || name.startsWith('--text-') },
  { id: 'spacing', title: 'Spacing', test: (name) => name.startsWith('--space-') },
  { id: 'radius', title: 'Radius', test: (name) => name.startsWith('--radius-') },
  { id: 'shadow', title: 'Shadow', test: (name) => name.startsWith('--shadow-') },
  {
    id: 'motion',
    title: 'Motion',
    test: (name) => name === '--ease' || name.startsWith('--dur')
  }
];

const TOKEN_NAME = /^(--(?:color|text|space|radius|shadow|dur)|--font$|--ease$)/;

function useTokens() {
  const [tokens, setTokens] = useState([]);

  useEffect(() => {
    const root = getComputedStyle(document.documentElement);
    const seen = new Set();
    const next = [];
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = sheet.cssRules;
      } catch (err) {
        continue;
      }
      for (const rule of rules) {
        if (!rule.style) continue;
        for (let i = 0; i < rule.style.length; i += 1) {
          const name = rule.style[i];
          if (!TOKEN_NAME.test(name) || seen.has(name)) continue;
          seen.add(name);
          next.push({ name, value: root.getPropertyValue(name).trim() });
        }
      }
    }
    setTokens(next);
  }, []);

  return tokens;
}

function Meta({ name, value }) {
  return (
    <div className="ds-meta">
      <span className="ds-name">{name}</span>
      <span className="ds-value">{value}</span>
    </div>
  );
}

function ColorSection({ tokens }) {
  return (
    <div className="ds-grid">
      {tokens.map((token) => (
        <div key={token.name} className="ds-swatch">
          <div className="ds-chip" style={{ background: `var(${token.name})` }} />
          <Meta name={token.name} value={token.value} />
        </div>
      ))}
    </div>
  );
}

function TypeSection({ tokens }) {
  return (
    <div className="ds-grid">
      {tokens.map((token) =>
        token.name === '--font' ? (
          <div key={token.name} className="ds-sample ds-type" style={{ fontFamily: 'var(--font)' }}>
            <span className="ds-name">{token.name}</span>
            <span className="ds-value">{token.value}</span>
          </div>
        ) : (
          <div key={token.name} className="ds-sample ds-type" style={{ fontSize: `var(${token.name})` }}>
            <span>As-is watch</span>
            <Meta name={token.name} value={token.value} />
          </div>
        )
      )}
    </div>
  );
}

function SpacingSection({ tokens }) {
  return (
    <div className="ds-grid">
      {tokens.map((token) => (
        <div key={token.name} className="ds-space">
          <div className="ds-bar" style={{ width: `var(${token.name})`, height: `var(${token.name})` }} />
          <Meta name={token.name} value={token.value} />
        </div>
      ))}
    </div>
  );
}

function RadiusSection({ tokens }) {
  return (
    <div className="ds-grid">
      {tokens.map((token) => (
        <div key={token.name} className="ds-sample">
          <div className="ds-radius" style={{ borderRadius: `var(${token.name})` }} />
          <Meta name={token.name} value={token.value} />
        </div>
      ))}
    </div>
  );
}

function ShadowSection({ tokens }) {
  return (
    <div className="ds-grid">
      {tokens.map((token) => (
        <div key={token.name} className="ds-sample">
          <div className="ds-shadow" style={{ boxShadow: `var(${token.name})` }} />
          <Meta name={token.name} value={token.value} />
        </div>
      ))}
    </div>
  );
}

function MotionSection({ tokens }) {
  return (
    <div className="ds-grid">
      {tokens.map((token) => (
        <div key={token.name} className="ds-sample">
          <Meta name={token.name} value={token.value} />
        </div>
      ))}
    </div>
  );
}

const RENDER = {
  color: ColorSection,
  type: TypeSection,
  spacing: SpacingSection,
  radius: RadiusSection,
  shadow: ShadowSection,
  motion: MotionSection
};

export default function DesignSystem() {
  const tokens = useTokens();

  return (
    <main className="ds">
      <header>
        <h1>Design system</h1>
        <p className="ds-note">Tokens from tokens.css. Component specimens can be added as further sections.</p>
      </header>
      {GROUPS.map((group) => {
        const items = tokens.filter((token) => group.test(token.name));
        const Section = RENDER[group.id];
        return (
          <section key={group.id} id={group.id}>
            <h2>{group.title}</h2>
            <Section tokens={items} />
          </section>
        );
      })}
    </main>
  );
}
