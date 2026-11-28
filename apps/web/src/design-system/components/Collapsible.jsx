import { Collapsible as CollapsibleBase } from '@base-ui/react/collapsible';
import { ChevronDown } from 'lucide-react';
import './components.css';

export function Collapsible({ title, children, defaultOpen = false, className = '' }) {
  const classes = ['ds-collapsible', className].filter(Boolean).join(' ');
  return (
    <CollapsibleBase.Root defaultOpen={defaultOpen} className={classes}>
      <CollapsibleBase.Trigger className="ds-collapsible-trigger">
        {title}
        <ChevronDown className="ds-collapsible-chevron" size={18} strokeWidth={2} aria-hidden="true" />
      </CollapsibleBase.Trigger>
      <CollapsibleBase.Panel className="ds-collapsible-panel">{children}</CollapsibleBase.Panel>
    </CollapsibleBase.Root>
  );
}
